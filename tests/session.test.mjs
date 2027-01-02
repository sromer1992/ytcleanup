import test from 'node:test';
import assert from 'node:assert/strict';
import {Session} from '../extension/session.js';
import {checkRestoreTarget,addToWatchLater} from '../extension/restore.js';

const owner = '/@fixture';
const videos = Array.from({length:107},(_,i)=>'test_'+String(i).padStart(6,'0'));
const original = {chrome:globalThis.chrome, sessionStorage:globalThis.sessionStorage};

function fixture(t) {
  const storage = new Map();
  const f = {
    owner, manager:{id:1, active:true, windowId:3, index:1}, key:'page', documentId:'document',
    edits:[], checks:[], messages:[], calls:[], events:[], present:new Set(),
    reply:()=>'check'
  };
  t.after(()=> {
    for (const [name,value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  });
  globalThis.sessionStorage = {
    getItem:key=>storage.get(key),
    setItem:(key,value)=>storage.set(key,value)
  };
  globalThis.chrome = {
    runtime:{}, windows:{async update(id) { f.calls.push(['focus',id]); }},
    tabs:{
      async getCurrent() { return f.manager; },
      async get(id) {
        if (f.tab?.id !== id) throw Error('Tab closed');
        return f.tab;
      },
      async sendMessage(id,message,{frameId}) {
        if (id !== f.tab?.id || !f.key) throw Error('Page unavailable');
        assert.equal(message,'latergrid:probe');
        assert.equal(frameId,0);
        return {documentKey:f.key};
      },
      async create(info) {
        f.calls.push(['create',info.url]);
        f.key = 'creation-' + f.calls.length;
        return f.tab = {id:2,...info};
      },
      async reload() { f.key += '-new'; },
      async update(id,info) {
        f.calls.push(['update',id]);
        f.manager.active = id === f.manager.id;
        f.tab.active = id === f.tab.id;
        return {windowId:3,...info};
      },
      connect(id,{name}) {
        assert.equal(id,f.tab.id);
        assert.equal(name,f.key);
        return f.port = {
          name, onDisconnect:{addListener:fn=>{ f.drop = fn; }},
          onMessage:{addListener:fn=>{ f.emit = fn; }},
          disconnect(){},
          postMessage(message) {
            f.messages.push(message);
            if (f.hold) return;
            if (message.type === 'scan') {
              f.emit({type:'progress',count:1});
              f.emit({type:'theme',theme:'light'});
              f.emit({type:'playlist',owner:f.owner,items:[]});
            } else if (message.type === 'remove') {
              f.emit({type:'stop'});
              f.emit({type:'removed',id:message.id,ok:true});
            }
          }
        };
      }
    },
    scripting:{
      async executeScript({world,target,func,args}) {
        if (world === 'ISOLATED') {
          assert.equal(func,checkRestoreTarget);
          assert.deepEqual(target,{tabId:2,frameIds:[0]});
          f.checks.push(args);
          const [ids,expected] = args;
          return [{documentId:f.documentId,result:expected === f.owner ? ids.filter(id=>!f.present.has(id)) : null}];
        }
        assert.equal(world,'MAIN');
        assert.equal(func,addToWatchLater);
        assert.deepEqual(target,{tabId:2,documentIds:['document']});
        f.edits.push(args[0]);
        return [{result:await f.reply()}];
      }
    }
  };
  f.session = new Session(n=>f.events.push(n),()=>f.events.push('disconnect'),
    ()=>f.events.push('stop'),theme=>f.events.push(theme));
  return f;
}

test('restore validates every group and preserves unique order while skipping existing videos',async t=>{
  const f = fixture(t);
  await f.session.scan();
  assert.deepEqual(f.events,[1,'light']);
  f.present.add(videos[5]);
  f.present.add(videos[103]);
  assert.equal(await f.session.restore([...videos,...videos],owner),'check');
  assert.deepEqual(f.checks.map(([ids])=>ids.length),[50,50,7]);
  assert.deepEqual(f.edits.map(ids=>ids.length),[49,50,6]);
  assert.deepEqual(f.edits.flat(),videos.filter(id=>!f.present.has(id)));
  assert.equal(await f.session.restore([videos[5]],owner),'check');
  assert.equal(f.edits.length,3);
});

test('account, document, tab, or port changes stop the next group',async t=>{
  for (const change of [
    f=>{ f.owner='/@other'; }, f=>{ f.documentId='other'; }, f=>{ f.key='other'; },
    f=>{ f.tab.openerTabId=9; }, f=>{ f.tab.windowId=7; }, f=>{ f.manager.active=false; },
    f=>{ f.drop(); }, f=>{ f.tab=null; }
  ]) {
    const f = fixture(t);
    await f.session.scan();
    f.reply = ()=>{ change(f); return 'check'; };
    await assert.rejects(f.session.restore(videos,owner), e=>e.stale && /earlier videos/.test(e.message));
    assert.equal(f.edits.length,1);
  }
});

test('no retries after an uncertain edit, and partial batches require a membership check',async t=>{
  for (const outcome of ['unavailable','rejected','uncertain',undefined,'transport-error']) {
    const f = fixture(t);
    await f.session.scan();
    f.reply=()=>{
      if (outcome==='transport-error') throw Error('Reply lost');
      return outcome;
    };
    const expected = ['unavailable','rejected'].includes(outcome) ? outcome : 'check';
    assert.equal(await f.session.restore(videos,owner),expected);
    assert.equal(f.edits.length,1);
    f.reply=()=>f.edits.length===2 ? 'check' : outcome;
    assert.equal(await f.session.restore(videos,owner),'check');
    assert.equal(f.edits.length,3);
  }
});

test('missing owner, invalid IDs and overlapping operations never reach an edit',async t=>{
  const f = fixture(t);
  f.owner='';
  await f.session.scan();
  await assert.rejects(f.session.restore(videos,''),/account/);
  await assert.rejects(f.session.scan(true,'oldest',''),/account/);
  await assert.rejects(f.session.remove(videos[0],1,1),/account/);
  f.owner=owner;
  await f.session.scan();
  await assert.rejects(f.session.restore(videos,'/@other'),/account/);
  await assert.rejects(f.session.restore([...videos,'invalid'],owner),e=>e.stale === false);
  assert.equal(f.edits.length,0);
  const pending = f.session.restore(videos,owner);
  await assert.rejects(f.session.restore(videos,owner),/in progress/);
  await assert.rejects(f.session.scan(),/in progress/);
  await assert.rejects(f.session.remove(videos[0],1,1),/in progress/);
  await pending;
});

test('only a verified companion can be focused, and a closed tab can be replaced during reload',async t=>{
  const f = fixture(t);
  const url='https://www.youtube.com/playlist?list=WL';
  await f.session.scan();
  await f.session.showYouTube();
  assert.deepEqual(f.calls,[['create',url],['update',2],['focus',3]]);
  f.key=null;
  await f.session.showYouTube();
  assert.deepEqual(f.calls.at(-1),['create',url]);
  f.key='back';
  await f.session.scan();
  chrome.tabs.reload = async()=> { f.tab=null; throw Error('Closed'); };
  await f.session.scan();
  assert.deepEqual(f.calls.at(-1),['create',url]);
  chrome.tabs.reload = async()=> { throw Error('Unrelated problem'); };
  await assert.rejects(f.session.scan(),/Could not reload/);
});

test('a stalled scan can show the same companion once and return without a second scan or edit',async t=>{
  const f=fixture(t);
  await f.session.scan();
  f.hold=true;
  const pending=f.session.scan(true,'',owner);
  f.emit({type:'stalled'});
  f.emit({type:'stalled'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.tab.active,true);
  f.emit({type:'playlist',owner,items:[],complete:true});
  await pending;
  assert.deepEqual(f.calls.slice(1),[['update',2],['update',1]]);
  assert.deepEqual(f.messages.map(m=>m.type),['scan','scan']);
});

test('a stalled scan leaves other tabs, replaced documents and stale requests alone',async t=>{
  for (const change of [
    f=>{ f.manager.active=false; }, f=>{ f.key='moved'; }, f=>{ f.tab.openerTabId=9; },
    f=>{ f.tab.windowId=8; }, f=>{ f.tab.pendingUrl='https://example.com'; },
    f=>{ f.emit({type:'playlist',owner,items:[]}); }
  ]) {
    const f=fixture(t);
    await f.session.scan();
    f.hold=true;
    const pending=f.session.scan(true,'',owner);
    f.emit({type:'stalled'});
    change(f);
    await new Promise(resolve=>setImmediate(resolve));
    f.emit({type:'playlist',owner,items:[]});
    await pending;
    assert.equal(f.calls.length,1,String(change));
  }
});

test('switching away during a visible scan prevents the automatic return',async t=>{
  const f=fixture(t);
  await f.session.scan();
  f.hold=true;
  const pending=f.session.scan(true,'',owner);
  f.emit({type:'stalled'});
  await new Promise(resolve=>setImmediate(resolve));
  f.tab.active=false;
  f.emit({type:'playlist',owner,items:[]});
  await pending;
  assert.deepEqual(f.calls.slice(1),[['update',2]]);
});

test('removal activates once, handles Stop and only returns to the original manager',async t=>{
  const f=fixture(t);
  await f.session.scan();
  assert.ok((await f.session.remove(videos[0],1,2)).ok);
  assert.ok((await f.session.remove(videos[1],2,2)).ok);
  assert.deepEqual(f.events.slice(-2),['stop','stop']);
  await f.session.finishRemoval();
  assert.deepEqual(f.calls.slice(1),[['update',2],['update',1]]);
  assert.equal(f.messages.at(-1).type,'batch-end');
  await f.session.remove(videos[0],1,1);
  f.tab.windowId=4;
  await f.session.finishRemoval();
  assert.deepEqual(f.calls.at(-1),['update',2]);
});

test('only matching responses finish a request and a disconnected port invalidates it',async t=>{
  const f=fixture(t);
  await f.session.scan();
  f.hold=true;
  const pending=f.session.scan(true,'oldest',owner);
  f.emit({type:'removed',ok:true});
  f.drop();
  await assert.rejects(pending,/disconnected/);
  await assert.rejects(f.session.restore(videos,owner),/disconnected/);
});
