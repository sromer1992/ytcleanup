import {Session} from './session.js';
import {statuses, prepare, filterLibrary, totalTime, setSelection, validVideoId, videoURL, removeBatch} from './library.js';
import {loadPreferences, updatePreferences, withoutVideos, displayDate, changeMarks, applyDates, keyFor} from './preferences.js';
import {batchSummary, reconcileSelection, pageRange, searchHandler, selectAllShortcut, showPages} from './view.js';
import {createFilters} from './filters.js';
import {createSubjectUI, settingKey} from './subject-ui.js';
import {beginRemoval, settleRemovals, setupHistory} from './history.js';

const $ = id => document.getElementById(id);
const filters = document.querySelectorAll('[data-filter]');
const selected = new Set();
let pendingSelection = 0;
let keepSelection = false;
const removedChannels = new Set();
const removedSubjects = new Set();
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
const visibleIds = new Set();
let rendered = 0;
let page = pageRange(0, 240);
let duration = '';
let externalChange = false;
let savingDates = false;
const search = searchHandler(() => library.length, refreshView);
const ownerWarning = 'Couldn’t identify the Watch Later owner. You can browse videos, but playlist changes are disabled. Refresh to check again.';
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
let tracking = {dates:new Map(), total:0, enabled:true};
let nativeOrder = '';
let sortValue = 'original';
let requestedOrder = '';

const facets = createFilters(refreshView, async (dates, enabled, clear) => {
  savingDates = true;
  try {
    prefs = await applyDates(owner, dates, async () => {
      if (enabled !== tracking.enabled || clear) await readTracking('configure', {enabled, clear});
    });
    buildLibrary();
  } finally {
    savingDates = false;
    syncPreferences();
  }
});

const subjects = createSubjectUI({
  context: () => ({owner, library}),
  matches: () => filterLibrary(library, $('search').value, status, 'original', facets.values).shown,
  refresh: refreshView,
  rebuild() {
    buildLibrary();
    refreshView(true);
  },
  commit,
});

