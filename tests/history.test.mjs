import test from 'node:test';
import assert from 'node:assert/strict';
import {beginRemoval, settleRemovals} from '../extension/history.js';
import {removeBatch} from '../extension/library.js';

const item = {id:'test_000000', title:'One', channel:'Studio', duration:'4:47'};

function useStorage(t, blocked = () => false) {
  const stored = {};
  globalThis.chrome = {storage:{local:{
    get: async () => ({...stored}),
    set: async values => {
      if (blocked()) throw new Error('quota');
      Object.assign(stored,values);
    },
    remove: async keys => { for (const key of [keys].flat()) delete stored[key]; }
  }}};
  t.after(() => { delete globalThis.chrome; });
  return stored;
}
const keys = stored => Object.keys(stored).map(key => key.split('.')[1]);

test('each removal gets a separate recovery link, with no extra playback or account data', async t => {
  const stored = useStorage(t);
  const start = Date.now();
  for (const owner of ['/@one','/@one','/@two']) {
    const draft = await beginRemoval(owner, {...item, progress:53, added:'2026-01-20'});
    assert.equal(await draft.confirm(), true);
  }
  assert.deepEqual(keys(stored),['removal','removal','removal']);
  assert.deepEqual(Object.values(stored).map(entry => entry.owner),['/@one','/@one','/@two']);
  for (const {owner, removedAt, ...saved} of Object.values(stored)) {
    assert.deepEqual(saved,item);
    assert.ok(removedAt >= start && removedAt <= Date.now());
  }
});

test('a write failure reports temporary history, and the next write can succeed', async t => {
  let full = true;
  const stored = useStorage(t, () => full);
  assert.equal(await (await beginRemoval('/@full',item)).confirm(),false);
  full = false;
  assert.equal(await (await beginRemoval('/@full',item)).confirm(),true);
  // Storage can also fill up between the two writes. The saved draft is enough.
  const draft = await beginRemoval('/@full',{...item,id:'test_000001'});
  full = true;
  assert.equal(await draft.confirm(),true);
  full = false;
  assert.equal(await settleRemovals('/@full',new Set(),true),1);
  assert.deepEqual(keys(stored),['removal','removal']);
});

test('the details are saved before the click and dropped when nothing was removed', async t => {
  const stored = useStorage(t);
  const draft = await beginRemoval('/@one',item);
  assert.deepEqual(keys(stored),['pending']);
  await draft.discard();
  assert.deepEqual(stored,{});
});

test('an unclear removal reaches history only after a complete scan of the same playlist', async t => {
  const stored = useStorage(t);
  const draft = await beginRemoval('/@one',item);
  assert.equal(draft.keep(),true);
  assert.equal(await settleRemovals('/@two',new Set(),true),0);
  assert.equal(await settleRemovals('/@one',new Set(),false),0);
  assert.deepEqual(keys(stored),['pending']);
  assert.equal(await settleRemovals('/@one',new Set(['test_000009']),true),1);
  const [{owner, removedAt, ...saved}] = Object.values(stored);
  assert.deepEqual(keys(stored),['removal']);
  assert.deepEqual(saved,item);
  assert.equal(await settleRemovals('/@one',new Set(),true),0);
});

test('an unclear removal is forgotten when the video is still in the list', async t => {
  const stored = useStorage(t);
  (await beginRemoval('/@one',item)).keep();
  assert.equal(await settleRemovals('/@one',new Set([item.id]),false),0);
  assert.deepEqual(stored,{});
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
