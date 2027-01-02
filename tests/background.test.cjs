'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
const url = 'chrome-extension://fixture/manager.html';

function fixture(existing) {
  const calls = [];
  let click;
  const chrome = {
    runtime:{
      getURL: name => 'chrome-extension://fixture/' + name,
      async getContexts(filter) { calls.push(['contexts',filter]); return existing ? [existing] : []; }
    },
    tabs:{ async update(id,params) { calls.push(['tab',id,params]); } },
    windows:{
      async create(params) { calls.push(['create',params]); },
      async update(id,params) { calls.push(['window',id,params]); }
    },
    action:{onClicked:{addListener(fn) { click = fn; }}}
  };
  const context = vm.createContext({
    chrome, importScripts: file => assert.equal(file,'tracker.js'),
    WLTracker:{install: () => calls.push(['install'])}, console:{warn: () => calls.push(['warn'])}
  });
  vm.runInContext(source, context);
  return {chrome, calls, click, done: () => vm.runInContext('opening',context)};
}

test('startup installs date tracking and coalesces multiple toolbar clicks', async () => {
  const f = fixture();
  f.click();
  f.click();
  await f.done();
  assert.deepEqual(structuredClone(f.calls), [
    ['install'],['contexts',{contextTypes:['TAB'],documentUrls:[url]}],
    ['create',{url,type:'normal',focused:true}]
  ]);
  assert.equal(f.done(),null);
});

test('toolbar focuses only the existing manager, replacing it if closed', async () => {
  const f = fixture({tabId:12,windowId:22});
  f.click();
  await f.done();
  assert.deepEqual(structuredClone(f.calls.slice(2)),[
    ['tab',12,{active:true}],['window',22,{focused:true}]
  ]);
  f.chrome.tabs.update = async () => { throw new Error('closed'); };
  f.click();
  await f.done();
  assert.equal(f.calls.at(-1)[0],'create');
});

test('window creation failures settle without an unhandled rejection and allow retry', async () => {
  const f = fixture();
  const create = f.chrome.windows.create;
  f.chrome.windows.create = async () => { throw new Error('window unavailable'); };
  f.click();
  await f.done();
  assert.equal(f.calls.at(-1)[0],'warn');
  assert.equal(f.done(),null);
  f.chrome.windows.create = create;
  f.click();
  await f.done();
  assert.equal(f.calls.at(-1)[0],'create');
});