function syncPreferences() {
  if (!externalChange || running || savingDates || loading) return;
  externalChange = false;
  subjects.sync();
  try {
    prefs = loadPreferences(owner);
    dismissFeedback();
    buildLibrary();
    refreshView(true);
  } catch {
    notice('Saved preferences are damaged. They have been left untouched.', true);
  }
}
window.addEventListener('storage', event => {
  if (event.key === keyFor(owner) || event.key === settingKey || event.key === null) {
    externalChange = true;
    syncPreferences();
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
  library = prepare(source, prefs, tracking.dates, subjects.detect);
  duration = totalTime(library);
  facets.setLibrary(library, prefs.dates, tracking);
  sortValue = $('sort').value;
}

function commit(change) {
  try { prefs = updatePreferences(owner, change); }
  catch { return false; }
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
  let before;
  if (!commit(current => {
    before = current.marked;
    return changeMarks(current, ids, restore);
  })) {
    notice('Could not save the change. Check local storage and try again.', true);
    return;
  }
  if (bulk) selected.clear();
  refreshView(true, new Set(ids));
  dismissFeedback();
  $('feedback').querySelector('span').textContent = restore ?
    'Restored YouTube progress for ' + videos(ids.length) + '.' :
    'Marked ' + videos(ids.length) + ' as not watched in YT Cleanup only.';
  $('undo').onclick = () => {
    if (commit(current => {
      const marked = new Set(current.marked);
      for (const id of ids) {
        if (before.has(id)) marked.add(id);
        else marked.delete(id);
      }
      return {...current, marked};
    })) refreshView(true, new Set(ids));
    else notice('Could not restore the previous marks.', true);
    dismissFeedback();
  };
  $('feedback').hidden = false;
  announce($('feedback').querySelector('span').textContent);
  feedbackTimer = setTimeout(dismissFeedback, 8000);
}

function resetFilters() {
  status = 'all';
  $('search').value = '';
  facets.reset();
  subjects.reset();
}

function clearFilters() {
  resetFilters();
  refreshView();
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

function announce(text) {
  $('announcement').textContent = text || '';
}
function notice(text, warning = false) {
  announce(text);
  $('noticeHistory').hidden = true;
  $('resume').hidden = !partial || stale || loading || running;
  $('notice').hidden = !text;
  $('notice').classList.toggle('warn', warning);
  $('noticeText').textContent = text;
}
$('dismiss').onclick = () => notice('');

function setState(heading, details, action, callback) {
  $('state').hidden = false;
  announce(heading + ' ' + details);
  title.textContent = heading;
  description.textContent = details;
  $('stateButton').hidden = !action;
  $('stateButton').textContent = action || '';
  $('stateButton').onclick = callback || null;
}

function updateSelection(singleIndex) {
  let idsShown = 0;
  for (const id of selected) if (visibleIds.has(id)) idsShown++;
  if (!selected.size) {
    keepSelection = false;
    pendingSelection = 0;
  }
  const hidden = selected.size - idsShown - pendingSelection;
  $('selectAll').disabled = loading || running || !visibleIds.size;
  $('selectAll').checked = !!visibleIds.size && idsShown === visibleIds.size;
  $('selectAll').indeterminate = idsShown > 0 && idsShown < visibleIds.size;
  $('actionBar').hidden = !running && !selected.size;
  $('review').disabled = !owner || stale || running || loading || pendingSelection > 0;
  $('mark').disabled = running || loading || pendingSelection > 0;
  $('review').title = !owner ? ownerWarning : stale ? 'Refresh to reconnect to YouTube' :
    pendingSelection ? 'Load the remaining videos before removing them' : 'Review selected videos';
  if (!running) {
    const restore = selected.size && [...selected].every(id => prefs.marked.has(id));
    $('mark').querySelector('span').textContent = restore ? 'Restore YouTube status' : 'Mark as not watched';
    $('mark').title = restore ? 'Show the original YouTube progress in YT Cleanup' : 'Only changes YT Cleanup on this device';
    $('selectedCount').textContent = count(selected.size) + ' selected';
    $('selectedInfo').textContent = stale ? 'Refresh to reconnect' :
      pendingSelection ? count(pendingSelection) + ' not loaded · Refresh' :
      hidden ? count(hidden) + ' hidden by filters' : '';
  }
  const cards = singleIndex === undefined ? root.children : [root.children[singleIndex - page.start]];
  for (const card of cards) {
    if (!card) continue;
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
  updateSelection(range ? undefined : index);
}

root.onclick = event => {
  const card = event.target.closest('article');
  if (!card || running || loading) return;
  const index = Number(card.dataset.index);
  const item = shown[index];
  if (!item) return;
  if (event.target.closest('.pick')) pick(index, event.shiftKey);
  if (event.target.closest('.channel')) facets.quickChannel(item.channelKey);
  if (event.target.closest('.subject')) subjects.edit(item);
  if (event.target.closest('.status') && item.selectable) markVideos([item.id], item.status === 'unwatched');
};

function makeCard(item, index) {
  const card = $('card').content.firstElementChild.cloneNode(true);
  card.className = item.status;
  card.dataset.index = index;
  if (item.selectable) card.id = 'video-' + item.id;
  const find = name => card.querySelector('.' + name);
  const img = card.querySelector('img');
  if (item.thumbnail) {
    img.onerror = () => { img.hidden = true; };
    img.src = item.thumbnail;
  } else img.hidden = true;
  const checkpoint = item.status === 'started' ? item.progress + '% watched' : statuses[item.status];
  const button = find('pick');
  button.setAttribute('aria-checked', String(selected.has(item.id)));
  button.setAttribute('aria-label', [item.title, checkpoint, item.duration].filter(Boolean).join(', '));
  button.disabled = !item.selectable;
  button.title = item.selectable ? 'Click to select · Shift-click for a range' :
    item.unavailable ? 'Unavailable on YouTube' : 'Duplicate or missing video ID';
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
  const progress = find('status');
  if (item.status === 'watched') progress.append(find('box').firstElementChild.cloneNode(true));
  progress.append(checkpoint);
  progress.disabled = !item.selectable;
  if (item.selectable) {
    const previous = item.original ? item.original + '% watched' : 'no progress';
    progress.title = manual ? 'Restore YouTube status (' + previous + ')' : 'Mark as not watched in YT Cleanup only';
    progress.setAttribute('aria-label', checkpoint + ' · ' + progress.title + ' · ' + item.title);
  }
  if (item.added) {
    find('added').textContent = 'Added ' + displayDate(item.added);
    find('added').title = item.recorded ? 'Save observed in this Chrome profile' : 'From your Watch Later export';
  }
  else if (facets.showUnknownDates) find('added').textContent = 'Date unknown';
  if (item.subjects && item.status !== 'unavailable') {
    const subject = find('subject');
    const names = item.subjects.join(' · ');
    subject.hidden = false;
    subject.disabled = !owner || !item.selectable;
    subject.querySelector('span').textContent = names;
    subject.title = subject.disabled ? names : 'Edit subjects for ' + item.title;
    subject.setAttribute('aria-label', (subject.disabled ? 'Subjects ' : 'Edit subjects ') + names + ' for ' + item.title);
  }
  return card;
}

const observer = new IntersectionObserver(entries => {
  if (entries.some(entry => entry.isIntersecting)) renderNext();
}, {rootMargin: '1000px'});
function renderNext() {
  observer.disconnect();
  const fragment = document.createDocumentFragment();
  const end = Math.min(rendered + 80, page.end);
  while (rendered < end) {
    fragment.append(makeCard(shown[rendered], rendered));
    rendered++;
  }
  root.append(fragment);
  if (rendered < page.end) observer.observe($('sentinel'));
}

function goToPage(index, keepPosition = false) {
  const previousEnd = rendered;
  page = pageRange(shown.length, 240, index);
  showPages('videoPages', page, shown.length, next => {
    if (running || loading) return;
    goToPage(next);
    window.scrollTo({top:0, behavior:'instant'});
    root.querySelector('.pick:enabled, a[href]')?.focus({preventScroll:true});
  });
  root.replaceChildren();
  rendered = page.start;
  renderNext();
  if (keepPosition) while (rendered < Math.min(page.end, previousEnd)) renderNext();
}

function refreshView(keepPosition = false, changed = null) {
  search.cancel();
  const previous = shown;
  const result = filterLibrary(library, $('search').value, status, sortValue, {...facets.values, nativeOrder, subjects:subjects.active});
  shown = result.shown;
  visibleIds.clear();
  for (const item of shown) if (item.selectable) visibleIds.add(item.id);
  const filtered = status !== 'all' || !!$('search').value.trim() || facets.active || subjects.active.size > 0;
  $('selectLabel').textContent = filtered ? 'Select all matches' : 'Select all';
  $('reset').hidden = !filtered;
  anchor = null;
  for (const button of filters) {
    const key = button.dataset.filter;
    button.setAttribute('aria-pressed', String(key === status));
    button.querySelector('span').textContent = loading ? '' : count(result.counts[key]);
    button.hidden = ['unavailable','unwatched'].includes(key) && !result.counts[key] && key !== status;
  }
  const total = hiddenCount ? count(library.length) + ' of ' + videos(library.length + hiddenCount) : videos(library.length);
  $('summary').textContent = loading || emptyReason ? '' : [total, duration, hiddenCount && count(hiddenCount) + ' hidden']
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
    setState('No matching videos', 'Try a different search or clear your filters.', 'Clear filters', clearFilters);
  }
  // In the common case marking does not change order or membership.
  if (changed && previous.length === shown.length && shown.every((item,i) => item.index === previous[i].index)) {
    for (let i = page.start; i < rendered; i++) {
      if (!changed.has(shown[i].id)) continue;
      const card = root.children[i - page.start];
      const focused = card.contains(document.activeElement);
      const updated = makeCard(shown[i], i);
      card.replaceWith(updated);
      if (focused) updated.querySelector('.status').focus({preventScroll:true});
    }
  } else goToPage(keepPosition === true ? page.index : 0, keepPosition === true);
  updateSelection();
}

function lockControls() {
  const locked = running || loading;
  $('openHistory').disabled = $('noticeHistory').disabled = locked;
  $('settings').disabled = $('refresh').disabled = locked;
  $('search').disabled = locked;
  $('sort').disabled = $('channels').disabled = $('subjects').disabled = locked || !library.length;
  $('dates').disabled = locked;
  $('reset').disabled = locked;
  $('mark').disabled = locked;
  for (const button of filters) button.disabled = locked;
  $('clear').hidden = $('review').hidden = $('mark').hidden = running;
  $('stop').hidden = $('meter').hidden = !running;
  root.inert = $('videoPages').inert = locked;
  document.body.classList.toggle('loading', loading);
}

function settledText() {
  return settled && videos(settled) + ' from an interrupted removal ' + (settled === 1 ? 'has' : 'have') +
    ' left Watch Later. You can restore ' + (settled === 1 ? 'it' : 'them') + ' from History.';
}

async function scan(mode = 'fresh', direction = '') {
  const resume = mode !== 'fresh';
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
    removedChannels.clear();
    removedSubjects.clear();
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
    else if (mode === 'reload') setState('Refreshing Watch Later…', 'Checking the latest playlist on YouTube.');
    else setState('Checking Watch Later…', 'Looking for more videos on the current YouTube page.');
  }
  try {
    const {items, complete, verifiedTotal, reason, owner:profile, nativeOrder:order, sortFailure, hiddenCount:gap} =
      await session.scan(mode === 'continue', direction, owner);
    if (sortFailure) throw new Error(sortFailure);
    if (resume && !complete && !items.length) throw new Error(reason);
    if (resume && owner !== profile) {
      throw new Error(keepSelection
        ? 'The playlist owner changed. Switch back and refresh, or clear the selection to start over.'
        : 'The playlist owner changed. Refresh to start again.');
    }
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
      scanWarning += 'Saved preferences could not be loaded. ';
    }
    try {
      if (owner) settled = await settleRemovals(owner, new Set(items.map(item => item.id)), complete);
    } catch {
      scanWarning += 'Could not check your last removal against History. ';
    }
    try {
      await readTracking('read', {complete:!!owner && complete && verifiedTotal === true && !gap && !reason &&
        items.every(item => item.id && !item.unavailable)});
      if (tracking.writeError) scanWarning += 'Some automatic dates could not be saved. ';
    } catch {
      tracking = {dates:new Map(), total:0, enabled:false};
      scanWarning += 'Automatic save dates are unavailable. Check the extension permissions. ';
    }
    buildLibrary();
    if (resume) {
      pendingSelection = reconcileSelection(selected, library, complete);
      if (pendingSelection) keepSelection = true;
      if (complete && removedChannels.size) {
        facets.afterRemoval(removedChannels);
        removedChannels.clear();
        subjects.afterRemoval(removedSubjects, library);
        removedSubjects.clear();
      }
    }
    if (!complete) {
      if (!items.length) emptyReason = reason;
      else {
        partial = true;
        scanWarning += reason;
      }
    }
    if (!owner && complete) scanWarning += ownerWarning;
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
    notice([settledText(), scanWarning].filter(Boolean).join(' '), !!scanWarning);
    $('noticeHistory').hidden = !settled;
    lockControls();
    refreshView();
    syncPreferences();
    if (!scanWarning && !emptyReason && source.length) announce(videos(library.length) + ' loaded.');
  }
}

// A failed automatic refresh can be retried without losing the unfinished batch.
$('refresh').onclick = () => keepSelection ? scan('reload') : scan();
$('resume').onclick = () => scan('continue');
$('youtube').onclick = () => session.showYouTube();
$('help').onclick = () => $('about').showModal();
$('search').oninput = search.schedule;
$('reset').onclick = clearFilters;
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
    if (!owner) return notice(ownerWarning, true);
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
  if (!stale) scan('continue', requestedOrder);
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

function selectMatches(checked) {
  dismissFeedback();
  search.flush();
  setSelection(selected, shown, checked);
  updateSelection();
}

$('selectAll').onchange = () => {
  anchor = null;
  selectMatches($('selectAll').checked);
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
  if (selectAllShortcut(event)) {
    event.preventDefault();
    selectMatches(true);
  }
});

