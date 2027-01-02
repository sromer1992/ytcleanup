import {Session} from './session.js';
import {statuses, prepare, filterLibrary, totalTime, setSelection, videoURL, removeBatch} from './library.js';
import {loadPreferences, savePreferences, withoutVideos, displayDate} from './preferences.js';
import {createFilters} from './filters.js';
import {beginRemoval, settleRemovals, setupHistory} from './history.js';

const $ = id => document.getElementById(id);
const filters = document.querySelectorAll('[data-filter]');
const selected = new Set();
const count = n => n.toLocaleString();
const videos = n => count(n) + (n === 1 ? ' video' : ' videos');
const title = $('stateTitle');
const description = $('stateDescription');
const root = $('videos');
let owner = '';
let source = [];
let prefs = {marked:new Set(), dates:new Map()};
let library = [];
let shown = [];
let selectable = [];
let rendered = 0;
let anchor = null;
let status = 'all';
let loading = false;
let running = false;
let stopped = false;
let stale = false;
let review = [];
let emptyReason = '';
let scanWarning = '';
let settled = 0;
let partial = false;
let hiddenCount = 0;
let feedbackTimer;
let hasDates = false;
let tracking = {dates:new Map(), total:0, enabled:true};
let nativeOrder = '';
let sortValue = 'original';
let requestedOrder = '';

const facets = createFilters(refreshView, async (dates, enabled, clear) => {
  if (dates && !commit({...prefs, dates})) throw new Error('Date storage failed.');
  if (enabled !== tracking.enabled || clear) {
    await readTracking('configure', {enabled, clear});
    buildLibrary();
  }
});

async function readTracking(command = 'read', options = {}) {
  const response = await chrome.runtime.sendMessage({
    type:'latergrid:tracking', command, ids:source.map(item => item.id), owner, ...options
  });
  if (!response || response.error) throw new Error('Tracking storage unavailable.');
  tracking = {...response, dates:new Map(response.dates)};
}

function buildLibrary() {
  library = prepare(source, prefs, tracking.dates);
  hasDates = library.some(item => item.added);
  facets.setLibrary(library, prefs.dates, tracking);
  sortValue = $('sort').value;
}

function commit(next) {
  try { savePreferences(owner, next); }
  catch { return false; }
  prefs = next;
  buildLibrary();
  return true;
}

function dismissFeedback() {
  clearTimeout(feedbackTimer);
  $('feedback').hidden = true;
  $('undo').onclick = null;
}

function markVideos(ids, restore = false, bulk = false) {
  if (running || loading || !ids.length) return;
  const before = prefs.marked;
  const marked = new Set(before);
  for (const id of ids) {
    if (restore) marked.delete(id);
    else marked.add(id);
  }
  if (!commit({...prefs, marked})) {
    notice('Could not save the change. Check local storage and try again.', true);
    return;
  }
  if (bulk) selected.clear();
  refreshView(true);
  dismissFeedback();
  $('feedback').querySelector('span').textContent = restore ?
    'Restored YouTube progress for ' + videos(ids.length) + '.' :
    'Marked ' + videos(ids.length) + ' as not watched in YT Cleanup only.';
  $('undo').onclick = () => {
    if (commit({...prefs, marked:before})) refreshView(true);
    else notice('Could not restore the previous marks.', true);
    dismissFeedback();
  };
  $('feedback').hidden = false;
  feedbackTimer = setTimeout(dismissFeedback, 8000);
}

function resetFilters() {
  status = 'all';
  $('search').value = '';
  facets.reset();
}

function filtered() {
  return status !== 'all' || !!$('search').value.trim() || facets.active;
}

// Use the previous appearance while the companion loads. YouTube takes
// precedence over the device preference as soon as its page is available.
const themeKey = 'ytcleanup.appearance';
let appearance = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
try { appearance = localStorage.getItem(themeKey) || appearance; } catch {}
document.documentElement.dataset.theme = appearance;

const session = new Session(n => {
  title.textContent = 'Loading Watch Later…';
  description.textContent = videos(n) + ' found so far. Keep the YouTube tab open.';
}, reason => {
  stale = true;
  if ($('confirm').open) $('confirm').close();
  notice(reason, true);
  updateSelection();
}, () => { if (running) $('stop').click(); }, theme => {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(themeKey, theme); } catch { /* Still follows the connected tab. */ }
});

