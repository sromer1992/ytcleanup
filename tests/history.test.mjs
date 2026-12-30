import test from 'node:test';
import assert from 'node:assert/strict';
import {recordRemoval} from '../extension/history.js';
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
