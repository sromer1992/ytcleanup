import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {addToWatchLater, checkRestoreTarget} from '../extension/restore.js';

const id = 'test_000001';
const second = 'test_000002';
const third = 'test_000003';
const wl = 'https://www.youtube.com/playlist?list=WL';

test('preflight skips present videos and requires the same signed-in playlist owner', () => {
  const state = {signedOut:false};
  const globals = {
    URL, location:{href:wl}, WLReader:{
      watchLater:()=>globals.location.href === wl,
      ownerKey:()=>'/@fixture', rows:()=>[{id}], videoId:row=>row.id, pageState:()=>state
    }
  };
  const check = runInNewContext('(' + checkRestoreTarget.toString() + ')', globals);
  assert.deepEqual(Array.from(check([id], '/@fixture')),[]);
  assert.deepEqual(Array.from(check([second], '/@fixture')),[second]);
  assert.deepEqual(Array.from(check([third,id,second,third,id], '/@fixture')),[third,second]);
  assert.equal(check([second], '/@other'),null);
  globals.WLReader.ownerKey = () => '';
  assert.equal(check([second], ''),null);
  globals.WLReader.ownerKey = () => '/@fixture';
  state.signedOut = true;
  assert.equal(check([second], '/@fixture'),null);
  state.signedOut = false;
  globals.location.href = wl + '&list=PL';
  assert.equal(check([second], '/@fixture'),null);
  globals.location.href = wl;
  delete globals.WLReader;
  assert.equal(check([second], '/@fixture'),null);
});

const expected = ids => ({
  commandMetadata:{webCommandMetadata:{sendPost:true, apiUrl:'/youtubei/v1/browse/edit_playlist'}},
  playlistEditEndpoint:{playlistId:'WL', actions:ids.map(addedVideoId=>({action:'ACTION_ADD_VIDEO', addedVideoId}))}
});

// Chrome serializes the function into the page without the module's scope.
function page({href=wl, resolver, response, missing=false}={}) {
  const events = [], calls = [];
  const app = {dispatchEvent(event) {
    events.push(event);
    event.detail.returnValue.push({ajaxPromise:Promise.resolve(response)});
    return true;
  }};
  class Handler {
    static instance = new Handler();
    commandResolverMap = {playlistEditEndpoint() {}};
    resolveCommandAsync(command, options) {
      calls.push({command, options});
      return {handled:true, completion:Promise.resolve().then(() => resolver(command, options.commandController))};
    }
  }
  const globals = {
    URL, CustomEvent, location:{href}, setTimeout, clearTimeout,
    document:{querySelector:selector => !missing && selector === 'ytd-app' ? app : null},
    default_base_module_set:resolver ? {unrelated:class {}, renamed:Handler} : {}
  };
  globals.window = globals;
  return {app, globals, events, calls, add:runInNewContext('(' + addToWatchLater.toString() + ')', globals)};
}

test('restore sends one fixed Watch Later addition through the native handler and requires verification', async () => {
  const p = page({resolver:(cmd, c) => c.onSuccess(cmd, {playlistEditResults:[{playlistEditVideoAddedResultData:{videoId:id}}]})});
  assert.equal(await p.add([id]), 'check');
  assert.equal(p.calls.length, 1);
  assert.deepEqual(structuredClone(p.calls[0].command), expected([id]));
  assert.equal(p.calls[0].options.form.element, p.app);
  assert.equal(p.events.length, 0);
});

test('bulk restore sends one playlist edit with distinct videos in selection order on both paths', async () => {
  for (const native of [true,false]) {
    const p = page(native ? {resolver:(cmd,c) => c.onSuccess(cmd,{})} : {response:{status:'STATUS_SUCCEEDED'}});
    assert.equal(await p.add([third,id,third,second,id]), 'check');
    assert.equal(p.calls.length, native ? 1 : 0);
    assert.equal(p.events.length, native ? 0 : 1);
    const command = native ? p.calls[0].command : p.events[0].detail.args[1];
    assert.deepEqual(structuredClone(command), expected([third,id,second]));
  }
});