function notice(text, warning = false) {
  $('noticeHistory').hidden = true;
  $('resume').hidden = !partial || stale || loading || running;
  $('notice').hidden = !text;
  $('notice').classList.toggle('warn', warning);
  $('noticeText').textContent = text;
}
$('dismiss').onclick = () => notice('');

function setState(heading, details, action, callback) {
  $('state').hidden = false;
  title.textContent = heading;
  description.textContent = details;
  $('stateButton').hidden = !action;
  $('stateButton').textContent = action || '';
  $('stateButton').onclick = callback || null;
}

function updateSelection() {
  const idsShown = selectable.reduce((n, item) => n + selected.has(item.id), 0);
  const hidden = selected.size - idsShown;
  $('selectAll').disabled = loading || running || !selectable.length;
  $('selectAll').checked = !!selectable.length && idsShown === selectable.length;
  $('selectAll').indeterminate = idsShown > 0 && idsShown < selectable.length;
  $('selectLabel').textContent = filtered() ? 'Select all matches' : 'Select all';
  $('reset').hidden = !filtered();
  $('actionBar').hidden = !running && !selected.size;
  $('review').disabled = stale || running || loading;
  $('review').title = stale ? 'Refresh to reconnect to YouTube' : 'Review selected videos';
  if (!running) {
    const restore = selected.size && [...selected].every(id => prefs.marked.has(id));
    $('mark').querySelector('span').textContent = restore ? 'Restore YouTube status' : 'Mark as not watched';
    $('mark').title = restore ? 'Show the original YouTube progress in YT Cleanup' : 'Only changes YT Cleanup on this device';
    $('selectedCount').textContent = count(selected.size) + ' selected';
    $('selectedInfo').textContent = stale ? 'Refresh to reconnect' : hidden ? count(hidden) + ' hidden by filters' : '';
  }
  for (const card of root.children) {
    const item = shown[Number(card.dataset.index)];
    card.querySelector('.pick').setAttribute('aria-checked', String(selected.has(item.id)));
  }
}

function pick(index, range) {
  const item = shown[index];
  if (loading || running || !item.selectable) return;
  dismissFeedback();
  const include = !selected.has(item.id);
  if (range && anchor !== null) {
    setSelection(selected, shown.slice(Math.min(anchor, index), Math.max(anchor, index) + 1), include);
  } else {
    setSelection(selected, [item], include);
  }
  anchor = index;
  updateSelection();
}

function makeCard(item, index) {
  const card = $('card').content.firstElementChild.cloneNode(true);
  card.className = item.status;
  card.dataset.index = index;
  const find = name => card.querySelector('.' + name);
  const img = card.querySelector('img');
  if (item.thumbnail) {
    img.onerror = () => { img.hidden = true; };
    img.src = item.thumbnail;
  } else img.hidden = true;
  const checkpoint = item.status === 'started' ? item.progress + '% watched' : statuses[item.status];
  const button = find('pick');
  button.setAttribute('aria-checked', String(selected.has(item.id)));
  button.setAttribute('aria-label', item.title + ', ' + checkpoint);
  button.disabled = !item.selectable;
  button.title = item.selectable ? 'Click to select · Shift-click for a range' :
    item.unavailable ? 'Unavailable on YouTube' : 'Duplicate or missing video ID';
  button.onclick = event => pick(index, event.shiftKey);
  find('duration').textContent = item.duration;
  if (item.progress) card.querySelector('progress').value = item.progress;
  else find('track').hidden = true;
  const link = find('videoTitle');
  link.textContent = item.title;
  link.title = item.title;
  const manual = item.status === 'unwatched';
  if (item.status !== 'unavailable') {
    link.href = find('play').href = videoURL(item.id) + (manual ? '&t=0s' : '');
    find('play').setAttribute('aria-label', 'Play ' + item.title + ' on YouTube');
    find('play').title = 'Play on YouTube';
  }
  const channel = find('channel');
  channel.textContent = item.channel;
  channel.title = 'Filter by ' + item.channel;
  channel.onclick = () => facets.quickChannel(item.channelKey);
  const progress = find('status');
  if (item.status === 'watched') progress.append(find('box').firstElementChild.cloneNode(true));
  progress.append(checkpoint);
  progress.disabled = !item.selectable;
  if (item.selectable) {
    const previous = item.original ? item.original + '% watched' : 'no progress';
    progress.title = manual ? 'Restore YouTube status (' + previous + ')' : 'Mark as not watched in YT Cleanup only';
    progress.setAttribute('aria-label', checkpoint + ' · ' + progress.title + ' · ' + item.title);
    progress.onclick = () => markVideos([item.id], manual);
  }
  if (item.added) {
    find('added').textContent = 'Added ' + displayDate(item.added);
    find('added').title = item.recorded ? 'Save observed in this Chrome profile' : 'From your Watch Later export';
  }
  else if (hasDates || facets.values.date.preset === 'unknown') find('added').textContent = 'Date unknown';
  return card;
}

