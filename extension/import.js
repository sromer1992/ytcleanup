import {validVideoId} from './library.js';

// Parse only the selected Takeout playlist CSV. Older files may start with
// a playlist description containing embedded commas, quotes and newlines.
function* records(text) {
  const field = /(?:[ \t]*"((?:[^"]|"")*)"[ \t]*|([^",\r\n]*))(,|\r\n?|\n|$)/y;
  let row = [];
  while (field.lastIndex < text.length) {
    const match = field.exec(text);
    if (!match) throw new Error('Invalid CSV quoting. Choose the original Watch Later CSV from Google Takeout.');
    row.push((match[2] ?? match[1].replaceAll('""', '"')).trim());
    if (match[3] !== ',') {
      if (row.length > 1 || row[0]) yield row;
      row = [];
    }
  }
  if (row.length) yield [...row, ''];
}

function localDay(value) {
  // Require an explicit timezone. Date.parse alone guesses locale and can
  // silently roll a non-existent date, such as 30 February, into March.
  const parts = /^(\d{4}-\d\d-\d\d)[ T]([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,9})? *(UTC|Z|[+-](?:(?:0\d|1[0-3]):?[0-5]\d|14:?00))$/i.exec(value);
  if (!parts) return null;
  const [, date, hh, mm, ss, zone] = parts;
  const day = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) return null;
  const offset = /^[+-]/.test(zone) ? zone.replace(/^([+-]\d\d)(\d\d)$/, '$1:$2') : 'Z';
  const instant = new Date(date + 'T' + hh + ':' + mm + ':' + ss + offset);
  if (instant.getFullYear() < 1000 || instant.getFullYear() > 9999) return null;
  const pad = n => String(n).padStart(2, '0');
  return [instant.getFullYear(), pad(instant.getMonth() + 1), pad(instant.getDate())].join('-');
}

const columns = row => (row || []).map(name => name.toLowerCase().replace(/\s+/g, ' '));
const wrongFile = 'Choose the Watch later-videos.csv file from the playlists folder in your Google Takeout export.';

// Returns video ID -> YYYY-MM-DD in the computer's local timezone.
// All playlist exports share the same columns. The caller must ask for
// Watch Later specifically and apply dates only to videos in the current list.
export function parseWatchLaterCSV(text, onConflict = () => {}) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('The selected CSV is empty.');
  const rows = records(text.replace(/^\uFEFF/, ''));
  let header = columns(rows.next().value);
  if (header.includes('playlist id') && !header.includes('video id')) {
    const meta = rows.next().value || [];
    const id = meta[header.indexOf('playlist id')];
    const title = meta[header.findIndex(name => name === 'title' || name === 'playlist title')];
    if (!/^WL[\w-]*$/.test(id || '') && !/^watch later$/i.test(title || '')) throw new Error(wrongFile);
    header = columns(rows.next().value);
  }
  const idIndex = header.indexOf('video id');
  const playlistIndex = header.indexOf('playlist id');
  const timeHeaders = ['time added', 'playlist video creation timestamp'];
  const timeIndex = header.findIndex(name => timeHeaders.includes(name));
  if (idIndex < 0 || timeIndex < 0) throw new Error(wrongFile);
  if (header.lastIndexOf('video id') !== idIndex || header.filter(name => timeHeaders.includes(name)).length !== 1) {
    throw new Error('The CSV contains ambiguous video ID or date columns. ' + wrongFile);
  }
  const dates = new Map();
  let n = 0;
  for (const row of rows) {
    n++;
    if (playlistIndex >= 0 && !/^WL[\w-]*$/.test(row[playlistIndex] || '')) throw new Error(wrongFile);
    const id = row[idIndex];
    if (row.length !== header.length || !validVideoId(id)) {
      throw new Error('Invalid video entry ' + n + '. ' + wrongFile);
    }
    const date = localDay(row[timeIndex]);
    if (!date) throw new Error('Missing or invalid date or timezone for video ' + n + '. ' + wrongFile);
    if (dates.has(id) && dates.get(id) !== date) {
      onConflict(id);
      if (date < dates.get(id)) continue;
    }
    dates.set(id, date);
  }
  if (!dates.size) throw new Error('The CSV contains no video entries.');
  return dates;
}
