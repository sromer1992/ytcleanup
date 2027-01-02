import test from 'node:test';
import assert from 'node:assert/strict';
import {batchSummary, reconcileSelection, pageRange, selectAllShortcut, searchHandler} from '../extension/view.js';
import {changeMarks, applyDates, updatePreferences, loadPreferences, displayDate, keyFor} from '../extension/preferences.js';
import {prepare, filterLibrary} from '../extension/library.js';

const owner = '/@test';
function db() {
  const data = new Map();
  return {getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
}

test('batch reports discard old warnings and always expose temporary history', () => {
  const initial={removed:1,remaining:0,warnings:['Save failed','Save failed'],historyError:true};
  assert.equal(batchSummary(initial).text.match(/Save failed/g).length,1);
  assert.match(batchSummary(initial).text,/history is temporary/);
  assert.deepEqual(batchSummary({...initial,historyError:false,warnings:[]}),{
    text:'1 video removed from Watch Later.',warning:false
  });
  assert.match(batchSummary({removed:1, remaining:2, stopped:true, warnings:[]}).text,/Stopped.*2 still selected/);
});

test('refresh preserves missing IDs only while a scan is incomplete and never selects replacements', () => {
  const selected = new Set(['a','b','c','d','e']);
  const loaded = [{id:'new',selectable:true},{id:'b',selectable:true},
    {id:'c',selectable:false},{id:'d',selectable:false},{id:'d',selectable:false}];
  assert.equal(reconcileSelection(selected, loaded, false), 2);
  assert.deepEqual([...selected], ['a','b','e']);
  assert.equal(reconcileSelection(selected, [...loaded,{id:'a',selectable:true}], true), 0);
  assert.deepEqual([...selected], ['a','b']);
  assert.equal(reconcileSelection(selected, [], true), 0);
  assert.equal(selected.size, 0);
});

test('pages bound work and never skip or repeat a video', () => {
  for (const size of [100,240]) {
    const pages = [];
    for (let i=0;i<=pageRange(5000,size).last;i++) {
      const {start,end} = pageRange(5000,size,i);
      assert.ok(end-start<=size);
      for (let j=start;j<end;j++) pages.push(j);
    }
    assert.deepEqual(pages,Array.from({length:5000},(_,i)=>i));
    assert.equal(pageRange(1,size,10).start,0);
    assert.equal(pageRange(0,size).end,0);
  }
});

test('select-all leaves browser keyboard shortcuts alone', () => {
  const base = {key:'A',ctrlKey:true};
  assert.equal(selectAllShortcut(base),true);
  assert.equal(selectAllShortcut({...base, shiftKey:true}),false);
  assert.equal(selectAllShortcut({...base, altKey:true}),false);
  assert.equal(selectAllShortcut({key:'a',metaKey:true}),true);
});

test('search coalesces large lists and can flush or cancel before an action', () => {
  let n = 0;
  const search = searchHandler(()=>5000,()=>n++);
  search.schedule(); search.schedule();
  assert.equal(n,0);
  search.flush();
  assert.equal(n,1);
  search.schedule(); search.cancel(); search.flush();
  assert.equal(n,1);
});

test('dates are not imported on tracking failure, and concurrent unrelated edits survive', async () => {
  const storage = db();
  const dates = new Map([['test_000001','2025-07-01']]);
  await assert.rejects(applyDates(owner,dates,async()=>{throw Error('unavailable');},storage));
  assert.equal(storage.getItem(keyFor(owner)),undefined);
  await applyDates(owner,dates,async()=>{
    updatePreferences(owner,p=>changeMarks(p,['test_000002'],false),storage);
  },storage);
  const prefs = loadPreferences(owner,storage);
  assert.deepEqual(prefs.dates,dates);
  assert.ok(prefs.marked.has('test_000002'));
});

test('malformed local data never crashes the date label or gets overwritten', () => {
  const storage = db();
  for (const input of ['{','null','{"marked":[],"dates":[["test_000002","2025-02-29"]]}']) {
    storage.setItem(keyFor(owner),input);
    assert.throws(()=>updatePreferences(owner,p=>changeMarks(p,['test_000001'],false),storage));
    assert.equal(storage.getItem(keyFor(owner)),input);
  }
  for (const input of ['2025-02-29','invalid',null,Infinity]) assert.equal(displayDate(input),'Unknown date');
});

test('unknown lengths and channels sort last, fallback titles remain searchable', () => {
  const items=prepare([{},{channel:'Channel',duration:'1:30',title:'B'},{}]);
  for(const order of ['short','channel']) {
    assert.deepEqual(filterLibrary(items,'','all',order).shown.map(i=>i.index),[1,0,2]);
  }
  assert.equal(filterLibrary(items,'unavailable','all','original').shown.length,2);
});
