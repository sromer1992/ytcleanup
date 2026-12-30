import test from 'node:test';
import assert from 'node:assert/strict';
import {filterLibrary, groupChannels, prepare} from '../extension/library.js';
import {loadPreferences, matchingDates, rangeFor, savePreferences, withoutVideos} from '../extension/preferences.js';

const rows = [
  {id:'video000001', title:'Diving', channel:'Blue', channelId:'/@one', progress:100},
  {id:'video000002', title:'Underwater', channel:'Blue', channelId:'/@two', progress:48},
  {id:'video000003', title:'Diving lesson', channel:'Blue', channelId:'/@one', progress:42},
  {id:'video000004', title:'Diving lesson', channel:'Other', progress:null}
];
const prefs = {
  marked:new Set([rows[0].id]),
  dates:new Map([[rows[0].id,'2025-01-01'],[rows[1].id,'2024-12-31'],[rows[2].id,'2025-01-12']])
};
const items = prepare(rows, prefs);

test('observed and imported dates use the most recent day, preferring the export on ties', () => {
  const dates = new Map(rows.map((item,i)=>[item.id,['2024-01-01','2025-01-02','2025-01-12','2025-01-06'][i]]));
  const combined = prepare(rows, prefs, dates);
  assert.deepEqual(combined.map(x=>[x.added,x.recorded]),[
    ['2025-01-01',false],['2025-01-02',true],['2025-01-12',false],['2025-01-06',true]
  ]);
  assert.deepEqual(filterLibrary(combined,'','all','newest').shown.map(x=>x.index),[2,3,1,0]);
  assert.deepEqual(prepare(rows,prefs).map(x=>x.added),['2025-01-01','2024-12-31','2025-01-12','']);
});

test('YouTube date order includes undated videos, reversing only a confirmed opposite order', () => {
  const indices = (order,nativeOrder,query='') =>
    filterLibrary(items,query,'all',order,{nativeOrder}).shown.map(x=>x.index);
  assert.deepEqual(indices('yt-newest','newest'),[0,1,2,3]);
  assert.deepEqual(indices('yt-newest','oldest'),[3,2,1,0]);
  assert.deepEqual(indices('yt-oldest','newest','diving'),[3,2,0]);
  assert.deepEqual(indices('yt-oldest','oldest'),[0,1,2,3]);
  assert.deepEqual(indices('yt-oldest',''),[0,1,2,3]);
  assert.equal(items[3].added,'');
});

test('local not-watched mark hides progress and can restore the source without rewriting it', () => {
  assert.equal(items[0].status,'unwatched');
  assert.equal(items[0].progress,0);
  assert.equal(items[0].original,100);
  assert.equal(filterLibrary(items,'','watched','original').shown.length,0);
  assert.equal(filterLibrary(items,'','unwatched','original').shown[0].id,rows[0].id);
  assert.equal(prepare(rows)[0].status,'watched');
});

test('same-name channels remain separate and combine with date, progress and text filters', () => {
  const groups = groupChannels(items);
  assert.deepEqual(groups.map(g => [g.key,g.count]),[['/@one',2],['/@two',1],['name:Other',1]]);
  const criteria = {channels:new Set(['/@one','/@two']),date:{preset:'custom',from:'2025-01-01',to:'2025-01-12'}};
  const match = filterLibrary(items,'diving','started','original',criteria);
  assert.equal(match.counts.all,2);
  assert.deepEqual(match.shown.map(s => s.index),[2]);
  assert.deepEqual(filterLibrary(items,'','all','original',{channels:new Set(['/@two'])}).shown.map(s=>s.index),[1]);
});

test('open-ended ranges exclude unknown dates, and both sort directions keep them last', () => {
  const ids = (date, sort = 'original') => filterLibrary(items,'','all',sort,{date}).shown.map(s=>s.index);
  assert.deepEqual(ids({preset:'custom',from:'2025-01-01'}),[0,2]);
  assert.deepEqual(ids({preset:'custom',to:'2024-12-31'}),[1]);
  assert.deepEqual(ids({preset:'known'}),[0,1,2]);
  assert.deepEqual(ids({preset:'unknown'}),[3]);
  assert.deepEqual(ids(null,'oldest'),[1,0,2,3]);
  assert.deepEqual(ids(null,'newest'),[2,0,1,3]);
});

test('date presets use inclusive local days at a year boundary and leap day', () => {
  assert.deepEqual(rangeFor('7',new Date(2026,0,2)),{preset:'7',from:'2025-12-27',to:'2026-01-02'});
  assert.deepEqual(rangeFor('lastYear',new Date(2026,0,2)),{preset:'lastYear',from:'2025-01-01',to:'2025-12-31'});
  assert.equal(rangeFor('30',new Date(2024,2,29)).from,'2024-02-29');
});

test('import intersects only the displayed playlist and local data is scoped and cleared on removal', () => {
  const db = new Map();
  const storage = {setItem:(k,v)=>db.set(k,v),getItem:k=>db.get(k),removeItem:k=>db.delete(k)};
  assert.throws(()=>matchingDates(new Map(),items),/No video IDs match/);
  const imported = new Map([...prefs.dates,['video000005','2025-08-15']]);
  assert.deepEqual(matchingDates(imported,items),prefs.dates);
  savePreferences('/@me',prefs,storage);
  assert.deepEqual(loadPreferences('/@me',storage),prefs);
  assert.equal(loadPreferences('/@someone',storage).dates.size,0);
  assert.ok(![...db.values()][0].includes('Diving'));
  const next = withoutVideos(prefs,[rows[0].id]);
  assert.equal(next.marked.size,0);
  assert.equal(next.dates.size,2);
  savePreferences('/@me',withoutVideos(next,rows.map(r=>r.id)),storage);
  assert.equal(db.size,0);
});