const observer = new IntersectionObserver(entries => {
  if (entries.some(entry => entry.isIntersecting)) renderNext();
}, {rootMargin: '1000px'});
function renderNext() {
  observer.disconnect();
  const fragment = document.createDocumentFragment();
  const end = Math.min(rendered + 80, shown.length);
  while (rendered < end) {
    fragment.append(makeCard(shown[rendered], rendered));
    rendered++;
  }
  root.append(fragment);
  if (rendered < shown.length) observer.observe($('sentinel'));
}

function refreshView(keepPosition = false) {
  const previousEnd = rendered;
  const result = filterLibrary(library, $('search').value, status, sortValue, {...facets.values, nativeOrder});
  shown = result.shown;
  selectable = shown.filter(item => item.selectable);
  anchor = null;
  for (const button of filters) {
    const key = button.dataset.filter;
    button.setAttribute('aria-pressed', String(key === status));
    button.querySelector('span').textContent = loading ? '' : count(result.counts[key]);
    button.hidden = ['unavailable','unwatched'].includes(key) && !result.counts[key] && key !== status;
  }
  const time = totalTime(library);
  const total = hiddenCount ? count(library.length) + ' of ' + videos(library.length + hiddenCount) : videos(library.length);
  $('summary').textContent = loading || emptyReason ? '' : [total, time, hiddenCount && count(hiddenCount) + ' hidden']
    .filter(Boolean).join('   ·   ');
  $('summary').title = hiddenCount ? 'YouTube is hiding unavailable videos. Only visible videos can be selected.' : '';
  $('state').hidden = true;
  if (loading) {
    setState('Loading Watch Later…', 'Keep the YouTube tab open while YT Cleanup collects your videos.');
  } else if (emptyReason) {
    setState('Check your YouTube tab', emptyReason, 'Open YouTube', () => session.showYouTube());
  } else if (!library.length && partial) {
    setState('No videos left in this view', 'YouTube may still have more videos. Check the YouTube tab and try again.');
  } else if (!library.length) {
    setState('Your Watch Later is empty', 'Save videos on YouTube, then click Refresh to see them here.');
  } else if (!shown.length) {
    setState('No matching videos', 'Try another channel, date range, search or playback filter.', 'Clear filters', () => {
      resetFilters();
      refreshView();
    });
  }
  root.replaceChildren();
  rendered = 0;
  renderNext();
  if (keepPosition === true) {
    while (rendered < Math.min(shown.length, previousEnd)) renderNext();
  }
  updateSelection();
}

function lockControls() {
  const locked = running || loading;
  $('openHistory').disabled = $('noticeHistory').disabled = locked;
  $('refresh').disabled = locked;
  $('search').disabled = locked;
  $('sort').disabled = $('channels').disabled = locked || !library.length;
  $('dates').disabled = locked;
  $('reset').disabled = locked;
  $('mark').disabled = locked;
  for (const button of filters) button.disabled = locked;
  $('clear').hidden = $('review').hidden = $('mark').hidden = running;
  $('stop').hidden = $('meter').hidden = !running;
  root.inert = locked;
  document.body.classList.toggle('loading', loading);
}

