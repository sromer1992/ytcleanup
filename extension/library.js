export const statuses = {
  started: 'In progress', watched: 'Watched', fresh: 'No progress', unwatched: 'Not watched', unavailable: 'Unavailable'
};

export function seconds(duration) {
  if (!/^\d{1,3}(:[0-5]\d){1,2}$/.test(duration)) return 0;
  return duration.split(':').reduce((s, part) => s * 60 + Number(part), 0);
}

export function totalTime(items) {
  const total = items.reduce((sum, item) => sum + item.seconds, 0);
  if (!total) return '';
  const mins = Math.floor(total / 60);
  return [mins >= 60 && Math.floor(mins / 60) + 'h', mins % 60 && mins % 60 + 'm']
    .filter(Boolean).join(' ') || '<1m';
}

export function prepare(items, {marked = new Set(), dates = new Map()} = {}, observed = new Map()) {
  const counts = new Map();
  for (const item of items) counts.set(item.id, (counts.get(item.id) || 0) + 1);
  return items.map((item, index) => {
    const valid = /^[\w-]{11}$/.test(item.id) && !item.unavailable;
    const original = Number.isFinite(item.progress) ? Math.min(100, Math.max(0, item.progress)) : 0;
    const manual = valid && marked.has(item.id);
    const progress = manual ? 0 : original;
    const status = !valid ? 'unavailable' : manual ? 'unwatched' : progress === 100 ? 'watched' : progress ? 'started' : 'fresh';
    const imported = dates.get(item.id) || '';
    const tracked = observed.get(item.id) || '';
    const recorded = !!tracked && tracked > imported;
    return {
      ...item, index, progress, original, status, seconds: seconds(item.duration),
      channelKey: item.channelId || 'name:' + (item.channel || ''),
      added: recorded ? tracked : imported, recorded,
      title: item.title || 'Unavailable video',
      selectable: valid && counts.get(item.id) === 1,
      searchText: (item.title + ' ' + item.channel).toLocaleLowerCase(),
    };
  });
}

export function filterLibrary(items, query, status, order, {channels, date, nativeOrder} = {}) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/);
  const matches = items.filter(item => {
    if (channels?.size && !channels.has(item.channelKey)) return false;
    if (date?.preset === 'unknown' && item.added) return false;
    if (date?.preset && !['any', 'unknown'].includes(date.preset)) {
      if (!item.added || (date.from && item.added < date.from) || (date.to && item.added > date.to)) return false;
    }
    return words.every(word => item.searchText.includes(word));
  });
  const counts = {all: matches.length, started: 0, watched: 0, fresh: 0, unwatched: 0, unavailable: 0};
  for (const item of matches) counts[item.status]++;
  const shown = status === 'all' ? matches : matches.filter(item => item.status === status);
  if (order === 'reverse' || (nativeOrder === 'oldest' && order === 'yt-newest') ||
      (nativeOrder === 'newest' && order === 'yt-oldest')) shown.reverse();
  if (order === 'long') shown.sort((a, b) => b.seconds - a.seconds);
  if (order === 'short') shown.sort((a, b) => (a.seconds || Infinity) - (b.seconds || Infinity));
  if (order === 'progress') shown.sort((a, b) => b.progress - a.progress);
  if (order === 'title') shown.sort((a, b) => a.title.localeCompare(b.title));
  if (order === 'channel') shown.sort((a, b) => a.channel.localeCompare(b.channel));
  if (order === 'newest' || order === 'oldest') {
    shown.sort((a, b) => {
      if (!a.added || !b.added) return Number(!a.added) - Number(!b.added);
      return (order === 'oldest' ? 1 : -1) * a.added.localeCompare(b.added);
    });
  }
  return {shown, counts};
}

export function groupChannels(items) {
  const groups = new Map();
  for (const item of items) {
    const key = item.channelKey;
    if (!groups.has(key)) groups.set(key, {key, name: item.channel || 'Unknown channel', count: 0});
    groups.get(key).count++;
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, {sensitivity:'base'}));
}

export function setSelection(selected, items, include) {
  for (const item of items) {
    if (!item.selectable) continue;
    if (include) selected.add(item.id);
    else selected.delete(item.id);
  }
}

export function videoURL(id) {
  return 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
}

// The caller provides a frozen snapshot of what the user reviewed.
// Each new click requires a reply for the preceding one. Never retry.
export async function removeBatch(items, {remove, stopped, report}) {
  const removed = new Set();
  const failures = [];
  let fatal = false;
  for (const item of items) {
    if (stopped()) break;
    let result;
    try {
      result = await remove(item.id);
    } catch (error) {
      result = {ok: false, reason: error.message, fatal: true, uncertain: true};
    }
    if (result.stopped) break;
    if (result.ok) removed.add(item.id);
    else {
      failures.push({item, reason: result.reason});
      fatal = result.fatal;
    }
    await report(item, result, removed.size + failures.length);
    if (fatal || stopped()) break;
  }
  return {removed, failures, fatal};
}
