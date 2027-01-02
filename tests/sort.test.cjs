'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'sort.js'), 'utf8');
const reader = fs.readFileSync(path.join(__dirname, '..', 'extension', 'reader.js'), 'utf8');
const newest = 'Date added (newest)';
const oldest = 'Date added (oldest)';

function fixture() {
  let clock = 0;
  const events = new Map();
  const f = {
    location: {href: 'https://www.youtube.com/playlist?list=WL'},
    rows: [{id: 'aaaaaaaaaaa'}, {id: 'bbbbbbbbbbb'}],
    scripts: [], actions: [], open: false, chips:[], popups:[], owner:'/@fixture',
    tick() {},
    sorted(item) {
      for (const option of f.options) option.selected = item === option;
      f.rows.reverse();
      f.open = false;
    },
    interrupt() { events.get('pointerdown').forEach(fn => fn({isTrusted: true})); }
  };
  function element(textContent, option = false) {
    return {
      textContent, isConnected: true,
      getClientRects() { return this.hidden || (option && !f.open) ? [] : [{}]; },
      getAttribute(name) { return name === 'aria-label' ? this.aria || null : this[name] || null; },
      scrollIntoView() {},
      querySelector: () => null,
      closest(selector) {
        if (selector === 'chip-bar-view-model') return this.chip;
        if (selector.includes('aria-selected') && this.selected) return this;
        if (selector.includes('[disabled]') && this.disabled) return this;
        return null;
      },
      click() {
        f.actions.push(this.textContent);
        if (!option) f.open = true;
        else f.sorted(this);
      }
    };
  }
  f.trigger = element('Sort by');
  f.options = [element('Date published (oldest)', true), element(newest, true), element(oldest, true)];
  f.options[0].selected = true;
  f.menu = {
    closest: selector => selector.startsWith('ytd-browse') ? {} : null,
    contains: el => el === f.trigger || f.options.includes(el),
    querySelectorAll: selector => selector.includes('tp-yt-paper-button') ? [f.trigger] : f.options,
  };
  f.menus = [f.menu];
  f.useChip = mode => {
    f.trigger.textContent = newest;
    f.trigger['aria-expanded'] = 'false';
    f.menus = [];
    f.chips = [f.trigger];
    f.trigger.chip = f.menu;
    if (mode !== 'nested') f.menu.querySelectorAll = () => [];
    const popup = Object.assign(element('',true),{
      matches:()=>true, contains:el=>f.options.includes(el), querySelectorAll:()=>f.options
    });
    f.popups = [popup];
    if (mode === 'linked') f.trigger['aria-controls']='sheet';
    f.trigger.click = () => {
      f.actions.push(f.trigger.textContent);
      f.open = !f.open;
      f.trigger['aria-expanded']=String(f.open);
    };
    for (const option of f.options) option.selected = option.textContent === newest;
    f.sorted = item=>{
      for (const option of f.options) option.selected = option === item;
      f.trigger.textContent = item.textContent;
      f.trigger['aria-expanded']='false';
      f.rows.reverse();
      f.open = false;
    };
    return popup;
  };
  const context = vm.createContext({
    location: f.location, URL,
    document: {
      addEventListener(type, handler) {
        if (!events.has(type)) events.set(type, new Set());
        events.get(type).add(handler);
      },
      removeEventListener(type, handler) { events.get(type).delete(handler); },
      getElementById:id=>id==='sheet' ? f.popups[0] : null,
      querySelectorAll(selector) {
        if (selector.startsWith('script')) return f.scripts;
        if (selector.startsWith('ytd-popup-container')) return f.popups;
        if (selector.includes('chip-bar-view-model')) return f.chips;
        if (selector.startsWith('yt-sort-filter-sub-menu-renderer')) return f.menus;
        throw Error('Unexpected selector ' + selector);
      },
    },
    getComputedStyle: () => ({visibility: 'visible'}),
    Date: {now: () => clock},
    setTimeout(fn, ms) { clock += ms; f.tick(clock); fn(); },
  });
  vm.runInContext(reader,context);
  Object.assign(context.WLReader,{ownerKey:()=>f.owner,rows:()=>[...f.rows],videoId:row=>row.id});
  f.context = context;
  vm.runInContext(source, context);
  return Object.assign(f, context.WLSort);
}

test('current order only trusts a single, explicit date-added selection', async () => {
  const f = fixture();
  assert.equal(f.current(), '');
  f.options[2].selected = true;
  assert.equal(f.current(), '');
  f.options[0].selected = false;
  assert.equal(f.current(), 'oldest');
  assert.ok((await f.apply('oldest')).ok);
  assert.deepEqual(f.actions, []);
  f.trigger.textContent = newest;
  assert.equal(f.current(), '');
});

