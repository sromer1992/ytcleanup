import {addToWatchLater, checkRestoreTarget} from './restore.js';

const PLAYLIST_URL = 'https://www.youtube.com/playlist?list=WL';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const lost = 'The YouTube tab disconnected. Refresh to check Watch Later before continuing.';

// Keep the manager independent of the lifetime of the MV3 service worker.
// Only a tab created by this manager and still showing Watch Later is reused.
export class Session {
  #port;
  #pending;
  #manager;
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
        const tab = await chrome.tabs.update(this.#tabId, {active: true});
        await chrome.windows.update(tab.windowId, {focused: true});
        return;
      } catch { /* Companion was closed. */ }
    }
    await chrome.tabs.create({url: PLAYLIST_URL});
  }

  async scan(resume = false, direction = '', owner = '') {
    if (this.#pending) throw new Error('A playlist operation is already in progress.');
    if (resume) return this.#request({type: 'scan', direction, owner}, 'playlist', 340000);
    this.#port?.disconnect();
    this.#port = null;
    const here = await chrome.tabs.getCurrent();
    const previous = await this.#probe();
    const tab = previous && await chrome.tabs.get(this.#tabId).catch(() => null);
    if (tab && tab.openerTabId === here.id && tab.windowId === here.windowId) {
      await chrome.tabs.reload(this.#tabId);
    } else {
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
      if (this.#pending) this.#pending.reject(new Error(lost));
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
      if (msg.type === 'progress' && expected === 'playlist') this.report(msg.count);
      else if (msg.type === expected && msg.id === id) resolve(msg);
    });
  }

  #request(message, expected, timeout) {
    if (!this.#port) return Promise.reject(new Error(lost));
    if (this.#pending) return Promise.reject(new Error('Another request is in progress.'));
    let timer;
    return new Promise((resolve, reject) => {
      this.#pending = {id: message.id, expected, resolve, reject};
      timer = setTimeout(() => {
        this.#port?.disconnect();
        this.#port = null;
        reject(new Error('YouTube took too long to respond. Refresh to check your playlist.'));
      }, timeout);
      this.#port.postMessage(message);
    }).finally(() => {
      clearTimeout(timer);
      this.#pending = null;
    });
  }

  async restore(ids, owner) {
    if (!this.#port || this.#pending || this.#manager) throw new Error(lost);
    const manager = await chrome.tabs.getCurrent();
    const tab = await chrome.tabs.get(this.#tabId).catch(() => null);
    const key = await this.#probe();
    if (!manager?.active || !tab || tab.openerTabId !== manager.id || tab.windowId !== manager.windowId ||
        !key || key !== this.#port?.name) throw new Error(lost);
    const [check] = await chrome.scripting.executeScript({
      target:{tabId:tab.id, frameIds:[0]}, world:'ISOLATED', func:checkRestoreTarget, args:[ids,owner]
    });
    if (!check?.documentId || key !== this.#port?.name) throw new Error(lost);
    if (!Array.isArray(check.result)) throw new Error('The YouTube account or playlist changed. Refresh before restoring.');
    if (!check.result.length) return 'check';
    const [reply] = await chrome.scripting.executeScript({
      target:{tabId:tab.id, documentIds:[check.documentId]}, world:'MAIN', func:addToWatchLater, args:[check.result]
    });
    return reply?.result;
  }

  // Only switch tabs once, after the user approves the reviewed batch.
  // A background YouTube tab can leave its reusable menu unrendered.
  async remove(id, position, total) {
    if (!this.#port) throw new Error(lost);
    const manager = this.#manager || await chrome.tabs.getCurrent();
    const companion = await chrome.tabs.get(this.#tabId).catch(() => null);
    if (!companion || companion.openerTabId !== manager.id || companion.windowId !== manager.windowId) {
      throw new Error(lost);
    }
    if (!this.#manager) {
      const key = await this.#probe();
      if (position !== 1 || !manager.active || !key || key !== this.#port?.name) throw new Error(lost);
      this.#manager = manager;
      await chrome.tabs.update(this.#tabId, {active:true});
    } else if (!companion.active) {
      throw new Error('The YouTube tab is no longer active. Refresh to continue.');
    }
    return this.#request({type:'remove', id, position, total}, 'removed', 30000);
  }

  async finishRemoval() {
    const manager = this.#manager;
    this.#manager = null;
    if (!manager) return;
    try { this.#port?.postMessage({type:'batch-end'}); } catch { /* Document closed. */ }
    try {
      const key = await this.#probe();
      const companion = await chrome.tabs.get(this.#tabId);
      const here = await chrome.tabs.getCurrent();
      if (companion.active && companion.windowId === manager.windowId && here?.windowId === manager.windowId &&
          companion.openerTabId === manager.id && key && key === this.#port?.name) {
        await chrome.tabs.update(manager.id, {active:true});
      }
    } catch { /* Leave a moved or closed tab alone. */ }
  }
}
