import test from 'node:test';
import assert from 'node:assert/strict';
import {createFilters} from '../extension/filters.js';
import {prepare, filterLibrary} from '../extension/library.js';

const [one, two, another, other] = prepare([
  {id:'video000001', title:'First', channel:'Blue', channelId:'/@one'},
  {id:'video000002', title:'Second', channel:'Blue', channelId:'/@two'},
  {id:'video000003', title:'Third', channel:'Blue', channelId:'/@one', progress:100},
  {id:'video000004', title:'Fourth', channel:'Other'}
]);

function fixture(t, items, selected) {
  const controls = new Map();
  function control(id) {
    if (!controls.has(id)) {
      const span = {};
      controls.set(id, {
        querySelector: () => span, querySelectorAll: () => [], selectedOptions:[{}],
        classList: {toggle: (_, active) => { span.active = active; }},
      });
    }
    return controls.get(id);
  }
  globalThis.document = {getElementById:control};
  t.after(() => { delete globalThis.document; });
  const facets = createFilters(() => assert.fail('The manager refreshes after cleanup'));
  for (const item of selected) facets.values.channels.add(item.channelKey);
  const rebuild = remaining => facets.setLibrary(remaining, new Map(), {dates:new Map()});
  rebuild(items);
  return {facets, rebuild, caption:control('channels').querySelector('span')};
}

test('removing a channel’s last video returns to all channels', t => {
  const {facets, rebuild, caption} = fixture(t, [one, other], [other]);
  assert.equal(caption.textContent, 'Other');
  rebuild([one]);
  assert.equal(caption.textContent, 'Other');
  facets.afterRemoval(new Set([other.channelKey]));
  assert.equal(facets.active, false);
  assert.equal(caption.textContent, 'All channels');
  assert.equal(caption.active, false);
  assert.deepEqual(filterLibrary([one], '', 'all', 'original', facets.values).shown, [one]);
});

test('only emptied channel keys clear, including when names match and dates are filtered', t => {
  const {facets, rebuild, caption} = fixture(t, [one, two, another, other], [one, two]);
  assert.equal(caption.textContent, '2 channels');
  facets.values.date.preset = 'unknown';
  rebuild([another, other]);
  facets.afterRemoval(new Set([one.channelKey, two.channelKey]));
  assert.deepEqual([...facets.values.channels], ['/@one']);
  assert.equal(caption.textContent, 'Blue');
  assert.equal(caption.active, true);
  assert.equal(facets.values.date.preset, 'unknown');
  assert.deepEqual(filterLibrary([another, other], '', 'all', 'original', facets.values).shown, [another]);
});

test('a shorter rescan and unrelated confirmed removals keep missing channel filters', t => {
  const {facets, rebuild, caption} = fixture(t, [one, two, other], [one, other]);
  rebuild([two]);
  facets.afterRemoval(new Set());
  assert.equal(caption.textContent, '2 channels');
  facets.afterRemoval(new Set([other.channelKey]));
  assert.deepEqual([...facets.values.channels], ['/@one']);
  assert.equal(caption.textContent, 'Blue');
  assert.deepEqual(filterLibrary([two], '', 'all', 'original', facets.values).shown, []);
});

test('a channel with remaining videos outside the playback filter stays selected', t => {
  const {facets, rebuild, caption} = fixture(t, [one, another], [one]);
  rebuild([one]);
  facets.afterRemoval(new Set([another.channelKey]));
  assert.deepEqual(filterLibrary([one], '', 'watched', 'original', facets.values).shown, []);
  assert.equal(caption.textContent, 'Blue');
  assert.deepEqual([...facets.values.channels], ['/@one']);
});
