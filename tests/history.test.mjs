import test from 'node:test';
import assert from 'node:assert/strict';
import {beginRemoval, settleRemovals, readHistory, clearHistory} from '../extension/history.js';
import {removeBatch} from '../extension/library.js';

const item = {id:'test_000000', title:'One', channel:'Studio', duration:'4:47'};

const recordRemoval = async (owner, video) => (await beginRemoval(owner, video)).confirm();

function useStorage(t, set, remove = async () => {}) {
  globalThis.chrome = {storage:{local:{set,remove}}};
  t.after(() => { delete globalThis.chrome; });
}

test('each removal gets a separate recovery link, with no extra playback or account data', async t => {
  const stored = {};
  useStorage(t, async values => Object.assign(stored,values),
    async keys => { for (const key of keys) delete stored[key]; });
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

const kinds = records => Object.keys(records).map(key => key.split('.')[1]);

test('the details are saved before the click and dropped when nothing was removed', async t => {
  const {records} = fixture(t);
  const draft = await beginRemoval('/@one',item);
  assert.deepEqual(kinds(records),['pending']);
  assert.equal((await readHistory('/@one')).entries[0].unconfirmed,true);
  await draft.discard();
  assert.deepEqual(records,{});
});

test('an unclear removal reaches history only after a complete scan of the same playlist', async t => {
  const {store,records} = fixture(t);
  delete store.getKeys;
  assert.equal((await beginRemoval('/@one',item)).keep(),true);
  assert.equal(await settleRemovals('/@two',new Set(),true),0);
  assert.equal(await settleRemovals('/@one',new Set(),false),0);
  assert.deepEqual(kinds(records),['pending']);
  assert.equal(await settleRemovals('/@one',new Set(['test_000009']),true),1);
  assert.deepEqual(kinds(records),['removal']);
  const {entries:[{removedAt, ...saved}]} = await readHistory('/@one');
  assert.deepEqual(saved,item);
  assert.equal(await settleRemovals('/@one',new Set(),true),0);
});

test('an unclear removal is forgotten when the video is still in the list', async t => {
  const {records} = fixture(t);
  (await beginRemoval('/@one',item)).keep();
  assert.equal(await settleRemovals('/@one',new Set([item.id]),false),0);
  assert.deepEqual(records,{});
});

test('a saved draft is enough when storage fills up before the removal is confirmed', async t => {
  const {store,records} = fixture(t);
  const draft = await beginRemoval('/@one',item);
  store.getBytesInUse = async () => 8 * 1024 * 1024;
  assert.equal(await draft.confirm(),true);
  assert.deepEqual(kinds(records),['pending']);
  assert.equal(await settleRemovals('/@one',new Set(),true),1);
  assert.deepEqual(kinds(records),['removal']);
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