test('explicit failures and ambiguous native outcomes never trigger a second add', async () => {
  for (const [resolver, status] of [
    [(cmd, c) => c.onServerError(cmd, {error:{code:403}}), 'rejected'],
    [(cmd, c) => c.onSuccess(cmd, {status:'STATUS_FAILED'}), 'rejected'],
    [(cmd, c) => c.onSuccess({status:'STATUS_FAILED'}), 'rejected'],
    [() => ({status:'STATUS_FAILED'}), 'rejected'],
    [() => {}, 'uncertain'],
    [() => { throw new Error('Lost reply'); }, 'uncertain']
  ]) {
    const p = page({resolver});
    assert.equal(await p.add([id]), status);
    assert.equal(p.calls.length, 1);
    assert.equal(p.events.length, 0);
  }
});

test('direct Promise responses handle failed, rejected and successful requests without retries', async () => {
  for (const [status,expected] of [['STATUS_FAILED','rejected'],['STATUS_SUCCEEDED','check'],[null,'uncertain']]) {
    const p = page({resolver:()=>{}});
    p.globals.default_base_module_set.renamed.prototype.resolveCommandAsync = async () => {
      if (!status) throw new Error('Lost reply');
      return {status};
    };
    assert.equal(await p.add([id]),expected);
    assert.equal(p.events.length,0);
  }
});

test('without a native resolver, restore requests the same edit through the app once', async () => {
  for (const response of [{status:'STATUS_SUCCEEDED'}, {status:'STATUS_FAILED'}, {error:{code:403}}]) {
    const p = page({response,href:'https://www.youtube.com/playlist/?hl=en&list=WL'});
    assert.equal(await p.add([id]), response.status === 'STATUS_SUCCEEDED' ? 'check' : 'rejected');
    assert.equal(p.events.length, 1);
    const [{type, detail}] = p.events;
    assert.equal(type, 'yt-action');
    assert.equal(detail.actionName, 'yt-service-request');
    const [target, command, form, controller] = detail.args;
    assert.equal(target, p.app);
    assert.deepEqual(structuredClone(command), expected([id]));
    assert.deepEqual(structuredClone(form), {});
    assert.equal(typeof controller.onServerError, 'function');
  }
});

test('throwing module getters and an unhandled legacy action fail before waiting for a reply', async () => {
  const p = page();
  let waits = 0;
  p.globals.setTimeout = fn => { waits++; fn(); };
  p.globals.default_base_module_set = {get broken() { throw Error('Read failure'); }};
  assert.equal(await p.add([id]), 'unavailable');
  assert.equal(p.events.length, 0);
  p.globals.default_base_module_set = {};
  p.app.dispatchEvent = event => { p.events.push(event); };
  assert.equal(await p.add([id]), 'unavailable');
  assert.equal(p.events.length, 1);
  assert.equal(waits, 0);
});

test('an unresolved native request has a deadline and is never sent twice', async () => {
  const p = page({resolver:()=>new Promise(()=>{})});
  p.globals.setTimeout = fn => { fn(); };
  assert.equal(await p.add([id]), 'uncertain');
  assert.equal(p.calls.length, 1);
  assert.equal(p.events.length, 0);
});

test('empty or invalid batches, wrong origins, other playlists and missing app cannot dispatch', async () => {
  for (const [videos, context] of [
    [[],{}], [id,{}], [null,{}], [[''],{}], [[id,42],{}], [Array(51).fill(id),{}],
    [[id,'test_000001&list=PL',second],{}], [[id],{missing:true}],
    [[id],{href:wl.replace('www.youtube.com','example.com')}],
    [[id],{href:wl.replace('/playlist','/watch')}], [[id],{href:wl.replace('WL','PL')}],
    [[id,second],{href:wl+'&list=PL'}]
  ]) {
    for (const resolver of [undefined, () => {}]) {
      const p = page({...context,resolver});
      assert.equal(await p.add(videos), 'unavailable');
      assert.equal(p.calls.length + p.events.length, 0);
    }
  }
});