async function scan(resume = false, direction = '', reload = false) {
  if (loading || running) return;
  dismissFeedback();
  loading = true;
  stale = false;
  partial = false;
  emptyReason = scanWarning = '';
  settled = 0;
  if (!resume) {
    hiddenCount = 0;
    source = [];
    owner = nativeOrder = '';
    prefs = {marked:new Set(), dates:new Map()};
    tracking = {dates:new Map(), total:0, enabled:false};
    selected.clear();
    resetFilters();
    buildLibrary();
  }
  notice('');
  lockControls();
  if (!resume) refreshView();
  else {
    $('selectAll').disabled = true;
    $('review').disabled = true;
    $('clear').disabled = true;
    if (direction) setState('Sorting Watch Later…', 'Waiting for YouTube to confirm the order and reload the list.');
    else setState('Checking Watch Later…', 'Looking for more videos on the current YouTube page.');
  }
  try {
    const {items, complete, reason, owner:profile, nativeOrder:order, sortFailure, hiddenCount:gap} =
      await session.scan(resume && !reload, direction, owner);
    if (sortFailure) throw new Error(sortFailure);
    if (resume && !complete && !items.length) throw new Error(reason);
    if (resume && owner !== profile) throw new Error('The playlist owner changed. Refresh to start again.');
    owner = profile;
    source = items;
    hiddenCount = gap || 0;
    nativeOrder = order;
    if (direction && order === direction) setOrder('yt-' + direction);
    else if (direction || (sortValue.startsWith('yt-') && (!order || (!complete && sortValue !== 'yt-' + order)))) {
      setOrder('original');
      scanWarning += 'YouTube’s date order could not be verified. Showing playlist order. ';
    }
    try {
      if (items.length) prefs = loadPreferences(owner);
    } catch {
      prefs = {marked:new Set(), dates:new Map()};
      scanWarning += 'Saved marks and dates could not be loaded. ';
    }
    try {
      settled = await settleRemovals(owner, new Set(items.map(item => item.id)), complete);
    } catch {
      scanWarning += 'Could not check your last removal against History. ';
    }
    try {
      await readTracking();
      if (tracking.writeError) scanWarning += 'Some automatic dates could not be saved. ';
    } catch {
      tracking = {dates:new Map(), total:0, enabled:false};
      scanWarning += 'Automatic save dates are unavailable. Check the extension permissions. ';
    }
    buildLibrary();
    if (resume) {
      const ids = new Set(library.filter(item => item.selectable).map(item => item.id));
      for (const id of selected) if (!ids.has(id)) selected.delete(id);
    }
    if (!complete) {
      if (!items.length) emptyReason = reason;
      else {
        partial = true;
        scanWarning += reason;
      }
    }
    if (library.some(item => !item.selectable && item.status !== 'unavailable')) {
      scanWarning += ' Duplicate IDs cannot be removed safely. Those videos are view-only.';
    }
  } catch (error) {
    if (resume) {
      stale = true;
      scanWarning = error.message;
    } else {
      emptyReason = error.message;
      try {
        await readTracking();
        buildLibrary();
      } catch {
        scanWarning = 'Could not check automatic save settings.';
      }
    }
  } finally {
    loading = false;
    $('clear').disabled = false;
    const found = settled ? videos(settled) + ' from an interrupted removal ' + (settled === 1 ? 'has' : 'have') +
      ' left Watch Later. You can restore ' + (settled === 1 ? 'it' : 'them') + ' from History. ' : '';
    notice(found + scanWarning, !!scanWarning);
    $('noticeHistory').hidden = !settled;
    lockControls();
    refreshView();
  }
}

$('refresh').onclick = () => scan();
$('resume').onclick = () => scan(true);
$('youtube').onclick = () => session.showYouTube();
$('help').onclick = () => $('about').showModal();
$('search').oninput = refreshView;
$('reset').onclick = () => {
  resetFilters();
  refreshView();
};
$('mark').onclick = () => {
  const ids = [...selected];
  markVideos(ids, ids.every(id => prefs.marked.has(id)), true);
};
function setOrder(value) {
  sortValue = value;
  $('sort').value = value;
  $('sortLabel').textContent = $('sort').selectedOptions[0].textContent;
}
$('sort').onchange = () => {
  const value = $('sort').value;
  if (value.startsWith('yt-') && (!nativeOrder || (partial && value !== 'yt-' + nativeOrder))) {
    setOrder(sortValue);
    if (stale) {
      notice('Refresh to reconnect before changing the YouTube order.', true);
      return;
    }
    requestedOrder = value.slice(3);
    $('orderText').textContent = 'YT Cleanup will choose “Date added (' + requestedOrder +
      ')” on YouTube for your entire playlist, including videos outside these filters.';
    $('orderDialog').showModal();
    return;
  }
  setOrder(value);
  refreshView();
};
$('cancelOrder').onclick = () => $('orderDialog').close();
$('applyOrder').onclick = () => {
  $('orderDialog').close();
  if (!stale) scan(true, requestedOrder);
};
for (const button of filters) {
  button.onclick = () => {
    status = button.dataset.filter;
    refreshView();
  };
}
for (const mode of ['grid', 'list']) {
  $(mode).onclick = () => {
    root.classList.toggle('list', mode === 'list');
    $('grid').setAttribute('aria-pressed', String(mode === 'grid'));
    $('list').setAttribute('aria-pressed', String(mode === 'list'));
  };
}
$('selectAll').onchange = () => {
  dismissFeedback();
  setSelection(selected, selectable, $('selectAll').checked);
  anchor = null;
  updateSelection();
};
$('clear').onclick = () => {
  selected.clear();
  anchor = null;
  updateSelection();
};
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || running || loading || event.altKey || event.isComposing) return;
  if (event.target.matches('input[type=search], select')) return;
  if (event.key === 'Escape') $('clear').click();
  if (event.key === '/' && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    $('search').focus();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
    event.preventDefault();
    dismissFeedback();
    setSelection(selected, selectable, true);
    updateSelection();
  }
});

