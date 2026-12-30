// Non-blocking observation only. Nothing is sent, replayed or modified.
// Request bodies are decoded in memory and discarded. Never request headers.
const WLTracker = (() => {
  const origin = 'https://www.youtube.com';
  const endpoint = origin + '/youtubei/v1/browse/edit_playlist';
  const filter = {urls: [endpoint, endpoint + '?*'], types: ['xmlhttprequest']};
  const prefix = 'latergrid.save.';
  const setting = 'latergrid.trackSaves';
  const validId = id => typeof id === 'string' && /^[\w-]{11}$/.test(id);
  const key = id => prefix + id;

  function changes(details) {
    if (details.method !== 'POST' || details.initiator !== origin || details.tabId < 0 ||
        details.frameId !== 0 || details.type !== 'xmlhttprequest' ||
        details.url.split('?')[0] !== endpoint || details.requestBody?.error) return [];
    const parts = details.requestBody?.raw;
    if (!parts?.length || parts.some(part => !part.bytes || part.file) ||
        parts.reduce((sum, part) => sum + part.bytes.byteLength, 0) > 1024 * 1024) return [];
    try {
      const decoder = new TextDecoder('utf-8', {fatal:true});
      const body = parts.map(part => decoder.decode(part.bytes, {stream:true})).join('') + decoder.decode();
      const {playlistId, actions} = JSON.parse(body);
      if (playlistId !== 'WL' || !Array.isArray(actions)) return [];
      const edits = new Map();
      for (const action of actions) {
        if (action?.action === 'ACTION_ADD_VIDEO' && validId(action.addedVideoId)) {
          edits.set(action.addedVideoId, true);
        } else if (['ACTION_REMOVE_VIDEO_BY_VIDEO_ID','ACTION_REMOVE_VIDEO'].includes(action?.action)
            && validId(action.removedVideoId)) {
          edits.set(action.removedVideoId, false);
        }
      }
      return [...edits];
    } catch { return []; }
  }

  function install() {
    const store = chrome.storage.local;
    const requests = new Map();
    const latest = new Map();
    let serial = 0;
    let clearedThrough = 0;
    let enabled;
    let writeError = false;
    let queue = store.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})
      .then(() => store.get(setting))
      .then(data => { enabled = data[setting] !== false; })
      .catch(() => { enabled = false; writeError = true; });
    function enqueue(task) {
      const result = queue.then(task);
      queue = result.catch(() => { writeError = true; });
      return result;
    }

    const discard = details => { requests.delete(details.requestId); };
    chrome.webRequest.onBeforeRequest.addListener(details => {
      if (enabled === false) return;
      const edits = changes(details);
      if (edits.length) requests.set(details.requestId, {edits, at:details.timeStamp, sequence:++serial});
    }, filter, ['requestBody']);
    chrome.webRequest.onErrorOccurred.addListener(discard, filter);
    chrome.webRequest.onBeforeRedirect.addListener(discard, filter);
    chrome.webRequest.onCompleted.addListener(details => {
      const request = requests.get(details.requestId);
      discard(details);
      if (!request || details.statusCode < 200 || details.statusCode >= 300) return;
      const {edits, at, sequence} = request;
      enqueue(async () => {
        if (!enabled || sequence <= clearedThrough) return;
        const adds = {};
        const removals = [];
        for (const [id, add] of edits) {
          // A delayed response to an earlier click must not undo a newer one.
          if ((latest.get(id) || 0) >= sequence) continue;
          latest.set(id, sequence);
          if (add) {
            const day = new Date(at);
            const two = n => String(n).padStart(2,'0');
            adds[key(id)] = {date:[day.getFullYear(),two(day.getMonth()+1),two(day.getDate())].join('-')};
          } else removals.push(key(id));
        }
        if (Object.keys(adds).length) await store.set(adds);
        if (removals.length) await store.remove(removals);
      });
    }, filter);

    // An HTTP 2xx is provisional. Only surface an observed date when a
    // Watch Later scan also contains that ID. Bind the first matching owner.
    async function read(ids, owner) {
      const data = await store.get(null);
      const dates = [];
      const bind = {};
      let total = 0;
      for (const [name, record] of Object.entries(data)) {
        if (!name.startsWith(prefix)) continue;
        total++;
        const id = name.slice(prefix.length);
        if (!ids.has(id) || (record.owner && record.owner !== owner)) continue;
        if (!record.owner && owner) bind[name] = {...record, owner};
        dates.push([id, record.date]);
      }
      if (Object.keys(bind).length) await store.set(bind);
      return {dates, total, enabled, writeError};
    }

    chrome.runtime.onMessage.addListener((msg, sender, respond) => {
      if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('manager.html') ||
          msg?.type !== 'latergrid:tracking') return;
      const through = serial;
      enqueue(async () => {
        const ids = new Set((msg.ids || []).filter(validId));
        if (msg.command === 'forget') {
          for (const id of ids) latest.set(id, through);
          if (ids.size) await store.remove([...ids].map(key));
          return {ok:true};
        }
        if (msg.command === 'configure') {
          if (typeof msg.enabled !== 'boolean') throw new Error('Missing tracking preference.');
          await store.set({[setting]:msg.enabled});
          enabled = msg.enabled;
          if (!enabled || msg.clear) {
            clearedThrough = through;
            for (const [id, request] of requests) if (request.sequence <= through) requests.delete(id);
          }
          if (msg.clear) {
            const keys = Object.keys(await store.get(null)).filter(name => name.startsWith(prefix));
            if (keys.length) await store.remove(keys);
            latest.clear();
          }
          writeError = false;
        }
        return read(ids, msg.owner || '');
      }).then(respond, () => respond({error:true}));
      return true;
    });
  }
  return {install, changes};
})();
