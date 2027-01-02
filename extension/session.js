import {validVideoId} from './library.js';
import {addToWatchLater, checkRestoreTarget} from './restore.js';

const PLAYLIST_URL = 'https://www.youtube.com/playlist?list=WL';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const disconnected = 'The YouTube tab disconnected.';
const lost = disconnected + ' Refresh to check Watch Later before continuing.';
const changed = 'Check the YouTube tab and account, then refresh Watch Later before trying again.';
const busy = 'A playlist operation is already in progress.';
const restoreGroupSize = 50;
const validOwner = owner => typeof owner === 'string' && owner.trim().length > 0;
const sessionError = (message, stale = true) => Object.assign(new Error(message), {stale});

// Keep the manager independent of the lifetime of the MV3 service worker.
// Only a tab created by this manager and still showing Watch Later is reused.
export class Session {
  #port;
  #pending;
  #manager;
  #owner;
  #scanning = false;
  #scanActivation;
  #restoring = false;
  #tabId = Number(sessionStorage.getItem('companion')) || null;

  constructor(onProgress, onDisconnect, onStop, onTheme) {
    this.report = onProgress;
    this.disconnected = onDisconnect;
    this.stop = onStop;
    this.onTheme = onTheme;
  }

  async #probe() {
    if (!this.#tabId) return;
    try {
      const response = await chrome.tabs.sendMessage(this.#tabId, 'latergrid:probe', {frameId: 0});
      return response?.documentKey;
    } catch { /* Document still loading, inaccessible, or no longer Watch Later. */ }
  }

  async showYouTube() {
    if (this.#tabId) {
      try {
        const here = await chrome.tabs.getCurrent();
        const tab = await chrome.tabs.get(this.#tabId);
        // The isolated probe only responds on an exact Watch Later URL.
        const key = await this.#probe();
        if (key && (!this.#port || key === this.#port.name) && !tab.pendingUrl &&
            tab.openerTabId === here.id && tab.windowId === here.windowId) {
          await chrome.tabs.update(tab.id, {active:true});
          await chrome.windows.update(tab.windowId, {focused:true});
          return;
        }
      } catch { /* Companion was closed. */ }
    }
    await chrome.tabs.create({url: PLAYLIST_URL});
  }

  async scan(resume = false, direction = '', owner = '') {
    if (this.#pending || this.#scanning || this.#restoring || this.#manager) throw sessionError(busy, false);
    if (direction && (!resume || !validOwner(owner) || owner !== this.#owner)) throw sessionError(changed);
    this.#scanning = true;
    this.#owner = null;
    try {
      const result = resume
        ? await this.#request({type: 'scan', direction, owner}, 'playlist', 340000)
        : await this.#openPlaylist();
      if (!result.sortFailure) this.#owner = result.owner;
      return result;
    } finally {
      const manager = await this.#scanActivation;
      this.#scanActivation = null;
      if (manager) await this.#returnToManager(manager);
      this.#scanning = false;
    }
  }

  // A hidden YouTube page can stop observing the end of its list. Only
  // switch away from our own manager, once per scan, without focusing a window.
  async #showStalledPlaylist(request) {
    try {
      const tab = await chrome.tabs.get(this.#tabId);
      const key = await this.#probe();
      const manager = await chrome.tabs.getCurrent();
      if (!manager?.active || tab.active || tab.pendingUrl || tab.openerTabId !== manager.id ||
          tab.windowId !== manager.windowId || !key || key !== this.#port?.name || request !== this.#pending) return;
      await chrome.tabs.update(tab.id, {active:true});
      return manager;
    } catch { /* A closed or moved companion is no longer ours to activate. */ }
  }

  async #openPlaylist() {
    this.#port?.disconnect();
    this.#port = null;
    const here = await chrome.tabs.getCurrent();
    const previous = await this.#probe();
    const tab = previous && await chrome.tabs.get(this.#tabId).catch(() => null);
    let reloaded = false;
    if (tab && !tab.pendingUrl && tab.openerTabId === here.id && tab.windowId === here.windowId) {
      try {
        await chrome.tabs.reload(this.#tabId);
        reloaded = true;
      } catch {
        // A tab closed between the probe and reload can be replaced safely.
        if (await chrome.tabs.get(this.#tabId).catch(() => null)) {
          throw sessionError('Could not reload the YouTube tab. Check the tab and refresh Watch Later.');
        }
      }
    }
    if (!reloaded) {
      const companion = await chrome.tabs.create({
        url: PLAYLIST_URL, windowId: here.windowId, index: here.index + 1,
        active: false, openerTabId: here.id
      });
      this.#tabId = companion.id;
      sessionStorage.setItem('companion', String(this.#tabId));
    }
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const documentKey = await this.#probe();
      if (documentKey && documentKey !== previous) {
        this.#connect(documentKey);
        return this.#request({type: 'scan'}, 'playlist', 330000);
      }
      if (!await chrome.tabs.get(this.#tabId).catch(() => null)) throw new Error(lost);
      await sleep(250);
    }
    throw new Error('Could not reach Watch Later. Open the YouTube tab, check sign-in and site access, then refresh.');
  }

  #connect(documentKey) {
    const port = chrome.tabs.connect(this.#tabId, {name: documentKey, frameId: 0});
    this.#port = port;
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (this.#port !== port) return;
      this.#port = null;
      if (this.#pending) this.#pending.reject(new Error(this.#pending.expected === 'removed' ? disconnected : lost));
      else this.disconnected(lost);
    });
    port.onMessage.addListener(msg => {
      if (this.#port !== port) return;
      if (msg.type === 'theme') {
        if (msg.theme === 'dark' || msg.theme === 'light') this.onTheme?.(msg.theme);
        return;
      }
      if (msg.type === 'stop' && this.#manager) return this.stop();
      if (!this.#pending) return;
      const {expected, id, resolve} = this.#pending;
      if (msg.type === 'stalled' && expected === 'playlist') {
        this.#scanActivation ??= this.#showStalledPlaylist(this.#pending);
      } else if (msg.type === 'progress' && expected === 'playlist') this.report(msg.count);
      else if (msg.type === expected && msg.id === id) resolve(msg);
    });
  }

  #request(message, expected, timeout) {
    if (!this.#port) return Promise.reject(new Error(lost));
    if (this.#pending) return Promise.reject(sessionError(busy, false));
    let timer;
    return new Promise((resolve, reject) => {
      this.#pending = {id: message.id, expected, resolve, reject};
      timer = setTimeout(() => {
        this.#port?.disconnect();
        this.#port = null;
        const timeout = 'YouTube took too long to respond.';
        reject(new Error(expected === 'removed' ? timeout : timeout + ' Refresh to check your playlist.'));
      }, timeout);
      this.#port.postMessage(message);
    }).finally(() => {
      clearTimeout(timer);
      this.#pending = null;
    });
  }

  async restore(ids, owner) {
    if (this.#pending || this.#scanning || this.#restoring || this.#manager) throw sessionError(busy, false);
    if (!this.#port) throw sessionError(lost);
    if (!validOwner(owner) || owner !== this.#owner) throw sessionError(changed);
    if (!Array.isArray(ids) || !ids.length || !ids.every(validVideoId)) {
      throw sessionError('Select valid videos from removal history before restoring.', false);
    }
    this.#restoring = true;
    let dispatched = false;
    try {
      const distinct = [...new Set(ids)];
      let documentId;
      for (let i = 0; i < distinct.length; i += restoreGroupSize) {
        const group = distinct.slice(i, i + restoreGroupSize);
        const check = await this.#restoreTarget(group, owner);
        if (documentId && documentId !== check.documentId) throw sessionError(lost);
        documentId = check.documentId;
        if (!check.result.length) continue;
        const previous = dispatched;
        dispatched = true;
        const [reply] = await chrome.scripting.executeScript({
          target:{tabId:this.#tabId, documentIds:[documentId]}, world:'MAIN',
          func:addToWatchLater, args:[check.result]
        });
        if (reply?.result === 'unavailable' || reply?.result === 'rejected') {
          // A previous group may have succeeded, so verify all IDs together.
          return previous ? 'check' : reply.result;
        }
        if (reply?.result !== 'check') break; // Ambiguous outcome, never retry.
      }
      return 'check';
    } catch (error) {
      if (error?.stale !== undefined) {
        if (dispatched) error.message += ' Some earlier videos may already have been restored.';
        throw error;
      }
      // A rejected execution after dispatch can mean that a reply was lost.
      // Stop here and let the caller verify against a newly loaded playlist.
      if (dispatched) return 'check';
      throw sessionError('Could not verify the YouTube tab. Refresh Watch Later before restoring.');
    } finally { this.#restoring = false; }
  }

  async #restoreTarget(ids, owner) {
    const manager = await chrome.tabs.getCurrent();
    const tab = await chrome.tabs.get(this.#tabId).catch(() => null);
    const key = await this.#probe();
    if (!manager?.active || !tab || tab.pendingUrl || tab.openerTabId !== manager.id ||
        tab.windowId !== manager.windowId || !key || key !== this.#port?.name) throw sessionError(lost);
    const [check] = await chrome.scripting.executeScript({
      target:{tabId:tab.id, frameIds:[0]}, world:'ISOLATED', func:checkRestoreTarget, args:[ids,owner]
    });
    if (!check?.documentId || key !== this.#port?.name) throw sessionError(lost);
    if (!Array.isArray(check.result) || check.result.some(id => !ids.includes(id))) throw sessionError(changed);
    return check;
  }

  // Only switch tabs once, after the user approves the reviewed batch.
  // A background YouTube tab can leave its reusable menu unrendered.
  async remove(id, position, total) {
    if (this.#pending || this.#scanning || this.#restoring) throw sessionError(busy, false);
    if (!this.#port) throw new Error(disconnected);
    if (!validOwner(this.#owner)) throw sessionError('Could not verify the YouTube account.');
    const manager = this.#manager || await chrome.tabs.getCurrent();
    const companion = await chrome.tabs.get(this.#tabId).catch(() => null);
    if (!companion || companion.pendingUrl || companion.openerTabId !== manager.id || companion.windowId !== manager.windowId) {
      throw new Error(disconnected);
    }
    if (!this.#manager) {
      const key = await this.#probe();
      if (position !== 1 || !manager.active || !key || key !== this.#port?.name) throw new Error(disconnected);
      this.#manager = manager;
      await chrome.tabs.update(this.#tabId, {active:true});
    } else if (!companion.active) {
      throw new Error('The YouTube tab was hidden. Keep it visible during removal.');
    }
    return this.#request({type:'remove', id, position, total}, 'removed', 30000);
  }

  async finishRemoval() {
    const manager = this.#manager;
    this.#manager = null;
    if (!manager) return;
    try { this.#port?.postMessage({type:'batch-end'}); } catch { /* Document closed. */ }
    await this.#returnToManager(manager);
  }

  async #returnToManager(manager) {
    try {
      const key = await this.#probe();
      const companion = await chrome.tabs.get(this.#tabId);
      const here = await chrome.tabs.getCurrent();
      if (companion.active && !companion.pendingUrl && companion.windowId === manager.windowId && here?.windowId === manager.windowId &&
          companion.openerTabId === manager.id && key && key === this.#port?.name) {
        await chrome.tabs.update(manager.id, {active:true});
      }
    } catch { /* Leave a moved or closed tab alone. */ }
  }
}
