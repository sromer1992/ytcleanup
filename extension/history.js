import {videoURL} from './library.js';

// One key per confirmed removal keeps repeat removals and concurrent windows
// independent. The save-date tracker only touches its own keys.
const prefix = 'ytcleanup.removal.';
const pendingPrefix = 'ytcleanup.pending.';
const temporary = new Map();

async function storedEntries(owner) {
  const data = await chrome.storage.local.get(null);
  return Object.entries(data).filter(([key, entry]) =>
    (key.startsWith(prefix) || key.startsWith(pendingPrefix)) && entry?.owner === owner);
}

const makeEntry = (owner, {id, title, channel, duration}) =>
  ({owner, id, title, channel, duration, removedAt:Date.now()});

// Keep a recovery link available for export if local storage fills up.
function keepTemporary(entry) {
  if (!temporary.has(entry.owner)) temporary.set(entry.owner, []);
  temporary.get(entry.owner).push(entry);
}

// Save the details before YouTube is asked to remove a video. If its reply
// never arrives, the next scan can still tell whether the video has gone.
export async function beginRemoval(owner, item) {
  const entry = makeEntry(owner, item);
  const id = crypto.randomUUID();
  const draft = {...entry, unconfirmed:true};
  let stored = true;
  try { await chrome.storage.local.set({[pendingPrefix + id]:draft}); }
  catch { stored = false; }
  const discard = async () => {
    // A leftover draft is checked against the playlist on the next scan.
    if (stored) await chrome.storage.local.remove(pendingPrefix + id).catch(() => {});
  };
  return {
    discard,
    async confirm() {
      try { await chrome.storage.local.set({[prefix + id]:entry}); }
      catch {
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
  let settled = 0;
  const data = await chrome.storage.local.get(null);
  const confirmed = {};
  const finished = [];
  for (const [key, entry] of Object.entries(data)) {
    if (!key.startsWith(pendingPrefix) || entry?.owner !== owner) continue;
    if (!present.has(entry.id)) {
      if (!complete) continue;
      const {unconfirmed, ...record} = entry;
      confirmed[prefix + key.slice(pendingPrefix.length)] = record;
      settled++;
    }
    finished.push(key);
  }
  // Write the history first. A repeat after a failure uses the same keys.
  if (settled) await chrome.storage.local.set(confirmed);
  if (finished.length) await chrome.storage.local.remove(finished);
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

async function clearHistory(owner) {
  const records = await storedEntries(owner);
  if (records.length) await chrome.storage.local.remove(records.map(([key]) => key));
  temporary.delete(owner);
}

const $ = id => document.getElementById(id);
const day = new Intl.DateTimeFormat(undefined, {dateStyle:'long'});
const time = new Intl.DateTimeFormat(undefined, {timeStyle:'short'});

function historyRow(entry) {
  const row = $('historyItem').content.firstElementChild.cloneNode(true);
  row.dataset.id = entry.id;
  row.querySelector('a').href = videoURL(entry.id);
  row.querySelector('input').setAttribute('aria-label', 'Select ' + entry.title + ' for restore');
  row.querySelector('.restoreVideo').setAttribute('aria-label', 'Restore ' + entry.title + ' to Watch Later');
  row.querySelector('img').src = 'https://i.ytimg.com/vi/' + entry.id + '/hqdefault.jpg';
  row.querySelector('.historyDuration').textContent = entry.duration;
  row.querySelector('.historyTitle').textContent = entry.title;
  row.querySelector('.historyMeta').textContent = [entry.channel,time.format(entry.removedAt),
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

  function updateButtons() {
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
    pending = new Set(ids);
    updateButtons();
    status.classList.remove('warn');
    status.textContent = ids.length === 1 ? 'Adding to Watch Later…' :
      'Adding ' + ids.length.toLocaleString() + ' videos to Watch Later…';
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
      if (request === version) updateButtons();
    }
  }

  function showMore() {
    const fragment = document.createDocumentFragment();
    let previous = end ? day.format(matches[end-1].removedAt) : '';
    for (const item of matches.slice(end, end+60)) {
      const date = day.format(item.removedAt);
      if (date !== previous) {
        const heading = document.createElement('h3');
        heading.textContent = date;
        fragment.append(heading);
        previous = date;
      }
      fragment.append(historyRow(item));
      end++;
    }
    list.insertBefore(fragment,$('historyMore'));
    $('historyMore').hidden = end === matches.length;
    updateButtons();
  }

  function render() {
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
      stored = (await storedEntries(owner)).map(([,entry]) => entry);
    } catch {
      if (request !== version) return;
      $('historyWarning').textContent = 'Could not read local history. Close and reopen this window to try again.';
    }
    if (request !== version) return;
    const session = temporary.get(owner) || [];
    if (session.length) $('historyWarning').textContent = 'Some links are only in this window. Save links before closing it.';
    entries = stored.concat(session).filter(entry => !entry.unconfirmed || !current.has(entry.id)).sort((a,b)=>b.removedAt-a.removedAt);
    render();
  }

  $('openHistory').onclick = $('noticeHistory').onclick = open;
  $('closeHistory').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (dialog.open) return;
    version++;
    entries = matches = current = null;
    list.replaceChildren($('historyMore'));
  };
  search.oninput = render;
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
    }
  };
  confirm.oncancel = event => { if ($('eraseHistory').disabled) event.preventDefault(); };
}
