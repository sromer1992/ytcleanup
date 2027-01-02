import {pageRange, showPages, searchHandler} from './view.js';
import {groupChannels} from './library.js';
import {rangeFor, displayDate, matchingDates} from './preferences.js';
import {parseWatchLaterCSV} from './import.js';

const $ = id => document.getElementById(id);
const optionName = preset => $('preset').querySelector('option[value="' + preset + '"]').textContent;

// Selections in either dialog stay separate from the active filters until Apply.
export function createFilters(refresh, saveDates) {
  let channels = new Set();
  let date = rangeFor('any');
  let library = [];
  let hasDates = false;
  let groups = [];
  let draftChannels;
  let dates = new Map();
  let tracking = {enabled:true, dates:new Map(), total:0};
  let clearTracked = false;
  let draftDates;
  let reading = false;

  function updateLabels() {
    const names = groups.filter(group => channels.has(group.key)).map(group => group.name);
    $('channels').querySelector('span').textContent = !channels.size ? 'All channels' :
      channels.size > 1 ? channels.size + ' channels' : names[0] || 'Selected channel';
    $('channels').title = names.join(', ') || 'Filter by YouTube channel';
    $('channels').classList.toggle('active', !!channels.size);
    let caption = 'Date added';
    if (date.preset === 'custom') {
      if (!date.from) caption = 'Through ' + displayDate(date.to);
      else if (!date.to) caption = 'From ' + displayDate(date.from);
      else if (date.from === date.to) caption = displayDate(date.from);
      else caption = displayDate(date.from) + ' – ' + displayDate(date.to);
    } else if (date.preset !== 'any') caption = optionName(date.preset);
    $('dates').querySelector('span').textContent = caption;
    $('dates').title = date.preset === 'any' ? 'Filter by date added to Watch Later' : caption;
    $('dates').classList.toggle('active', date.preset !== 'any');
  }

  function updateChannelCount() {
    $('applyChannels').textContent = draftChannels.size ? 'Apply (' + draftChannels.size + ')' : 'Apply';
    $('allChannels').disabled = !draftChannels.size;
  }

  const channelSearch = searchHandler(() => groups.length, () => listChannels());
  function listChannels(page = 0) {
    channelSearch.cancel();
    const fragment = document.createDocumentFragment();
    const search = $('channelSearch').value.trim().toLocaleLowerCase();
    const matches = groups.filter(({name,key}) => (name + ' ' + (key.startsWith('/') ? key.slice(1) : ''))
      .toLocaleLowerCase().includes(search));
    const range = pageRange(matches.length, 100, page);
    showPages('channelPages',range,matches.length, next => {
      listChannels(next);
      $('channelList').querySelector('input')?.focus();
    });
    for (const {key, name, count} of matches.slice(range.start, range.end)) {
      const handle = key.startsWith('/') ? key.slice(1) : '';
      const row = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = draftChannels.has(key);
      check.value = key;
      const channel = document.createElement('span');
      channel.textContent = name;
      if (handle && handle !== name) {
        const sub = document.createElement('small');
        sub.textContent = handle;
        channel.append(sub);
      }
      const total = document.createElement('span');
      total.textContent = count.toLocaleString();
      row.append(check, channel, total);
      fragment.append(row);
    }
    if (!fragment.childElementCount) fragment.append('No channels match your search.');
    $('channelList').replaceChildren(fragment);
    $('channelList').scrollTop = 0;
    updateChannelCount();
  }

  $('channels').onclick = () => {
    draftChannels = new Set(channels);
    $('channelSearch').value = '';
    listChannels();
    $('channelDialog').showModal();
  };
  $('channelList').onchange = event => {
    const check = event.target;
    if (check.checked) draftChannels.add(check.value);
    else draftChannels.delete(check.value);
    updateChannelCount();
  };
  $('channelSearch').oninput = channelSearch.schedule;
  $('channelDialog').onclose = channelSearch.cancel;
  $('allChannels').onclick = () => {
    draftChannels.clear();
    $('channelSearch').focus();
    $('channelSearch').value = '';
    listChannels();
  };
  $('cancelChannels').onclick = () => $('channelDialog').close();
  $('applyChannels').onclick = () => {
    channels = draftChannels;
    $('channelDialog').close();
    updateLabels();
    refresh();
  };

  function fillRange(range) {
    $('preset').value = range.preset;
    $('dateFrom').value = range.from;
    $('dateTo').value = range.to;
    $('dateError').textContent = '';
  }
  function hasDate(item) {
    return (draftDates || dates).has(item.id) || (!clearTracked && tracking.dates.has(item.id));
  }
  function coverage() {
    const known = library.filter(hasDate).length;
    $('coverage').textContent = !library.length ? 'Load your playlist to filter videos or import older dates.' :
      known ? 'Dates known for ' + known.toLocaleString() + ' of ' + library.length.toLocaleString() +
        ' videos. Ranges include both endpoints and skip unknown dates.' :
      'No dates recorded yet. Newest added and Oldest added work without an import when YouTube offers date sorting.';
    $('olderDates').hidden = !library.length;
    $('dateFrom').disabled = $('dateTo').disabled = $('preset').disabled = !library.length;
    $('forget').hidden = !(draftDates || dates).size;
    $('clearTracked').hidden = !tracking.total || clearTracked;
    $('trackingResult').textContent = clearTracked ?
      'Apply to clear tracked dates for this playlist.' : '';
  }

  $('dates').onclick = () => {
    draftDates = null;
    clearTracked = false;
    $('track').checked = tracking.enabled;
    $('olderDates').open = false;
    $('importResult').textContent = '';
    coverage();
    fillRange(date);
    $('dateDialog').showModal();
  };
  $('clearTracked').onclick = () => {
    clearTracked = true;
    fillRange(rangeFor('any'));
    coverage();
  };
  $('preset').onchange = () => fillRange(rangeFor($('preset').value));
  for (const id of ['dateFrom','dateTo']) {
    $(id).oninput = () => {
      $('preset').value = 'custom';
      $('dateError').textContent = '';
    };
  }
  $('import').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const [file] = $('file').files;
    if (!file) return;
    $('file').value = '';
    reading = true;
    $('cancelDates').disabled = $('applyDates').disabled = $('import').disabled = $('forget').disabled = true;
    draftDates = null;
    coverage();
    $('dateError').textContent = $('importResult').textContent = '';
    try {
      if (file.size > 4 * 1024 * 1024 || !/\.csv$/i.test(file.name)) {
        throw new Error('Choose just the extracted Watch Later CSV, up to 4 MB.');
      }
      const text = await file.text();
      const conflicts = new Set();
      const matches = matchingDates(parseWatchLaterCSV(text,id => conflicts.add(id)), library);
      draftDates = matches;
      $('importResult').textContent = file.name + ' · ' + matches.size.toLocaleString() +
        ' matching video IDs. ' + (conflicts.size ? 'Used the latest date for ' + conflicts.size + ' repeated IDs. ' : '') +
        'Apply to replace the imported dates.';
      coverage();
    } catch (error) {
      $('dateError').textContent = error.message;
    } finally {
      reading = false;
      $('cancelDates').disabled = $('applyDates').disabled = $('import').disabled = $('forget').disabled = false;
    }
  };
  $('forget').onclick = () => {
    draftDates = new Map();
    $('importResult').textContent = 'Apply to clear the imported dates from this browser.';
    fillRange(rangeFor('any'));
    coverage();
  };
  $('cancelDates').onclick = () => $('dateDialog').close();
  $('dateDialog').oncancel = event => { if (reading) event.preventDefault(); };
  $('dateForm').onsubmit = async event => {
    event.preventDefault();
    if (reading) return;
    const preset = $('preset').value;
    const from = $('dateFrom').value;
    const to = $('dateTo').value;
    const error = $('dateError');
    if (from && to && from > to) {
      error.textContent = 'Choose an end date on or after the start date.';
      return;
    }
    if (preset === 'custom' && !from && !to) {
      error.textContent = 'Enter a start or end date, or select Any date.';
      return;
    }
    if (!['any','unknown'].includes(preset) && !library.some(hasDate)) {
      error.textContent = 'No matching saved dates yet. Choose Any date, or import an older Watch Later CSV.';
      return;
    }
    const enabled = $('track').checked;
    if (draftDates || clearTracked || enabled !== tracking.enabled) {
      reading = true;
      $('dateForm').inert = true;
      try {
        await saveDates(draftDates, enabled, clearTracked);
      } catch {
        error.textContent = 'Could not save the dates or settings. Refresh to check your changes.';
        return;
      } finally {
        reading = false;
        $('dateForm').inert = false;
      }
    }
    date = {preset, from, to};
    $('dateDialog').close();
    updateLabels();
    refresh();
  };
  return {
    get active() { return !!channels.size || date.preset !== 'any'; },
    get showUnknownDates() { return hasDates || date.preset === 'unknown'; },
    get values() { return {channels, date}; },
    setLibrary(items, imported, recorded) {
      library = items;
      dates = imported;
      tracking = recorded;
      const previous = groups;
      groups = groupChannels(items);
      const keys = new Set(groups.map(group => group.key));
      // A shorter rescan must never broaden a filtered bulk selection.
      for (const group of previous) {
        if (channels.has(group.key) && !keys.has(group.key)) groups.push({...group, count:0});
      }
      hasDates = items.some(item => item.added);
      for (const option of $('sort').querySelectorAll('option[value=newest], option[value=oldest]')) {
        option.disabled = !hasDates;
      }
      if ($('sort').selectedOptions[0].disabled && items.length) {
        $('sort').value = 'original';
        $('sortLabel').textContent = $('sort').selectedOptions[0].textContent;
      }
      updateLabels();
    },
    afterRemoval(affected) {
      if (!channels.size || !affected.size) return;
      // setLibrary retains missing groups across rescans. Drop a selection
      // only when a confirmed removal emptied that channel in the full list.
      for (const {key, count} of groups) {
        if (count === 0 && affected.has(key)) channels.delete(key);
      }
      groups = groups.filter(group => group.count || channels.has(group.key));
      updateLabels();
    },
    reset() {
      channels.clear();
      date = rangeFor('any');
      updateLabels();
    },
    quickChannel(key) {
      channels = channels.size === 1 && channels.has(key) ? new Set() : new Set([key]);
      updateLabels();
      refresh();
      window.scrollTo({top:0, behavior:'instant'});
    }
  };
}
