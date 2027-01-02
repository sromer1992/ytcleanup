import test from 'node:test';
import assert from 'node:assert/strict';
import {createFilters} from '../extension/filters.js';
import {prepare} from '../extension/library.js';

test('channel filters are staged until Apply, cleared on confirmed removal, and paged', t => {
  const elements = new Map();
  class Element {
    children=[]; classList={toggle(){}};
    selectedOptions=[{disabled:false}];
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(node) {this.children=node.children;}
    get childElementCount() {return this.children.length;}
    querySelectorAll() {return [];}
    querySelector() {return new Element();}
    focus() {}
    close() {this.onclose?.();}
    showModal() {}
  }
  function get(id) {
    if(!elements.has(id)) elements.set(id,new Element());
    return elements.get(id);
  }
  globalThis.document = {getElementById:get,createElement:()=>new Element(),createDocumentFragment:()=>new Element()};
  t.after(()=>{delete globalThis.document;});
  get('channelPages').append(new Element(),new Element(),new Element());
  const rows = prepare(Array.from({length:201},(_,i)=>({channel:'Studio '+i,channelId:'/@'+i})));
  const filters = createFilters(()=>{},()=>{});
  filters.setLibrary(rows,new Map(),{});
  get('channels').onclick();
  assert.equal(get('channelList').children.length,100);
  const checkbox=get('channelList').children[0].children[0];
  checkbox.checked=true;
  get('channelList').onchange({target:checkbox});
  assert.equal(filters.active,false);
  get('channelPages').children[2].onclick();
  get('channelPages').children[2].onclick();
  assert.equal(get('channelList').children.length,1);
  get('applyChannels').onclick();
  assert.ok(filters.values.channels.has(checkbox.value));
  filters.setLibrary(rows.filter(item=>item.channelKey!==checkbox.value),new Map(),{});
  assert.equal(filters.active,true);
  filters.afterRemoval(new Set([checkbox.value]));
  assert.equal(filters.active,false);
});
