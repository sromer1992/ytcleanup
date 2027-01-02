'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = file => fs.readFileSync(path.join(__dirname,'..','extension',file+'.js'),'utf8');
const read = source('reader');
const bridge = source('bridge');
const first = 'v1234567890';
const second = 'v1234567891';
const sender = {id:'extension',url:'chrome-extension://extension/manager.html'};

function event() {
  let handler;
  return {addListener: fn => { handler = fn; }, fire: (...args) => handler(...args)};
}

function fixture() {
  const runtime = {id:sender.id,getURL:file=>'chrome-extension://extension/'+file,onMessage:event(),onConnect:event()};
  const docListeners = new Map(), winListeners = new Map();
  const listenerTarget = map => ({
    addEventListener(type,fn) { map.set(type,fn); },
    removeEventListener(type) { map.delete(type); }
  });
  const f = {
    owner:'/@fixture', scans:0, sorts:[], removed:[], closed:0,
    items:[{id:first},{id:second},{id:'d1234567890', unavailable:true}],
    location:{href:'https://www.youtube.com/playlist/?hl=de&list=WL'},
    docListeners, winListeners,
    request(message,from) {
      let response;
      runtime.onMessage.fire(message,from,data=>{ response = data; });
      return response;
    },
    probe(from = sender) { return f.request('latergrid:probe',from)?.documentKey; },
    connect(from=sender,name='document-key') {
      const port = {
        name,sender:from,onDisconnect:event(),onMessage:event(),messages:[],
        postMessage(data) { port.messages.push(data); },
        disconnect() { port.closed = true; },
        send: msg => port.onMessage.fire(msg),
        last: () => port.messages.at(-1)
      };
      runtime.onConnect.fire(port);
      return port;
    }
  };
  const context = vm.createContext({
    chrome:{runtime},crypto:{randomUUID:()=> 'document-key'},URL,location:f.location,
    document:{...listenerTarget(docListeners),documentElement:{hasAttribute:()=>!!f.dark}},
    window:listenerTarget(winListeners),
    MutationObserver:class {
      constructor(fn) { f.reportTheme = fn; }
      observe() {}
      disconnect() { f.detached = true; }
    },
    setTimeout(fn) { f.onDelay?.(); fn(); },
    WLSort:{
      current:()=> 'oldest',
      async apply(direction,stop) {
        f.sorts.push(direction);
        return {ok:!stop() && !f.failSort,reason:'Sort failed'};
      }
    },
    WLBatch:{create(total,onStop) {
      f.batch = {
        total,stop() { f.batch.stopped = true; onStop(); },
        close() { f.closed++; }, show(n) { f.position = n; }, owns:()=>false
      };
      return f.batch;
    }},
    WLRemove:{async removeOne(id,stop) {
      if (stop()) return {ok:false};
      f.removed.push(id);
      return {ok:true};
    }}
  });
  vm.runInContext(read,context);
  Object.assign(context.WLReader,{
    ownerKey:()=>f.owner,
    async loadAll({onProgress,onStall}) {
      if (f.stall) onStall();
      f.scans++;
      onProgress(f.items.length);
      await f.duringScan?.();
      return {items:f.items,complete:true};
    }
  });
  vm.runInContext(bridge,context);
  return f;
}

const remove = (id=first,position=1) => ({type:'remove',id,position,total:2});

test('only a manager from this extension can probe and bind a document on an unambiguous Watch Later URL', () => {
  const f = fixture();
  for (const bad of [{...sender,id:'other'},{...sender,url:sender.url+'?extra'},undefined]) {
    const invalid = bad ?? {};
    assert.equal(f.probe(invalid),undefined);
    assert.equal(f.connect(invalid).closed,true);
  }
  assert.equal(f.probe(),'document-key');
  assert.equal(f.connect(sender,'stale').closed,true);
  f.location.href += '&list=WL';
  assert.equal(f.probe(),undefined);
  assert.equal(f.connect().closed,true);
});

test('only the extension worker can request the owner while on Watch Later', () => {
  const f = fixture();
  const worker = {id:sender.id,url:'chrome-extension://extension/background.js'};
  const request = from => f.request('latergrid:tracking-owner',from);
  assert.equal(request(worker).owner,f.owner);
  assert.equal(request({...worker,id:'unrelated'}),undefined);
  assert.equal(request(sender),undefined);
  assert.equal(request(undefined),undefined);
  assert.equal(f.probe(worker),undefined);
  f.location.href = 'https://www.youtube.com/playlist?list=LL';
  assert.equal(request(worker),undefined);
});

