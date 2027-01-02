import {validVideoId} from './library.js';

// Save manual marks, matching dates and subject corrections. This is extension-origin
// storage, independent of the YouTube tab. Never persist whole playlist rows.
export const keyFor = owner => 'latergrid.v1.' + (owner || 'profile');
export function loadPreferences(owner, storage = localStorage) {
  const raw = storage.getItem(keyFor(owner));
  if (raw === null || raw === undefined) return {marked:new Set(), dates:new Map()};
  const stored = JSON.parse(raw);
  if (!Array.isArray(stored?.marked) || !Array.isArray(stored.dates) ||
      !stored.marked.every(validVideoId) ||
      stored.dates.some(pair => !Array.isArray(pair) || pair.length !== 2 || !validVideoId(pair[0]) || !validDate(pair[1]))) {
    // Leave damaged preferences untouched. A later write must not silently reset them.
    throw new Error('Invalid saved marks or dates.');
  }
  const prefs = {marked:new Set(stored.marked), dates:new Map(stored.dates)};
  if (stored.subjects !== undefined) {
    if (!Array.isArray(stored.subjects) || stored.subjects.some(pair =>
      !Array.isArray(pair) || pair.length !== 2 || !validVideoId(pair[0]) || !validSubjects(pair[1]))) {
      throw new Error('Invalid saved subjects.');
    }
    prefs.subjects = new Map(stored.subjects);
  }
  return prefs;
}

export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

function validSubjects(names) {
  return Array.isArray(names) && names.length > 0 && names.every(name =>
    typeof name === 'string' && name.trim() && name.length <= 48 && !/[\x00-\x1f\x7f]/.test(name)) &&
    new Set(names).size === names.length && (names.length === 1 || !names.includes('Uncategorised'));
}

export function changeSubjects(prefs, id, names) {
  if (!validVideoId(id) || (names !== null && !validSubjects(names))) throw new Error('Invalid subject assignment.');
  const subjects = new Map(prefs.subjects);
  if (names === null) subjects.delete(id);
  else subjects.set(id, names);
  return {...prefs, subjects};
}

export function savePreferences(owner, prefs, storage = localStorage) {
  if (!prefs.marked.size && !prefs.dates.size && !prefs.subjects?.size) storage.removeItem(keyFor(owner));
  else storage.setItem(keyFor(owner), JSON.stringify({
    marked:[...prefs.marked], dates:[...prefs.dates],
    subjects:prefs.subjects?.size ? [...prefs.subjects] : undefined
  }));
}

export function withoutVideos(prefs, ids) {
  const marked = new Set(prefs.marked);
  const dates = new Map(prefs.dates);
  const subjects = new Map(prefs.subjects);
  for (const id of ids) {
    marked.delete(id);
    dates.delete(id);
    subjects.delete(id);
  }
  return {marked, dates, subjects};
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
export const displayDate = value => validDate(value) ? dayFormat.format(new Date(value + 'T12:00:00')) : 'Unknown date';

// Change only the selected IDs, preserving other windows' unrelated edits.
export function changeMarks(prefs, ids, restore) {
  const marked = new Set(prefs.marked);
  for (const id of ids) {
    if (restore) marked.delete(id);
    else marked.add(id);
  }
  return {...prefs, marked};
}

// Short synchronous read-modify-write. A damaged value aborts the entire write.
export function updatePreferences(owner, change, storage = localStorage) {
  const next = change(loadPreferences(owner, storage));
  savePreferences(owner, next, storage);
  return next;
}

// Do not commit an imported CSV until the background settings change succeeds.
export async function applyDates(owner, dates, configure, storage = localStorage) {
  loadPreferences(owner, storage);
  await configure();
  return updatePreferences(owner, current => dates ? {...current, dates} : current, storage);
}

export function matchingDates(imported, items) {
  const match = new Map();
  for (const {id} of items) if (id && imported.has(id)) match.set(id, imported.get(id));
  if (!match.size) throw new Error('No video IDs match this Watch Later list. Check the account and export you chose.');
  return match;
}
