import {validVideoId, videoURL} from './library.js';

// One key per confirmed removal keeps repeat removals and concurrent windows
// independent. The save-date tracker only touches its own keys.
const prefix = 'ytcleanup.removal.';
const scoped = prefix + 'v2:';
const ownerPrefix = owner => scoped + encodeURIComponent(owner) + ':';
const pendingPrefix = owner => 'ytcleanup.pending.' + encodeURIComponent(owner) + ':';
const temporary = new Map();
const limit = 8 * 1024 * 1024;
let cachedStore;
let legacyKeys;

// Chrome versions without getKeys need one initial enumeration per window.
// Keep only key names, and reflect writes and clears in other windows.
async function keys(store) {
  if (store.getKeys) return store.getKeys();
  if (store !== cachedStore || !legacyKeys) {
    cachedStore = store;
    legacyKeys = new Set();
    store.onChanged?.addListener(changes => {
      if (store !== cachedStore || !legacyKeys) return;
      for (const [key, change] of Object.entries(changes)) {
        if (change.newValue === undefined) legacyKeys.delete(key);
        else legacyKeys.add(key);
      }
    });
    try { legacyKeys = new Set(Object.keys(await store.get(null))); }
    catch (error) { legacyKeys = null; throw error; }
  }
  return [...legacyKeys];
}

async function storedEntries(owner) {
  const store = chrome.storage.local;
  const scope = ownerPrefix(owner);
  const names = (await keys(store)).filter(key => key.startsWith(scope) || key.startsWith(pendingPrefix(owner)) ||
    (key.startsWith(prefix) && !key.startsWith(scoped)));
  if (!names.length) return [];
  const data = await store.get(names);
  return Object.entries(data).filter(([, entry]) => entry?.owner === owner);
}

async function put(name, entry) {
  if (!validVideoId(entry.id)) throw new Error('Invalid video ID.');
  const store = chrome.storage.local;
  // Keep space for date tracking. Never auto-delete an older recovery link.
  if (store.getBytesInUse) {
    const size = new TextEncoder().encode(name + JSON.stringify(entry)).byteLength;
    if (await store.getBytesInUse(null) + size > limit) throw new Error('History space exhausted.');
  }
  await store.set({[name]:entry});
  if (cachedStore === store) legacyKeys?.add(name);
}

async function drop(names) {
  const store = chrome.storage.local;
  await store.remove(names);
  if (cachedStore === store) for (const name of names) legacyKeys?.delete(name);
}

// Keep a recovery link available for export if local storage fills up.
function keepTemporary(entry) {
  if (!validVideoId(entry.id)) return;
  if (!temporary.has(entry.owner)) temporary.set(entry.owner, []);
  temporary.get(entry.owner).push(entry);
}

// Save the details before YouTube is asked to remove a video. If its reply
// never arrives, the next scan can still tell whether the video has gone.
export async function beginRemoval(owner, {id, title, channel, duration}) {
  const entry = {owner, id, title, channel, duration, removedAt:Date.now()};
  const draft = {...entry, unconfirmed:true};
  const key = crypto.randomUUID();
  const draftName = pendingPrefix(owner) + key;
  let stored = true;
  try { await put(draftName, draft); }
  catch { stored = false; }
  const discard = async () => {
    if (!stored) return;
    try { await drop([draftName]); }
    catch { /* The next scan checks a leftover draft against the playlist. */ }
  };
  return {
    discard,
    async confirm() {
      try { await put(ownerPrefix(owner) + key, entry); }
      catch {
        // A saved draft is enough. The next scan moves it into the history.
        if (!stored) keepTemporary(entry);
        return stored;
      }
      await discard();
      return true;
    },
    keep() {
      if (!stored) keepTemporary(draft);
      return stored;
    }
  };
}