test('both date-added directions click the exact option, then await the rows', async () => {
  const f = fixture();
  f.sorted = chosen => {
    for (const option of f.options) option.selected = chosen === option;
    f.open = false;
    let n = 0;
    f.tick = () => { if (++n === 5) f.rows.reverse(); };
  };
  for (const direction of ['oldest', 'newest']) {
    const before = f.rows[0];
    assert.ok((await f.apply(direction)).ok);
    assert.equal(f.current(), direction);
    assert.notEqual(f.rows[0], before);
  }
  assert.deepEqual(f.actions, ['Sort by', oldest, 'Sort by', newest]);
});

test('wrong URL, unrelated dropdown, ambiguous trigger, and invalid direction never click', async () => {
  for (const href of ['https://example.com/playlist?list=WL', 'https://www.youtube.com/playlist?list=LL',
    'https://www.youtube.com/watch?list=WL', 'https://www.youtube.com/playlist?list=WL&list=WL']) {
    const f = fixture();
    f.location.href = href;
    f.trigger.textContent = newest;
    assert.equal(f.current(), '');
    assert.equal((await f.apply('newest')).ok, false);
    assert.deepEqual(f.actions, []);
  }
  for (const mode of ['missing', 'unrelated', 'disabled', 'ambiguous', 'invalid', 'open', 'conflict']) {
    const f = fixture();
    if (mode === 'missing') f.menus = [];
    if (mode === 'unrelated') f.menu.closest = () => null;
    if (mode === 'disabled') f.trigger.disabled = true;
    if (mode === 'ambiguous') f.menus.push(f.menu);
    if (mode === 'open') f.open = true;
    if (mode === 'conflict') f.trigger.aria = 'Remove';
    assert.equal((await f.apply(mode === 'invalid' ? 'next' : 'oldest')).ok, false);
    assert.deepEqual(f.actions, []);
  }
});

test('hidden, ambiguous, contradictory or interrupted sort options cannot be clicked', async () => {
  for (const mode of ['hidden', 'disabled', 'conflict', 'multiple', 'partial', 'stop', 'navigation', 'input']) {
    const f = fixture();
    if (mode === 'hidden') f.options[2].hidden = true;
    if (mode === 'disabled') f.options[2].disabled = true;
    if (mode === 'conflict') f.options[2].aria = newest;
    if (mode === 'multiple') f.options.push(f.options[2]);
    if (mode === 'partial') f.options[2].textContent += ' extra';
    if (mode === 'input') f.tick = () => f.interrupt();
    if (mode === 'navigation') f.tick = () => { f.location.href += '&list=LL'; };
    const result = await f.apply('oldest', () => mode === 'stop' && f.open);
    assert.equal(result.ok, false, mode);
    assert.match(result.reason, /Date added \(oldest\)/);
    assert.deepEqual(f.actions, ['Sort by']);
  }
});

test('a changed label alone, changed order alone or momentary re-render never confirms a sort', async () => {
  for (const mode of ['label', 'rows', 'brief']) {
    const f = fixture();
    f.sorted = item => {
      if (mode !== 'rows') for (const option of f.options) option.selected = item === option;
      if (mode !== 'label') f.rows.reverse();
      if (mode === 'brief') f.tick = () => { f.rows.reverse(); f.tick = () => {}; };
      f.open = false;
    };
    const pending = f.apply('oldest');
    assert.equal((await f.apply('newest')).ok, false);
    assert.equal((await pending).ok, false);
    assert.deepEqual(f.actions, ['Sort by', oldest]);
  }
});

test('initial Watch Later metadata must explicitly match both the selected action and actual playlist', () => {
  const f = fixture();
  f.menus = [];
  const edit = {playlistId: 'WL', actions: [{action: 'ACTION_SET_PLAYLIST_VIDEO_ORDER'}]};
  const choice = {selected: true, title: newest, serviceEndpoint: {playlistEditEndpoint: edit}};
  const contents = {
    sortFilterSubMenuRenderer: {subMenuItems: [choice]},
    playlistVideoListRenderer: {playlistId: 'WL', contents: f.rows.map(row => ({playlistVideoRenderer: {videoId: row.id}}))}
  };
  const read = () => {
    f.scripts = [{textContent: 'var ytInitialData = ' + JSON.stringify({contents}) + ';'}];
    return f.current();
  };
  assert.equal(read(), 'newest');
  edit.playlistId = 'LL';
  assert.equal(read(), '');
  edit.playlistId = 'WL';
  f.rows.reverse();
  assert.equal(read(), '');
  f.rows.reverse();
  choice.title = 'Date published (newest)';
  assert.equal(read(), '');
  f.scripts = [{textContent: 'var ytInitialData = (globalThis.executable = true);'}];
  assert.equal(f.current(), '');
});

