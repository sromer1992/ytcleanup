'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'..','extension','batch.js'),'utf8');

function fixture() {
  const f = {listeners:new Map(),elements:{},stops:0};
  const document = {
    createElement(type) {
      const el = {
        setAttribute(name,value) { el[name] = value; },
        attachShadow() { return {append(){}}; }, append() {},
        focus(options) { f.focused = el; f.preventScroll = options.preventScroll; },
        remove() { el.isConnected = false; }
      };
      f.elements[type] = el;
      return el;
    },
    body:{append(host) { host.isConnected = true; f.host = host; }},
    addEventListener(type,fn) { f.listeners.set(type,fn); },
    removeEventListener(type) { f.listeners.delete(type); }
  };
  const context = vm.createContext({document,CSSStyleSheet:class {replaceSync(){}}});
  vm.runInContext(source,context);
  f.create = total => context.WLBatch.create(total,()=>{ f.stops++; });
  return f;
}

test('the progress panel validates batch sizes, positions and host attachment', () => {
  const f = fixture();
  for (const value of [0,1.5,null,NaN,-1,'3']) assert.throws(()=>f.create(value));
  const panel = f.create(2);
  assert.throws(()=>panel.show(3));
  panel.show(1);
  assert.equal(f.elements.span.textContent,'Removing video 1 of 2');
  assert.equal(f.elements.progress.max,2);
  assert.equal(f.elements.progress.value,1);
  assert.equal(panel.owns({composedPath:()=>[f.host]}),true);
  assert.equal(panel.owns({composedPath:()=>[]}),false);
  panel.close();
  assert.equal(f.listeners.size,0);
  assert.throws(()=>panel.show(2));
});

test('Tab reaches Stop once and only a trusted first click stops a batch', () => {
  const f = fixture();
  const panel = f.create(2);
  const button = f.elements.button;
  const keydown = f.listeners.get('keydown');
  const tab = {key:'Tab',isTrusted:true,composedPath:()=>[],stopPropagation(){},preventDefault(){}};
  keydown({...tab,shiftKey:true});
  keydown({...tab,isTrusted:false});
  assert.equal(f.focused,undefined);
  keydown(tab);
  assert.equal(f.focused,button);
  assert.equal(f.preventScroll,true);
  assert.equal(f.listeners.size,0);
  button.onclick({isTrusted:false});
  assert.equal(panel.stopped,false);
  button.onclick({isTrusted:true});
  button.onclick({isTrusted:true});
  assert.equal(panel.stopped,true);
  assert.equal(button.disabled,true);
  assert.equal(f.stops,1);
  panel.close();
});
