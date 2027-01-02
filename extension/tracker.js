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

  const pendingKey = 'ytcleanup.pendingEdits';
  const validDay = day => typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
  const validOwner = owner => typeof owner === 'string' && owner.length < 1024;
  const dateOf = stamp => {
    const day = new Date(stamp);
    const two = n => String(n).padStart(2,'0');
    return [day.getFullYear(),two(day.getMonth()+1),two(day.getDate())].join('-');
  };

  // Preserve 1.5.0's single-owner format. If another save arrives while a
  // playlist already has a date, keep its provisional date separate. Never
  // overwrite another owner's date just because the video ID is the same.
  function unpack(record) {
    const dates = new Map();
    const other = Array.isArray(record?.others) ? record.others : [];
    for (const item of [record, ...other]) {
      if (validDay(item?.date) && (item.owner === undefined || validOwner(item.owner))) {
        dates.set(item.owner || '', item.date);
      }
    }
    return dates;
  }
  function pack(dates) {
    const [first, ...others] = [...dates].map(([owner,date]) => owner ? {date,owner} : {date});
    return others.length ? {...first,others} : first;
  }

  function install() {
    const store = chrome.storage.local;
    const session = chrome.storage.session;
    const requests = new Map();
    let cachedKeys;
    let enabled;
    let writeError = false;
    let queue = Promise.resolve();

    // Keep only the minimum needed to match a request across MV3 worker
    // shutdown. Session data is restricted to trusted contexts and is cleared
    // on browser exit. Request URLs, headers and bodies are never stored.
    async function checkpoint() {
      if (!session) return;
      try {
        if (requests.size) await session.set({[pendingKey]:[...requests]});
        else await session.remove(pendingKey);
      } catch { writeError = true; } // in-memory matching still works
    }
    async function initialize() {
      if (enabled !== undefined) return;
      await store.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
      const active = (await store.get(setting))[setting] !== false;
      const pending = session && (await session.get(pendingKey))[pendingKey];
      if (active && Array.isArray(pending)) {
        for (const pair of pending.slice(-128)) {
          if (!Array.isArray(pair)) continue;
          const [id, request] = pair;
          if (typeof id === 'string' && request?.expires > Date.now() && validDay(request.date) &&
              validOwner(request.owner) &&
              Array.isArray(request.edits) && request.edits.every(edit =>
                Array.isArray(edit) && validId(edit[0]) && typeof edit[1] === 'boolean')) {
            requests.set(id, request);
          }
        }
      }
      enabled = active;
      writeError = false;
      if (pending && requests.size !== pending.length) await checkpoint();
    }
    function enqueue(task) {
      const result = queue.then(initialize).then(task);
      queue = result.catch(() => { writeError = true; });
      return result;
    }
    // Retry initialization on the next event if Chrome was not ready.
    void enqueue(() => {});

    // Older Chrome versions lack getKeys. Enumerate once per worker in that
    // case and maintain the index here, the sole writer of save-date records.
    async function dateKeys() {
      const isDateKey = name => name.startsWith(prefix) && validId(name.slice(prefix.length));
      if (store.getKeys) return (await store.getKeys()).filter(isDateKey);
      cachedKeys ??= new Set(Object.keys(await store.get(null)).filter(isDateKey));
      return [...cachedKeys];
    }
    async function update(data, changes) {
      const writes = {};
      const removals = [];
      for (const [id, dates] of changes) {
        const name = key(id);
        if (dates.size) writes[name] = pack(dates);
        else if (data[name]) removals.push(name);
      }
      if (removals.length) {
        await store.remove(removals);
        for (const name of removals) cachedKeys?.delete(name);
      }
      const names = Object.keys(writes);
      if (names.length) {
        await store.set(writes);
        for (const name of names) cachedKeys?.add(name);
      }
      if (changes.size) writeError = false;
    }
    // Completed newer actions supersede only the same IDs on older requests.
    // This also persists ordering when two completions straddle a restart.
    function suppress(ids, before, owner) {
      for (const [id, request] of requests) {
        if (id === before) break;
        // A provisional edit and a document-verified edit can belong to
        // different accounts, even for the same video and browser profile.
        if (request.owner !== owner) continue;
        request.edits = request.edits.filter(([video]) => !ids.has(video));
        if (!request.edits.length) requests.delete(id);
      }
    }
    chrome.webRequest.onBeforeRequest.addListener(details => {
      if (enabled === false) return;
      const edits = changes(details);
      if (!edits.length) return;
      const {requestId,timeStamp,tabId,documentId} = details;
      const date = dateOf(timeStamp);
      if (!validDay(date)) return;
      enqueue(async () => {
        if (!enabled) return;
        for (const [id, request] of requests) if (request.expires < Date.now()) requests.delete(id);
        if (requests.size >= 128) requests.delete(requests.keys().next().value);
        // Only the original Watch Later document can vouch for its owner.
        // Ordinary video pages have no bridge and remain provisional.
        let owner = '';
        if (documentId) {
          try {
            const result = await chrome.tabs.sendMessage(tabId,'latergrid:tracking-owner',{documentId});
            if (validOwner(result?.owner)) owner = result.owner;
          } catch { /* No receiver in this document. */ }
        }
        requests.set(requestId, {edits, date, owner, expires:Date.now() + 600000});
        await checkpoint();
      });
    }, filter, ['requestBody']);
    function finish({requestId}, success) {
      enqueue(async () => {
        const request = requests.get(requestId);
        if (!request) return;
        const ids = new Set(request.edits.map(([id]) => id));
        if (success) suppress(ids, requestId,request.owner);
        requests.delete(requestId);
        try {
          if (!enabled || !success || request.expires < Date.now()) return;
          const data = await store.get([...ids].map(key));
          const edits = new Map();
          for (const [id, add] of request.edits) {
            const dates = unpack(data[key(id)]);
            // The request body alone carries no trustworthy owner. Never
            // discard another account’s record for an unscoped removal.
            if (add) dates.set(request.owner, request.date);
            else dates.delete(request.owner);
            edits.set(id, dates);
          }
          await update(data,edits);
        } finally { await checkpoint(); }
      });
    }
    const discard = details => finish(details,false);
    chrome.webRequest.onErrorOccurred.addListener(discard, filter);
    chrome.webRequest.onBeforeRedirect.addListener(discard, filter);
    chrome.webRequest.onCompleted.addListener(details =>
      finish(details,details.statusCode >= 200 && details.statusCode < 300), filter);

    // Use only this playlist's IDs on ordinary reads. An explicit clear or
    // complete, unfiltered scan can also retire absent dates for this owner.
    async function read(ids, owner, {clear = false, complete = false, command}) {
      const forget = command === 'forget';
      const names = clear || (complete && owner) ? await dateKeys() : [...ids].map(key);
      const data = names.length ? await store.get(names) : {};
      const dates = [];
      const edits = new Map();
      for (const [name,record] of Object.entries(data)) {
        const id = name.slice(prefix.length);
        const values = unpack(record);
        if (!values.size) continue;
        const present = ids.has(id);
        if (clear || forget || !present) {
          // Clear only this owner's confirmed record. A provisional entry
          // alongside it may be a later save in a different account.
          if (values.delete(owner)) edits.set(id,values);
          continue;
        }
        if (owner && values.has('') && !values.has(owner)) {
          values.set(owner, values.get(''));
          values.delete('');
          edits.set(id,values);
        }
        if (values.has(owner)) dates.push([id,values.get(owner)]);
      }
      await update(data,edits);
      if (forget) return {ok:true};
      return {dates,total:dates.length,enabled,writeError};
    }

    chrome.runtime.onMessage.addListener((msg, sender, respond) => {
      if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('manager.html') ||
          msg?.type !== 'latergrid:tracking') return;
      const {command, owner = ''} = msg;
      if (!['read','forget','configure'].includes(command) || !Array.isArray(msg.ids) ||
          !validOwner(owner) || (command === 'configure' && typeof msg.enabled !== 'boolean')) {
        respond({error:true});
        return true;
      }
      const ids = new Set(msg.ids.filter(validId));
      enqueue(async () => {
        if (command === 'forget') {
          suppress(ids,undefined,owner);
          await checkpoint();
          return read(ids,owner,{command});
        }
        if (command === 'configure') {
          await store.set({[setting]:msg.enabled});
          enabled = msg.enabled;
          if (!enabled || msg.clear === true) {
            if (!enabled) requests.clear();
            else suppress(ids,undefined,owner);
            await checkpoint();
          }
          writeError = false;
        }
        return read(ids,owner,{command,clear:command === 'configure' && msg.clear === true,
          complete:command === 'read' && msg.complete === true});
      }).then(respond, () => respond({error:true}));
      return true;
    });
  }
  return {install, changes};
})();
