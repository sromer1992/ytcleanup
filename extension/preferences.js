// Only manual marks and matching dates are saved. This is extension-origin
// storage, independent of the YouTube tab. Never persist whole playlist rows.
const keyFor = owner => 'latergrid.v1.' + (owner || 'profile');
export function loadPreferences(owner, storage = localStorage) {
  const stored = JSON.parse(storage.getItem(keyFor(owner)) || '{}');
  return {marked: new Set(stored.marked), dates: new Map(stored.dates)};
}

export function savePreferences(owner, prefs, storage = localStorage) {
  if (!prefs.marked.size && !prefs.dates.size) storage.removeItem(keyFor(owner));
  else storage.setItem(keyFor(owner), JSON.stringify({marked:[...prefs.marked], dates:[...prefs.dates]}));
}

export function withoutVideos(prefs, ids) {
  const marked = new Set(prefs.marked);
  const dates = new Map(prefs.dates);
  for (const id of ids) {
    marked.delete(id);
    dates.delete(id);
  }
  return {marked, dates};
}

function localDay(date) {
  const two = n => String(n).padStart(2, '0');
  return [date.getFullYear(), two(date.getMonth()+1), two(date.getDate())].join('-');
}

export function rangeFor(preset, now = new Date()) {
  const to = localDay(now);
  const year = now.getFullYear();
  if (preset === 'year') return {preset, from:year + '-01-01', to};
  if (preset === 'lastYear') return {preset, from:(year-1) + '-01-01', to:(year-1) + '-12-31'};
  if (['7', '30', '90', '365'].includes(preset)) {
    const first = new Date(now);
    first.setDate(first.getDate() - Number(preset) + 1);
    return {preset, from:localDay(first), to};
  }
  return {preset, from:'', to:''};
}

const dayFormat = new Intl.DateTimeFormat(undefined, {day:'numeric', month:'short', year:'numeric'});
export const displayDate = value => dayFormat.format(new Date(value + 'T12:00:00'));

export function matchingDates(imported, items) {
  const match = new Map();
  for (const {id} of items) if (id && imported.has(id)) match.set(id, imported.get(id));
  if (!match.size) throw new Error('No video IDs match this Watch Later list. Check the account and export you chose.');
  return match;
}
