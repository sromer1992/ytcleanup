import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWatchLaterCSV} from '../extension/import.js';

const first = 'ABCD-123_45';
const second = 'ABCD-123_46';
const modern = 'Video ID,Playlist Video Creation Timestamp\n';
const legacy = 'Video Id,Time Added\n';
const added = '2025-06-09 12:25:32 UTC';
const day = value => {
  const instant = new Date(value);
  const pad = n => String(n).padStart(2, '0');
  return [instant.getFullYear(), pad(instant.getMonth() + 1), pad(instant.getDate())].join('-');
};

test('modern Takeout supports BOM, quotes, CRLF and offset dates in the local timezone', () => {
  const csv = '\uFEFF"Video ID","Playlist Video Creation Timestamp"\r\n' +
    '"' + first + '","2025-12-31T23:09:28.280+00:00"\r\n\r\n' +
    second + ',2024-02-29T02:30:00+11:00';
  assert.deepEqual([...parseWatchLaterCSV(csv)], [
    [first, day('2025-12-31T23:09:28Z')], [second, day('2024-02-28T15:30:00Z')]
  ]);
});

test('legacy Takeout reads only playlist additions, skipping metadata and quoted multiline descriptions', () => {
  const csv = 'Playlist ID,Title,Description,Time Created\n' +
    'WL,Watch later,"quoted, ""text""\nVideo ID,Time Added",2008-05-05 12:00:00 UTC\n\n' +
    'Time Added,Video Id\n' + added + ',' + first + '\n';
  assert.deepEqual([...parseWatchLaterCSV(csv)], [[first, day('2025-06-09T12:25:32Z')]]);
});

test('rejects unknown, ambiguous or invalid dates and explicit timezone errors', () => {
  for (const value of [
    '', '03/04/2025', '2025-06-09', '2025-06-09T12:25:32', '2025-02-29 00:00:00 UTC',
    '2024-13-05 05:30:00 UTC', '2024-01-01T24:00:00Z', '2024-01-01T13:30:00+14:10',
    '2024-01-01T13:30:00+01:60', '2025-06-09 12:25:32 EST'
  ]) assert.throws(() => parseWatchLaterCSV(legacy + first + ',' + value), /date or timezone/, value);
});

test('rejects unrelated exports, unsupported headers, malformed quotes and invalid IDs', () => {
  for (const value of [
    '', modern, 'Video ID,Published At\n' + first + ',' + added, 'Channel ID,Time Added\n' + first + ',' + added,
    'Video ID,Time Added,Time Added\n' + first + ',' + added + ',' + added,
    'Video ID,Time Added,Playlist Video Creation Timestamp\n' + first + ',' + added + ',' + added,
    'Playlist ID,Title\nLL,Liked videos\n\n' + legacy + first + ',' + added,
    'Video ID,Time Added,Playlist ID\n' + first + ',' + added + ',LL',
    legacy + '"unterminated,' + added, modern + 'bad-ID,' + added,
    legacy + first + ',' + added + ',extra', modern + '"abc"defghij,' + added
  ]) assert.throws(() => parseWatchLaterCSV(value), /CSV|Takeout/, value);
});

test('keeps the most recent date and reports conflicting IDs', () => {
  const start = legacy + first + ',' + added + '\n' + first + ',';
  assert.equal(parseWatchLaterCSV(start + '2025-06-09T12:25:32Z').size, 1);
  const conflicts = [];
  const dates = parseWatchLaterCSV(start + '2025-02-05T12:25:32Z', id => conflicts.push(id));
  assert.deepEqual(conflicts, [first]);
  assert.equal(dates.get(first), parseWatchLaterCSV(legacy + first + ',' + added).get(first));
});
