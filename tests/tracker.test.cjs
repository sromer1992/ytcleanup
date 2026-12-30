'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../extension/tracker.js'), 'utf8');
const origin = 'https://www.youtube.com';
const endpoint = origin + '/youtubei/v1/browse/edit_playlist';
const first = 'Test_01-123';
const second = 'Test_02-456';
const third = 'Test_03-789';
const ids = [first, second, third];
const setting = 'latergrid.trackSaves';
const key = id => 'latergrid.save.' + id;
const add = id => ({action:'ACTION_ADD_VIDEO', addedVideoId:id});
const remove = id => ({action:'ACTION_REMOVE_VIDEO_BY_VIDEO_ID', removedVideoId:id});
const at = new Date(2026, 0, 1, 0, 1).getTime();
const before = at - 120_000;
const today = '2026-01-01';
const yesterday = '2025-12-31';

function request(actions, playlistId = 'WL') {
  // Split a multibyte character in the ignored context to exercise streaming decoding.
  const bytes = new TextEncoder().encode(JSON.stringify({context:{note:'🌏'},playlistId,actions}));
  const cut = bytes.indexOf(0xf0) + 1;
  return {
    url:endpoint + '?prettyPrint=false', method:'POST', initiator:origin,
    frameId:0, tabId:3, type:'xmlhttprequest',
    requestBody:{raw:[{bytes:bytes.slice(0,cut).buffer}, {bytes:bytes.slice(cut).buffer}]}
  };
}

function fixture(initial = {}) {
  const data = structuredClone(initial);
  const listeners = {};
  const event = name => ({
    addListener(fn, filter, extras) {
      listeners[name] = {fn, filter:structuredClone(filter), extras:structuredClone(extras)};
    }
  });
  const local = {
    async setAccessLevel(options) { local.access = options.accessLevel; },
    async get(name) { return structuredClone(name === null ? data : {[name]:data[name]}); },
    async set(values) { Object.assign(data, structuredClone(values)); },
    async remove(keys) { for (const name of keys) delete data[name]; }
  };
  const runtime = {id:'ext', getURL:name=>'chrome-extension://ext/' + name, onMessage:event('message')};
  const webRequest = {
    onBeforeRequest:event('before'), onCompleted:event('complete'),
    onBeforeRedirect:event('redirect'), onErrorOccurred:event('error')
  };
  const tracker = vm.runInNewContext(source + '\nWLTracker', {
    chrome:{runtime, webRequest, storage:{local}}, TextDecoder, URL
  });
  tracker.install();
  const message = fields => new Promise(resolve => {
    const sender = {id:runtime.id, url:runtime.getURL('manager.html')};
    assert.equal(listeners.message.fn({type:'latergrid:tracking', command:'read', ids, ...fields},
      sender, value => resolve(structuredClone(value))), true);
  });
  let seq = 0;
  function start(actions, timeStamp = at) {
    const requestId = String(++seq);
    const {requestBody, ...details} = request(actions);
    listeners.before.fn({...details, requestBody, requestId, timeStamp});
    return (statusCode = 200, name = 'complete') =>
      listeners[name].fn({...details, requestId, statusCode, timeStamp:at});
  }
  return {
    changes:details=>structuredClone(tracker.changes(details)), data, local, listeners, start, message,
    configure:(enabled, clear = false)=>message({command:'configure', enabled, clear})
  };
}

test('tracker observes only the desktop edit URL and requests no headers or blocking access', async () => {
  const f = fixture();
  await f.message();
  assert.equal(f.local.access, 'TRUSTED_CONTEXTS');
  for (const event of ['before','complete','redirect','error']) {
    assert.deepEqual(f.listeners[event].filter, {urls:[endpoint, endpoint + '?*'], types:['xmlhttprequest']});
    assert.deepEqual(f.listeners[event].extras, event === 'before' ? ['requestBody'] : undefined);
  }
  const msg = {type:'latergrid:tracking', command:'configure', enabled:false, clear:true};
  const manager = 'chrome-extension://ext/manager.html';
  for (const sender of [{id:'ext',url:origin}, {id:'other',url:manager}, {id:'ext',url:manager+'#other'}]) {
    assert.equal(f.listeners.message.fn(msg, sender, assert.fail), undefined);
  }
  assert.deepEqual(f.data, {});
});

test('tracker parses batched Watch Later edits and keeps the final operation per valid video', () => {
  const {changes} = fixture();
  const details = request([
    add(first), add(second), remove(first), null, add(first), remove(second),
    {action:'ACTION_REMOVE_VIDEO', setVideoId:'opaque', removedVideoId:third},
    add('short'), add([first]), {action:'ACTION_REMOVE_VIDEO',setVideoId:first},
    {action:'ACTION_REMOVE_WATCHED_VIDEOS',removedVideoId:first},
    {action:'ACTION_MOVE_VIDEO_AFTER',addedVideoId:second}
  ]);
  const expected = [[first,true],[second,false],[third,false]];
  assert.deepEqual(changes(details), expected);
  assert.deepEqual(changes({...details, url:endpoint}), expected);
});

test('tracker ignores other playlists, embedded frames, unsupported paths and unreadable request bodies', () => {
  const {changes} = fixture();
  const valid = request([add(first)]);
  const unrelated = [
    {url:endpoint + '_other'}, {url:origin + '/youtubei/v1/playlist/create'},
    {url:origin + '/youtubei/v1/playlist/get_add_to_playlist'}, {url:endpoint.replace('https:', 'http:')},
    {method:'GET'}, {type:'main_frame'}, {initiator:'https://example.com'}, {initiator:undefined},
    {frameId:2}, {tabId:-1}, request([add(first)], 'LL'), request([add(first)], 'WLX'), request(add(first))
  ];
  for (const overrides of unrelated) assert.deepEqual(changes({...valid,...overrides}), []);
  for (const requestBody of [
    undefined, {}, {formData:{playlistId:['WL']}}, {raw:[]}, {...valid.requestBody, error:'unsupported'},
    {raw:[{file:'example'}]}, {raw:[{bytes:new ArrayBuffer(1024*1024+1)}]},
    {raw:[{bytes:Uint8Array.from([0xff]).buffer}]}, {raw:[{bytes:new TextEncoder().encode('{').buffer}]}
  ]) assert.deepEqual(changes({...valid,requestBody}), []);
});