test('chip ordering supports bound, nested and unambiguous new sheet menus', async () => {
  for (const mode of ['nested','linked','sheet']) {
    const f = fixture();
    f.location.href = 'https://www.youtube.com/playlist/?hl=en&list=WL';
    f.useChip(mode);
    assert.equal(f.current(),'newest');
    assert.equal((await f.apply('newest')).ok,true);
    assert.deepEqual(f.actions,[]);
    assert.equal((await f.apply('oldest')).ok,true,mode);
    assert.equal(f.current(),'oldest');
    assert.deepEqual(f.actions,[newest,oldest]);
  }
});

test('unlinked, ambiguous, disabled, or preopened popups cannot receive sort clicks',async()=>{
  for (const mode of ['wrong-link','conflicting-links','no-pair','duplicate','preopened','disabled','duplicate-trigger','stop']) {
    const f=fixture();
    const popup=f.useChip('sheet');
    if (mode==='wrong-link') f.trigger['aria-controls']='unrelated';
    if (mode==='conflicting-links') {
      f.trigger['aria-controls']='sheet';
      f.trigger['aria-owns']='unrelated';
    }
    if (mode==='no-pair') f.options[1].textContent='Date published (newest)';
    if (mode==='duplicate') f.popups.push({...popup});
    if (mode==='preopened') f.open=true;
    if (mode==='disabled') f.options[2].disabled=true;
    if (mode==='duplicate-trigger') f.chips.push({...f.trigger});
    const result=await f.apply('oldest',()=>mode==='stop' && f.open);
    assert.equal(result.ok,false,mode);
    assert.ok(!f.actions.includes(oldest),mode);
    assert.equal(f.open,mode==='preopened',mode);
  }
});

test('no owner or an account change before selection prevents a playlist edit',async()=>{
  for (const initial of ['','/@fixture']) {
    const f=fixture();
    f.owner=initial;
    f.tick=()=>{ f.owner='/@other'; };
    assert.equal((await f.apply('oldest')).ok,false);
    assert.deepEqual(f.actions,initial ? ['Sort by'] : []);
  }
});

test('an unchanged playlist needs a stable selected option plus matching visible trigger',async()=>{
  const f=fixture();
  f.useChip('nested');
  const keepRows=f.rows.slice(), select=f.sorted;
  f.sorted=item=>{ select(item); f.rows=keepRows; };
  assert.equal((await f.apply('oldest')).ok,true);
  assert.equal(f.current(),'oldest');
});

test('locale labels distinguish added date from publication date',async()=>{
  for(const [trigger,added,published] of [
    ['Sortieren nach','Hinzugefügt (älteste zuerst)','Veröffentlicht (älteste zuerst)'],
    ['並べ替え','追加日（古い順）','公開日（古い順）'],
    ['Trier par','Date d’ajout (la plus ancienne)','Date de publication (la plus ancienne)'],
    ['Ordenar por','Fecha de añadido (más antiguos)','Fecha de publicación (más antiguos)']
  ]) {
    const f=fixture();
    f.trigger.textContent=trigger;
    f.options[0].textContent=published;
    f.options[2].textContent=added;
    assert.equal((await f.apply('oldest')).ok,true);
    assert.deepEqual(f.actions,[trigger,added]);
  }
});

test('scrolling may invalidate the trigger before opening it',async()=>{
  const f=fixture();
  let frames=0;
  f.context.requestAnimationFrame=callback=>{ frames++; f.trigger.hidden=true; callback(); };
  assert.equal((await f.apply('newest')).ok,false);
  assert.equal(frames,2);
  assert.deepEqual(f.actions,[]);
});

test('single-quoted initial lockup metadata is parsed once while row matches are rechecked',()=>{
  const f=fixture();
  f.menus=[];
  let reads=0;
  const data={contents:{
    playlistVideoListRenderer:{playlistId:'WL',contents:f.rows.map(row=>({lockupViewModel:{contentId:row.id}}))},
    sortFilterSubMenuRenderer:{subMenuItems:[{selected:true,title:newest,serviceEndpoint:{
      playlistEditEndpoint:{playlistId:'WL',actions:[{action:'ACTION_SET_PLAYLIST_VIDEO_ORDER'}]}
    }}]}
  }};
  f.scripts=[{get textContent(){ reads++; return "window['ytInitialData'] = "+JSON.stringify(data)+";"; }}];
  assert.equal(f.current(),'newest');
  f.rows.reverse();
  assert.equal(f.current(),'');
  assert.equal(reads,1);
});