// Compare unconfirmed removals with a fresh scan. A video still in the list
// was not removed. Only a complete scan can show that one has gone.
export async function settleRemovals(owner, present, complete) {
  const store = chrome.storage.local;
  const scope = pendingPrefix(owner);
  const names = (await keys(store)).filter(key => key.startsWith(scope));
  const data = names.length ? await store.get(names) : {};
  const confirmed = {};
  const finished = [];
  let settled = 0;
  for (const [name, entry] of Object.entries(data)) {
    if (validVideoId(entry?.id) && !present.has(entry.id)) {
      if (!complete) continue;
      const {unconfirmed, ...record} = entry;
      confirmed[ownerPrefix(owner) + name.slice(scope.length)] = record;
      settled++;
    }
    finished.push(name);
  }
  // Write the history first. A repeat after a failure uses the same keys.
  if (settled) {
    await store.set(confirmed);
    if (cachedStore === store) for (const name of Object.keys(confirmed)) legacyKeys?.add(name);
  }
  if (finished.length) await drop(finished);
  const kept = (temporary.get(owner) || []).filter(entry => !entry.unconfirmed || !present.has(entry.id));
  for (const entry of kept) {
    if (!entry.unconfirmed || !complete) continue;
    delete entry.unconfirmed;
    settled++;
  }
  if (kept.length) temporary.set(owner, kept);
  else temporary.delete(owner);
  return settled;
}

export async function clearHistory(owner) {
  const records = await storedEntries(owner);
  if (records.length) await drop(records.map(([key]) => key));
  temporary.delete(owner);
}

export async function readHistory(owner) {
  const records = await storedEntries(owner);
  const entries = [];
  for (const [,item] of records) {
    if (!validVideoId(item.id)) continue;
    // An invalid timestamp must not hide a usable recovery link.
    entries.push({
      id:item.id,
      title:typeof item.title === 'string' && item.title || 'Video ' + item.id,
      channel:typeof item.channel === 'string' ? item.channel : '',
      duration:typeof item.duration === 'string' ? item.duration : '',
      removedAt:Number.isSafeInteger(item.removedAt) && item.removedAt > 0 &&
        item.removedAt <= 8.64e15 ? item.removedAt : null,
      ...(item.unconfirmed === true && {unconfirmed:true})
    });
  }
  return {entries, skipped:records.length - entries.length};
}

const $ = id => document.getElementById(id);
const day = new Intl.DateTimeFormat(undefined, {dateStyle:'long'});
const time = new Intl.DateTimeFormat(undefined, {timeStyle:'short'});
const dayLabel = entry => entry.removedAt ? day.format(entry.removedAt) : 'Date unavailable';

function historyRow(entry) {
  const row = $('historyItem').content.firstElementChild.cloneNode(true);
  row.dataset.id = entry.id;
  row.querySelector('a').href = videoURL(entry.id);
  row.querySelector('input').setAttribute('aria-label', 'Select ' + entry.title + ' for restore');
  row.querySelector('.restoreVideo').setAttribute('aria-label', 'Restore ' + entry.title + ' to Watch Later');
  const image = row.querySelector('img');
  image.onerror = () => { image.hidden = true; };
  image.src = 'https://i.ytimg.com/vi/' + entry.id + '/hqdefault.jpg';
  row.querySelector('.historyDuration').textContent = entry.duration;
  row.querySelector('.historyTitle').textContent = entry.title;
  row.querySelector('.historyMeta').textContent = [entry.channel,entry.removedAt && time.format(entry.removedAt),
    entry.unconfirmed && 'Removal not confirmed'].filter(Boolean).join(' · ');
  return row;
}

