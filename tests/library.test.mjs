import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare, validVideoId, filterLibrary, seconds, totalTime, setSelection, removeBatch} from '../extension/library.js';

const sample = [
  {id:'A1234567890', title:'Make a table', channel:'Jules', progress:null, duration:'1:02:52'},
  {id:'B1234567890', title:'Make a lamp', channel:'Jules', progress:99, duration:'3:15'},
  {id:'C1234567890', title:'Pasta from scratch', channel:'Friday', progress:100, duration:'9:00'},
  {id:'D1234567890', title:'Lunch', channel:'Friday', progress:0, duration:''},
  {id:'', title:'Private video', channel:'', progress:null, unavailable:true, duration:''}
];
const library = prepare(sample);

test('status and text filters combine without confusing a missing marker and completion', () => {
  assert.deepEqual(library.map(item=>item.status), ['fresh','started','watched','fresh','unavailable']);
  const {shown, counts} = filterLibrary(library,'  juLes   MAKE  ','started','original');
  assert.deepEqual(shown.map(item=>item.id), ['B1234567890']);
  assert.deepEqual(counts, {all:2,started:1,watched:0,fresh:1,unwatched:0,unavailable:0});
});

test('duration totals and ordering exclude unknown lengths from shortest', () => {
  assert.equal(seconds('01:22:41'),4961);
  assert.equal(seconds('LIVE'),0);
  assert.equal(totalTime(library),'1h 15m');
  const order = mode => filterLibrary(library,'','all',mode).shown.map(item => item.index);
  assert.deepEqual(order('short'),[1,2,0,3,4]);
  assert.deepEqual(order('reverse'),[4,3,2,1,0]);
  assert.deepEqual(order('progress'),[2,1,0,3,4]);
  assert.deepEqual(order('original'),[0,1,2,3,4]);
});

test('video IDs must be strings even when other types look valid after conversion', () => {
  assert.equal(validVideoId('ABC-123_456'), true);
  const invalid = [12345678901, [sample[0].id], 'bad!1234567', null];
  for (const id of invalid) assert.equal(validVideoId(id), false);
  assert.ok(prepare(invalid.map(id => ({id}))).every(item => !item.selectable));
});

test('bulk selection excludes unavailable, duplicate and invalid IDs, and preserves other selections', () => {
  const items = prepare([...sample,sample[0],{...sample[1],id:'bogus'}]);
  const selected = new Set();
  setSelection(selected,items,true);
  assert.deepEqual([...selected],sample.slice(1,4).map(item=>item.id));
  setSelection(selected,items.slice(0,2),false);
  assert.deepEqual([...selected],sample.slice(2,4).map(item=>item.id));
});

test('removals run serially and stop on the first ambiguous outcome without retrying', async () => {
  const called = [], events = [];
  const result = await removeBatch(library.slice(0,4), {
    stopped:()=>false, report:(item,result,done)=>events.push(done),
    remove:async (id,position,total)=>{
      called.push({id,position,total});
      if (called.length === 2) return {ok:false,reason:'missing',fatal:false};
      if (called.length === 3) throw new Error('lost tab');
      return {ok:true};
    }
  });
  assert.deepEqual(called,sample.slice(0,3).map(({id},i)=>({id,position:i+1,total:4})));
  assert.deepEqual(events,[1,2,3]);
  assert.deepEqual([...result.removed],[sample[0].id]);
  assert.deepEqual(result.failures.map(f=>f.reason),['missing','lost tab']);
  assert.equal(result.fatal,true);
});

test('stop preserves the in-flight result and never starts the next item', async () => {
  let stop = false;
  const result = await removeBatch(library.slice(0,4), {
    stopped:()=>stop, report:()=>{},
    remove:async()=>{stop=true; return {ok:true};}
  });
  assert.deepEqual([...result.removed],[sample[0].id]);
  assert.deepEqual(result.failures,[]);
});

test('a stop between rows leaves the next video unattempted and selected', async () => {
  const called = [], progress = [];
  const result = await removeBatch(library.slice(0,4), {
    stopped:()=>false, report:(item,reply,done)=>progress.push(done),
    remove:async id => {
      called.push(id);
      return called.length === 1 ? {ok:true} : {ok:false,stopped:true};
    }
  });
  assert.equal(called.length,2);
  assert.deepEqual(progress,[1]);
  assert.deepEqual([...result.removed],[sample[0].id]);
  assert.deepEqual(result.failures,[]);
});