test('only successful completions save the local request date, with no raw request data retained', async () => {
  const f = fixture();
  for (const [code, event] of [[404], [500], [302], [0,'error'], [302,'redirect']]) {
    const finish = f.start([add(first)]);
    finish(code, event);
    finish(); // an old redirect or duplicate completion must not resurrect a request
  }
  const finish = f.start([add(second)], before);
  assert.deepEqual((await f.message()).dates, []);
  finish(204);
  assert.deepEqual((await f.message()).dates, [[second,yesterday]]);
  assert.deepEqual(f.data, {[key(second)]:{date:yesterday}});
  f.start([remove(second)])(403);
  assert.deepEqual((await f.message()).dates, [[second,yesterday]]);
  f.start([remove(second)])();
  assert.deepEqual((await f.message()).dates, []);
});

test('only matching IDs bind to an owner and an unknown owner cannot see a bound date', async () => {
  const f = fixture();
  f.start([add(first),add(second)])();
  const unbound = await f.message({ids:[first], owner:''});
  assert.equal(unbound.total, 2);
  assert.deepEqual(unbound.dates, [[first,today]]);
  assert.deepEqual(f.data[key(first)], {date:today});
  assert.deepEqual((await f.message({ids:[first],owner:'/@alice'})).dates, [[first,today]]);
  assert.deepEqual(f.data[key(first)], {date:today, owner:'/@alice'});
  assert.deepEqual(f.data[key(second)], {date:today});
  assert.deepEqual((await f.message({owner:'/@bob'})).dates, [[second,today]]);
  assert.deepEqual((await f.message({owner:'/@alice'})).dates, [[first,today]]);
  assert.deepEqual((await f.message({owner:''})).dates, []);
});

test('out-of-order completions respect the newest successful operation independently for each ID', async () => {
  const f = fixture();
  const old = f.start([add(first), remove(second), add(third)], before);
  f.start([remove(first), add(second)])();
  f.start([remove(third)])(500);
  old();
  assert.deepEqual(new Map((await f.message()).dates), new Map([[second,today],[third,yesterday]]));
});

test('tied request timestamps still preserve click order when completions arrive backwards', async () => {
  const f = fixture();
  const older = f.start([add(first), remove(second)], at);
  const newer = f.start([remove(first), add(second)], at);
  newer();
  older();
  assert.deepEqual((await f.message()).dates, [[second,today]]);
});

test('an edit completing while clear is queued cannot repopulate storage, but later saves still work', async () => {
  const f = fixture({[key(first)]:{date:yesterday}});
  await f.message();
  const old = f.start([add(second)]);
  const clearing = f.configure(true,true);
  old(); // before the storage write for clear finishes
  const later = f.start([add(third)]);
  assert.equal((await clearing).total, 0);
  assert.deepEqual((await f.message()).dates, []);
  later();
  assert.deepEqual((await f.message()).dates, [[third,today]]);
});

test('forget suppresses delayed additions only for forgotten IDs and permits re-adding them', async () => {
  const f = fixture();
  const old = f.start([add(first),add(second)], before);
  await f.message({command:'forget', ids:[first]});
  old();
  assert.deepEqual((await f.message()).dates, [[second,yesterday]]);
  f.start([add(first)])();
  assert.deepEqual(new Map((await f.message()).dates), new Map([[second,yesterday],[first,today]]));
});

test('paused tracking survives startup and drops pending edits while keeping previous dates', async () => {
  const f = fixture({[setting]:false,[key(first)]:{date:yesterday}});
  f.start([add(third), remove(first)])(); // request before startup reads the persisted setting
  assert.equal((await f.message()).enabled, false);
  assert.deepEqual((await f.configure(true)).dates, [[first,yesterday]]);
  const pending = f.start([remove(first)]);
  await f.configure(false);
  const paused = f.start([add(second)]);
  await f.configure(true);
  pending();
  paused();
  assert.deepEqual((await f.message()).dates, [[first,yesterday]]);
  f.start([add(second)])();
  assert.equal((await f.message()).total, 2);
});

test('forget is targeted and clearing all dates preserves other storage and drops pending requests', async () => {
  const f = fixture({other:'unrelated'});
  f.start([add(first), add(second)])();
  assert.deepEqual(await f.message({command:'forget',ids:[first,'other','invalid']}), {ok:true});
  assert.deepEqual((await f.message()).dates, [[second,today]]);
  const pending = f.start([add(third)]);
  const result = await f.configure(true,true);
  assert.equal(result.total,0);
  pending();
  assert.equal((await f.message()).total,0);
  assert.deepEqual(f.data, {other:'unrelated',[setting]:true});
});

test('storage failures are reported and do not break the next queued operation', async () => {
  const f = fixture();
  const savedSet = f.local.set;
  f.local.set = async () => { throw new Error('Storage is full'); };
  f.start([add(first)])();
  assert.equal((await f.message()).writeError, true);
  assert.deepEqual(await f.configure(false), {error:true});
  f.local.set = savedSet;
  assert.equal((await f.configure(true)).writeError, false);
  f.start([add(second)])();
  assert.deepEqual((await f.message()).dates, [[second,today]]);
});