$('review').onclick = () => {
  if (!selected.size || loading || running || stale) return;
  review = library.filter(item => selected.has(item.id) && item.selectable);
  if (!review.length) return;
  $('question').textContent = 'Remove ' + videos(review.length) + ' from Watch Later?';
  const hidden = review.length - selectable.filter(item => selected.has(item.id)).length;
  $('impact').textContent = (hidden ? videos(hidden) + (hidden === 1 ? ' is' : ' are') + ' hidden by your current filters. ' : '') +
    'YT Cleanup keeps a local history so you can restore individual videos later. Keep the YouTube tab visible during removal and use Stop there to end the batch early.';
  $('remove').textContent = 'Remove ' + count(review.length);
  const fragment = document.createDocumentFragment();
  for (const item of review) {
    const row = document.createElement('div');
    row.className = 'reviewRow';
    const img = new Image();
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.alt = '';
    img.src = item.thumbnail;
    const name = document.createElement('span');
    name.textContent = item.title;
    const byline = document.createElement('small');
    byline.textContent = [item.channel, item.duration, item.added && 'Added ' + displayDate(item.added)].filter(Boolean).join(' · ');
    name.append(byline);
    row.append(img, name);
    fragment.append(row);
  }
  $('reviewList').replaceChildren(fragment);
  $('confirm').showModal();
  $('reviewList').scrollTop = 0;
};
$('confirm').onclose = () => {
  $('reviewList').replaceChildren();
  review = [];
};
$('cancel').onclick = () => $('confirm').close();
function downloadLinks(items, name = 'Watch Later') {
  const text = items.map(item => {
    const meta = item.removedAt ? [item.channel,new Date(item.removedAt).toLocaleString()].filter(Boolean).join(' · ') : '';
    return [item.title,meta,videoURL(item.id)].filter(Boolean).join('\r\n');
  }).join('\r\n\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type: 'text/plain;charset=utf-8'}));
  a.download = name + ' - ' + new Date().toISOString().slice(0, 10) + '.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
$('download').onclick = () => downloadLinks(review);
async function restoreVideos(ids, expectedOwner, checking) {
  if (!ids.length || ids.some(id => !/^[\w-]{11}$/.test(id)) ||
      owner !== expectedOwner || loading || running || stale || emptyReason) {
    throw new Error('Refresh Watch Later before restoring.');
  }
  if (partial) throw new Error('Finish loading Watch Later with Check again before restoring.');
  const present = new Set(library.map(item => item.id));
  const missing = ids.filter(id => !present.has(id));
  if (!missing.length) return;
  dismissFeedback();
  loading = true;
  lockControls();
  updateSelection();
  let result;
  try {
    result = await session.restore(missing, expectedOwner);
  } catch {
    stale = true;
    throw new Error('Check the YouTube tab and account, then refresh Watch Later before trying again.');
  } finally {
    loading = false;
    lockControls();
    updateSelection();
  }
  if (result === 'unavailable') throw new Error('YouTube’s save action is unavailable. Refresh and try again.');
  if (result === 'rejected' && ids.length === 1) throw new Error('YouTube declined the save. Check that this video is still available.');
  checking();
  // Reload the companion rather than trusting an optimistic edit, retaining
  // the manager’s selections, filters and expected owner across the new scan.
  await scan(true, '', true);
  if (stale || owner !== expectedOwner) {
    throw new Error('Couldn’t verify the updated playlist. Check the account and refresh Watch Later.');
  }
  const updated = new Set(source.map(item => item.id));
  const restored = ids.filter(id => updated.has(id)).length;
  if (!restored && ids.length === 1) {
    throw new Error('Couldn’t confirm this video in Watch Later. Refresh to check before trying again.');
  }
  const warning = restored < ids.length;
  const message = warning
    ? count(restored) + ' of ' + videos(ids.length) + ' confirmed in Watch Later. Refresh before retrying the rest.'
    : ids.length === 1 ? 'Video restored to Watch Later.' : videos(restored) + ' restored to Watch Later.';
  if (!$('historyDialog').open && !scanWarning) notice(message, warning);
  return {message, warning};
}
setupHistory(() => ({owner, items:library}), downloadLinks, async (...args) => {
  try { return await restoreVideos(...args); }
  catch (error) {
    if (!$('historyDialog').open) notice(error.message, true);
    throw error;
  }
});
$('stop').onclick = () => {
  stopped = true;
  $('stop').textContent = 'Stopping…';
  $('stop').disabled = true;
};
$('remove').onclick = async () => {
  if (running || loading || stale || !$('confirm').open || !review.length) return;
  const batch = review.slice();
  dismissFeedback();
  $('confirm').close();
  running = true;
  stopped = false;
  lockControls();
  updateSelection();
  notice('');
  $('stop').disabled = false;
  $('stop').textContent = 'Stop after this video';
  $('meter').max = batch.length;
  const progress = done => {
    $('meter').value = done;
    $('selectedCount').textContent = count(done) + ' of ' + count(batch.length) + ' checked';
    $('selectedInfo').textContent = 'Removing from Watch Later…';
  };
  progress(0);
  let position = 0;
  let historyError = false;
  let uncertain = false;
  let draft;
  const {removed, failures, fatal} = await removeBatch(batch, {
    remove: async id => {
      draft = await beginRemoval(owner, batch[position]);
      const result = await session.remove(id, ++position, batch.length);
      if (!result.ok && !result.uncertain) await draft.discard();
      return result;
    },
    stopped: () => stopped || stale,
    report: async (item, result, done) => {
      if (result.ok) {
        if (!await draft.confirm()) historyError = true;
        selected.delete(item.id);
        const card = root.querySelector('[data-index="' + shown.indexOf(item) + '"]');
        if (card) card.hidden = true;
      } else if (result.uncertain) {
        uncertain = true;
        if (!draft.keep()) historyError = true;
      }
      progress(done);
    },
  });
  await session.finishRemoval();
  source = source.filter(item => !removed.has(item.id));
  if (removed.size) {
    for (const id of removed) tracking.dates.delete(id);
    try {
      const reply = await chrome.runtime.sendMessage({
        type:'latergrid:tracking', command:'forget', ids:[...removed]
      });
      if (!reply?.ok) throw new Error();
    } catch {
      scanWarning += ' Could not clear all automatic dates for removed videos.';
    }
  }
  const updated = withoutVideos(prefs, removed);
  if (!commit(updated)) {
    prefs = updated;
    buildLibrary();
    scanWarning += ' Could not clear local dates and marks for removed videos.';
  }
  if (fatal) stale = true;
  if (removed.size && !partial && !stale) {
    facets.afterRemoval(batch.filter(item => removed.has(item.id)));
  }
  running = false;
  lockControls();
  refreshView();
  const report = [videos(removed.size) + ' removed from Watch Later.'];
  if (stopped && selected.size) report.push('Stopped at your request.');
  if (selected.size) report.push(count(selected.size) + ' still selected.');
  if (failures.length) report.push(failures.at(-1).reason);
  else if (stale) report.push('Disconnected. Refresh to check the playlist.');
  if (uncertain) report.push('If the last video was removed, it will be in History after you refresh.');
  if (scanWarning) report.push(scanWarning);
  if (historyError) report.push('Some history is temporary. Open history and save links before closing this window.');
  notice(report.join(' '), historyError || !!failures.length || stale || !!scanWarning);
  $('noticeHistory').hidden = !removed.size;
  window.scrollTo({top: 0, behavior: 'instant'});
};
scan();