test('port reports progress and theme, drops duplicate connections and disconnects on navigation', async () => {
  const f = fixture();
  const port = f.connect();
  assert.equal(port.last().theme,'light');
  f.reportTheme();
  assert.equal(port.messages.length,1);
  f.dark = true;
  f.reportTheme();
  assert.equal(port.last().theme,'dark');
  assert.equal(f.connect().closed,true);
  await port.send({type:'scan'});
  assert.equal(port.messages.at(-2).count,3);
  assert.equal(port.last().owner,f.owner);
  f.docListeners.get('yt-navigate-start')();
  assert.equal(port.closed,true);
  assert.equal(f.detached,true);
  assert.equal(f.docListeners.size+f.winListeners.size,0);
  await port.send(remove());
  assert.deepEqual(f.removed,[]);
});

test('a stalled read requests visibility without starting another scan or removal', async () => {
  const f=fixture();
  f.stall=true;
  const port=f.connect();
  await port.send({type:'scan'});
  assert.deepEqual(port.messages.map(m=>m.type),['theme','stalled','progress','playlist']);
  assert.equal(f.scans,1);
  assert.deepEqual(f.removed,[]);
});

test('blank, changed and disputed account identities block sort and removal', async () => {
  for (const mode of ['blank','change','different']) {
    const f = fixture();
    if (mode === 'blank') f.owner = '';
    const port = f.connect();
    await port.send({type:'scan'});
    const owner = mode === 'different' ? '/@different' : f.owner;
    if (mode === 'change') f.owner = '/@changed';
    if (mode !== 'different') {
      await port.send(remove());
      assert.equal(port.last().fatal,true);
      assert.match(port.last().reason,/owner/);
      assert.deepEqual(f.removed,[]);
    }
    await port.send({type:'scan',direction:'newest',owner});
    assert.match(port.last().sortFailure,/owner/);
    assert.deepEqual(f.sorts,[]);
  }
  const f = fixture();
  f.duringScan = () => { f.owner = '/@new'; };
  const port = f.connect();
  await port.send({type:'scan'});
  assert.match(port.last().sortFailure,/owner/);
});

test('only a current eligible ID can be removed and successful requests cannot be replayed', async () => {
  for (const mode of ['notScanned','unknown','unavailable','removed','refreshed']) {
    const f = fixture();
    const port = f.connect();
    if (mode !== 'notScanned') await port.send({type:'scan'});
    if (mode === 'removed') {
      await port.send(remove());
      assert.equal(port.last().ok,true);
      assert.equal(f.position,1);
    }
    if (mode === 'refreshed') {
      f.items = [];
      await port.send({type:'scan',direction:'oldest',owner:f.owner});
      assert.deepEqual(f.sorts,['oldest']);
    }
    await port.send(remove(mode === 'unknown' ? 'unlisted123' : mode === 'unavailable' ? 'd1234567890' : first));
    assert.equal(port.closed,true);
    assert.deepEqual(f.removed,mode === 'removed' ? [first] : []);
  }
});

test('a stopped batch or an owner change during pacing prevents the next click', async () => {
  for (const mode of ['stop','switch']) {
    const f = fixture();
    const port = f.connect();
    await port.send({type:'scan'});
    await port.send(remove());
    f.onDelay = () => {
      if (mode === 'switch') f.owner = '/@different';
      else f.batch.stop();
    };
    await port.send(remove(second,2));
    assert.equal(port.last().ok,false);
    if (mode === 'stop') {
      assert.equal(port.messages.at(-2).type,'stop');
      assert.equal(port.last().stopped,true);
    } else assert.match(port.last().reason,/owner/);
    assert.deepEqual(f.removed,[first]);
    await port.send({type:'batch-end'});
    assert.equal(f.closed,1);
  }
});

test('overlapping requests close the port and suppress any later scan result', async () => {
  const f = fixture();
  const port = f.connect();
  const pending = port.send({type:'scan'});
  await port.send(remove());
  await pending;
  assert.equal(port.closed,true);
  assert.equal(port.last().type,'progress');
  assert.deepEqual(f.removed,[]);
});