export function setupHistory(context, download, restore) {
  const dialog = $('historyDialog');
  const search = $('historySearch');
  const list = $('historyList');
  const confirm = $('eraseDialog');
  const status = $('restoreStatus');
  const selected = new Set();
  const selectAll = $('historyAll');
  let eligible = new Set();
  let pending = null;
  let owner, current, entries, matches, end;
  let version = 0;
  let searchTimer;
  status.tabIndex = -1;

  function updateButtons() {
    const previous = document.activeElement;
    const visible = [...selected].filter(id => eligible.has(id)).length;
    const hidden = selected.size - visible;
    $('historyTools').hidden = !eligible.size && !selected.size;
    $('historyAllLabel').textContent = search.value.trim() ? 'Select matches' : 'Select all';
    selectAll.disabled = !!pending || !eligible.size;
    selectAll.checked = !!eligible.size && visible === eligible.size;
    selectAll.indeterminate = visible > 0 && visible < eligible.size;
    $('historySelected').textContent = selected.size ?
      selected.size.toLocaleString() + ' selected' + (hidden ? ' · ' + hidden.toLocaleString() + ' hidden' : '') : '';
    $('historyDeselect').hidden = !selected.size;
    $('historyDeselect').disabled = !!pending;
    $('restoreSelected').disabled = !!pending || !selected.size;
    $('historyClear').disabled = !!pending || !entries.length;
    for (const row of list.querySelectorAll('.historyRow')) {
      const id = row.dataset.id;
      const check = row.querySelector('input');
      check.checked = selected.has(id);
      check.disabled = !!pending || current.has(id);
      row.classList.toggle('inPlaylist', current.has(id));
      const button = row.querySelector('.restoreVideo');
      button.hidden = current.has(id);
      button.disabled = !!pending || button.hidden;
      button.querySelector('span').textContent = pending?.has(id) ? 'Restoring…' : 'Restore';
      row.querySelector('.returned').hidden = !button.hidden;
    }
    if (dialog.open && dialog.contains(previous) && previous.closest(':disabled, [hidden]')) {
      (pending ? status : search).focus({preventScroll:true});
    }
  }

  function setChecked(ids, checked) {
    if (pending) return;
    for (const id of ids) {
      if (checked && eligible.has(id)) selected.add(id);
      else selected.delete(id);
    }
    status.textContent = '';
    updateButtons();
  }

  selectAll.onchange = () => setChecked(eligible, selectAll.checked);
  $('historyDeselect').onclick = () => setChecked(selected, false);
  list.onchange = event => {
    const row = event.target.closest('.historyRow');
    if (row && !event.target.disabled) setChecked([row.dataset.id], event.target.checked);
  };
  list.onclick = event => {
    const button = event.target.closest('.restoreVideo');
    if (button && !button.disabled) startRestore([button.closest('.historyRow').dataset.id]);
  };
  $('restoreSelected').onclick = () => startRestore([...selected]);

  async function startRestore(ids) {
    if (pending || !ids.length) return;
    const request = version;
    const previous = document.activeElement;
    pending = new Set(ids);
    status.classList.remove('warn');
    status.textContent = ids.length === 1 ? 'Adding to Watch Later…' :
      'Adding ' + ids.length.toLocaleString() + ' videos to Watch Later…';
    updateButtons();
    try {
      const result = await restore(ids, owner, () => {
        if (request === version) status.textContent = 'Checking your updated Watch Later playlist…';
      });
      if (request === version) {
        current = new Set(context().items.map(item => item.id));
        for (const id of current) {
          selected.delete(id);
          eligible.delete(id);
        }
        status.classList.toggle('warn', !!result?.warning);
        status.textContent = result?.message || 'Already in Watch Later.';
      }
    } catch (error) {
      if (request === version) {
        status.classList.add('warn');
        status.textContent = error.message;
      }
    } finally {
      pending = null;
      if (request === version) {
        updateButtons();
        if (document.activeElement === status) {
          const focus = dialog.contains(previous) && !previous.closest(':disabled, [hidden]') ?
            previous : list.querySelector('.restoreVideo:enabled:not([hidden])') || search;
          focus.focus({preventScroll:true});
        }
      }
    }
  }

  function showMore() {
    const fragment = document.createDocumentFragment();
    const focused = document.activeElement === $('historyMore');
    let previous = end ? dayLabel(matches[end-1]) : '';
    for (const item of matches.slice(end, end+60)) {
      const date = dayLabel(item);
      if (date !== previous) {
        const heading = document.createElement('h3');
        heading.textContent = date;
        fragment.append(heading);
        previous = date;
      }
      fragment.append(historyRow(item));
      end++;
    }
    const firstLink = focused && fragment.querySelector('a');
    list.insertBefore(fragment,$('historyMore'));
    $('historyMore').hidden = end === matches.length;
    updateButtons();
    if (firstLink) firstLink.focus();
  }

  function render() {
    clearTimeout(searchTimer);
    searchTimer = null;
    const words = search.value.trim().toLocaleLowerCase().split(/\s+/);
    matches = entries.filter(item => {
      const text = (item.title+' '+item.channel+' '+item.id).toLocaleLowerCase();
      return words.every(word => text.includes(word));
    });
    eligible = new Set(matches.map(item => item.id).filter(id => !current.has(id)));
    list.replaceChildren($('historyMore'));
    end = 0;
    $('historyEmpty').textContent = !entries.length ? 'Videos you remove with YT Cleanup will appear here.' :
      !matches.length ? 'No removals match this search.' : '';
    $('historyCount').textContent = matches.length.toLocaleString() + (matches.length === 1 ? ' removal' : ' removals');
    $('historyExport').disabled = !matches.length;
    showMore();
    list.scrollTop = 0;
  }

  async function open() {
    const request = ++version;
    const snapshot = context();
    owner = snapshot.owner;
    current = new Set(snapshot.items.map(item => item.id));
    entries = [];
    selected.clear();
    search.value = '';
    status.textContent = '';
    $('historyWarning').textContent = '';
    render();
    $('historyEmpty').textContent = 'Loading history…';
    dialog.showModal();
    let stored = [];
    try {
      const data = await readHistory(owner);
      if (request !== version) return;
      stored = data.entries;
      if (data.skipped) $('historyWarning').textContent = 'Some damaged entries could not be displayed.';
    } catch {
      if (request !== version) return;
      $('historyWarning').textContent = 'Could not read local history. Close and reopen this window to try again.';
    }
    if (request !== version) return;
    const session = temporary.get(owner) || [];
    if (session.length) $('historyWarning').textContent += ' Some links are only in this window. Save links before closing it.';
    entries = stored.concat(session).filter(entry => !entry.unconfirmed || !current.has(entry.id)).sort((a,b)=>b.removedAt-a.removedAt);
    render();
  }

  $('openHistory').onclick = $('noticeHistory').onclick = open;
  $('closeHistory').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (dialog.open) return;
    version++;
    clearTimeout(searchTimer);
    searchTimer = null;
    entries = matches = current = null;
    list.replaceChildren($('historyMore'));
  };
  search.oninput = () => {
    if (entries.length <= 120) return render();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 125);
  };
  // Never export, restore or select against the previous search results.
  search.onblur = () => { if (searchTimer) render(); };
  $('historyMore').onclick = showMore;
  $('historyExport').onclick = () => download(matches, 'YT Cleanup - Removals');
  $('historyClear').onclick = () => confirm.showModal();
  $('cancelErase').onclick = () => confirm.close();
  $('eraseHistory').onclick = async () => {
    $('eraseHistory').disabled = true;
    $('cancelErase').disabled = true;
    try {
      await clearHistory(owner);
      entries = [];
      selected.clear();
      status.textContent = '';
      search.value = '';
      $('historyWarning').textContent = '';
      render();
    } catch {
      $('historyWarning').textContent = 'Could not clear removal history. Try again later.';
    } finally {
      $('eraseHistory').disabled = $('cancelErase').disabled = false;
      confirm.close();
      if (dialog.open) search.focus();
    }
  };
  confirm.oncancel = event => { if ($('eraseHistory').disabled) event.preventDefault(); };
}
