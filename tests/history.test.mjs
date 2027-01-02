import test from 'node:test';
import assert from 'node:assert/strict';
import {recordRemoval, readHistory, clearHistory} from '../extension/history.js';
import {removeBatch} from '../extension/library.js';

const item = {id:'test_000000', title:'One', channel:'Studio', duration:'4:47'};

function useStorage(t, set) {
  globalThis.chrome = {storage:{local:{set}}};
  t.after(() => { delete globalThis.chrome; });
}

test('each removal gets a separate recovery link, with no extra playback or account data', async t => {
  const stored = {};
  useStorage(t, async values => Object.assign(stored,values));
  const start = Date.now();
  for (const owner of ['/@one','/@one','/@two']) {
    assert.equal(await recordRemoval(owner, {...item, progress:53, added:'2026-01-20'}), true);
  }
  assert.equal(Object.keys(stored).length,3);
  assert.deepEqual(Object.values(stored).map(entry => entry.owner),['/@one','/@one','/@two']);
  for (const {owner, removedAt, ...saved} of Object.values(stored)) {
    assert.deepEqual(saved,item);
    assert.ok(removedAt >= start && removedAt <= Date.now());
  }
});

test('a write failure reports temporary history, and the next write can succeed', async t => {
  let full = true;
  useStorage(t, async () => { if (full) throw new Error('quota'); });
  assert.equal(await recordRemoval('/@full',item),false);
  full = false;
  assert.equal(await recordRemoval('/@full',item),true);
});

function fixture(t, records = {}) {
  const reads = [];
  const store = {
    async getKeys() { return Object.keys(records); },
    async get(keys) {
      reads.push(keys);
      if (keys === null) return {...records};
      return Object.fromEntries(keys.map(key => [key, records[key]]));
    },
    async set(values) { Object.assign(records, values); },
    async remove(keys) { for (const key of keys) delete records[key]; }
  };
  globalThis.chrome = {storage:{local:store}};
  t.after(() => { delete globalThis.chrome; });
  return {store,reads,records};
}

test('history reads only its scoped and legacy keys and clears one owner', async t => {
  const f = fixture(t, {
    'latergrid.save.test_000000':{date:'2026-02-01'},
    'ytcleanup.removal.legacy':{...item,owner:'/@one',removedAt:1000},
    'ytcleanup.removal.otherLegacy':{...item,owner:'/@two',removedAt:2000}
  });
  await recordRemoval('/@one',item);
  await recordRemoval('/@two',item);
  assert.equal((await readHistory('/@one')).entries.length,2);
  assert.equal(f.reads[0].length,3);
  assert.ok(f.reads[0].every(key => key.startsWith('ytcleanup.removal.')));
  await clearHistory('/@one');
  assert.equal((await readHistory('/@one')).entries.length,0);
  assert.equal((await readHistory('/@two')).entries.length,2);
  assert.equal(f.records['latergrid.save.test_000000'].date,'2026-02-01');
});

test('older storage needs a single enumeration and notices new removals', async t => {
  const {store,reads} = fixture(t);
  delete store.getKeys;
  assert.equal((await readHistory('/@one')).entries.length,0);
  await recordRemoval('/@one',item);
  assert.equal((await readHistory('/@one')).entries.length,1);
  assert.equal(reads.filter(keys => keys === null).length,1);
});

test('history preserves recoverable links with malformed dates and rejects invalid video IDs', async t => {
  const {records} = fixture(t, {
    'ytcleanup.removal.1':{...item,owner:'/@one',removedAt:Infinity,channel:42,duration:[]},
    'ytcleanup.removal.2':{...item,owner:'/@one',removedAt:12,id:'../not/an/id'},
    'ytcleanup.removal.3':null
  });
  assert.deepEqual(await readHistory('/@one'), {
    entries:[{...item,removedAt:null,channel:'',duration:''}],skipped:1
  });
  assert.equal(await recordRemoval('/@one',{...item,id:'not-an-id'}),false);
  assert.equal(Object.keys(records).length,3);
});

test('history byte guard refuses new permanent writes without evicting old entries', async t => {
  const {store,records} = fixture(t, {
    'ytcleanup.removal.1':{...item,owner:'/@one',removedAt:1000}
  });
  store.getBytesInUse = async () => 8 * 1024 * 1024 - 8;
  assert.equal(await recordRemoval('/@one',item),false);
  assert.deepEqual(Object.keys(records),['ytcleanup.removal.1']);
  assert.equal((await readHistory('/@one')).entries[0].removedAt,1000);
  store.getBytesInUse = async () => 150;
  assert.equal(await recordRemoval('/@one',item),true);
  assert.equal(Object.keys(records).length,2);
  await clearHistory('/@one');
});

test('a stop while saving a confirmed removal prevents another YouTube action', async () => {
  let stopped = false;
  const calls = [];
  const result = await removeBatch([item,{...item,id:'test_000001'}], {
    stopped: () => stopped,
    remove: async id => { calls.push(id); return {ok:true}; },
    report: async () => {
      await new Promise(resolve => setImmediate(resolve));
      stopped = true;
    },
  });
  assert.deepEqual(calls,[item.id]);
  assert.deepEqual([...result.removed],[item.id]);
});