$('review').onclick = () => {
  if (!owner || !selected.size || pendingSelection || loading || running || stale) return;
  search.flush();
  review = library.filter(item => selected.has(item.id) && item.selectable);
  if (!review.length) return;
  $('question').textContent = 'Remove ' + videos(review.length) + ' from Watch Later?';
  const hidden = review.filter(item => !visibleIds.has(item.id)).length;
  $('impact').textContent = (hidden ? videos(hidden) + (hidden === 1 ? ' is' : ' are') + ' hidden by your current filters. ' : '') +
    'Restore videos later from History. Keep the YouTube tab visible until removal finishes. To stop early, click Stop after this video.';
  $('remove').textContent = 'Remove ' + count(review.length);
  reviewPage(0);
  $('confirm').showModal();
  $('reviewList').scrollTop = 0;
};
function reviewPage(index) {
  const range = pageRange(review.length, 100, index);
  showPages('reviewPages',range,review.length,next => {
    reviewPage(next);
    $('reviewList').focus();
  });
  const fragment = document.createDocumentFragment();
  for (const item of review.slice(range.start, range.end)) {
    const row = document.createElement('div');
    row.className = 'reviewRow';
    const img = new Image();
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.alt = '';
    img.onerror = () => { img.hidden = true; };
    if (item.thumbnail) img.src = item.thumbnail;
    else img.hidden = true;
    const name = document.createElement('span');
    name.textContent = item.title;
    const byline = document.createElement('small');
    byline.textContent = [item.channel, item.duration, item.added && 'Added ' + displayDate(item.added)].filter(Boolean).join(' · ');
    name.append(byline);
    row.append(img, name);
    fragment.append(row);
  }
  $('reviewList').replaceChildren(fragment);
  $('reviewList').scrollTop = 0;
}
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
  if (!ids.length || !ids.every(validVideoId) ||
      owner !== expectedOwner || loading || running || stale || emptyReason) {
    throw new Error('Refresh Watch Later before restoring.');
  }
  if (!owner) throw new Error(ownerWarning);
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
  } catch (error) {
    if (error.stale !== false) stale = true;
    throw error;
  } finally {
    loading = false;
    lockControls();
    syncPreferences();
    updateSelection();
  }
  if (result === 'unavailable') throw new Error('YouTube’s save action is unavailable. Refresh and try again.');
  if (result === 'rejected' && ids.length === 1) throw new Error('YouTube declined the save. Check that this video is still available.');
  checking();
  // Reload the companion rather than trusting an optimistic edit, retaining
  // the manager’s selections, filters and expected owner across the new scan.
  await scan('reload');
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
  if (!owner || running || loading || stale || !$('confirm').open || !review.length) return;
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
  let historyError = false;
  let uncertain = false;
  let draft;
  const warnings = [];
  const {removed, failures} = await removeBatch(batch, {
    remove: async (id, position, total) => {
      draft = await beginRemoval(owner, batch[position - 1]);
      const result = await session.remove(id, position, total);
      if (!result.ok && !result.uncertain) await draft.discard();
      return result;
    },
    stopped: () => stopped || stale,
    report: async (item, result, done) => {
      if (result.ok) {
        try { if (!await draft.confirm()) historyError = true; }
        catch { historyError = true; }
        selected.delete(item.id);
        removedChannels.add(item.channelKey);
        for (const name of item.subjects || []) removedSubjects.add(name);
        const card = $('video-' + item.id);
        if (card) card.hidden = true;
      } else if (result.uncertain) {
        uncertain = true;
        if (!draft.keep()) historyError = true;
      }
      progress(done);
    },
  });
  try { await session.finishRemoval(); }
  catch { stale = true; }
  source = source.filter(item => !removed.has(item.id));
  if (removed.size) {
    for (const id of removed) tracking.dates.delete(id);
    try {
      const reply = await chrome.runtime.sendMessage({
        type:'latergrid:tracking', command:'forget', owner, ids:[...removed]
      });
      if (!reply?.ok) throw new Error();
    } catch {
      warnings.push('Could not clear all automatic dates for removed videos.');
    }
  }
  if (removed.size && !commit(current => withoutVideos(current, removed))) {
    prefs = withoutVideos(prefs, removed);
    buildLibrary();
    warnings.push('Could not clear local dates, marks and subjects for removed videos.');
  }
  // Finish the edit session before reloading the companion. Keep the local
  // result as a fallback if YouTube is unavailable or the owner has changed.
  keepSelection = selected.size > 0;
  running = false;
  $('selectedCount').textContent = 'Refreshing Watch Later…';
  $('selectedInfo').textContent = '';
  await scan('reload');
  if (settled) warnings.push(settledText());
  else if (uncertain && (stale || partial)) warnings.push('If the last video was removed, it will be in History once your whole playlist loads.');
  if (scanWarning) warnings.push(scanWarning);
  if (!stale && source.some(item => removed.has(item.id))) {
    warnings.push('YouTube still lists some removed videos. Check the playlist before trying again.');
  }
  const report = batchSummary({removed:removed.size, remaining:selected.size, stopped,
    failure:failures.at(-1)?.reason, stale, warnings, historyError});
  notice(report.text, report.warning);
  $('noticeHistory').hidden = !removed.size && !settled;
  window.scrollTo({top: 0, behavior: 'instant'});
};
scan();
