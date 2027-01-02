'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'remove.js'), 'utf8');
const readerSource = fs.readFileSync(path.join(__dirname, '..', 'extension', 'reader.js'), 'utf8');
const video = 'v1234567890';
const other = 'o1234567890';
const label = 'Remove from Watch later';

// Deterministic UI model. No YouTube page, cookies or network needed.
function fixture(ids = [other, video]) {
  let now = 0;
  const handlers = new Map();
  const visible = {
    isConnected: true, getClientRects: () => [{}], closest: () => null,
    querySelector: () => null, getAttribute: () => null,
  };
  const state = {
    items: [], opened: [], clicked: [], owner: '/@fixture', frames: 0, dismissed: 0,
    location: { href: 'https://www.youtube.com/playlist?list=WL' },
    open(row) { state.items = [item('Add to queue'), item(label), item('Remove from Library')]; },
    remove(row) { row.isConnected = false; },
    interfere() { handlers.get('pointerdown')({ isTrusted: true }); },
    key(key) { handlers.get('keydown')({isTrusted:true, type:'keydown', key}); },
    tick() {},
  };
  let active;
  function item(textContent, extra = {}) {
    return {
      ...visible, textContent,
      dispatchEvent(event) {
        if (event.type === 'keydown' && event.key === 'Escape') {
          state.dismissed++;
          state.items = [];
        }
      },
      click() {
        state.clicked.push([active?.id, textContent]);
        state.items = [];
        state.remove(active);
      },
      ...extra,
    };
  }
  state.item = item;
  state.rows = ids.map(id => {
    const trigger = {
      ...visible,
      click() {
        state.opened.push(id);
        active = row;
        state.open(row);
      },
    };
    const row = {
      id, isConnected: true, scrollIntoView() {}, contains: el => el === trigger,
      querySelectorAll: () => [trigger],
    };
    return row;
  });
  const context = vm.createContext({
    URL, Date: { now: () => now }, location: state.location,
    KeyboardEvent: class { constructor(type, init) { Object.assign(this, {type}, init); } },
    requestAnimationFrame(callback) { state.frames++; callback(); },
    setTimeout: (fn, ms) => { now += ms; state.tick(now); fn(); },
    getComputedStyle: () => ({ visibility: 'visible' }),
    document: {
      addEventListener: (key, fn) => handlers.set(key, fn),
      removeEventListener: key => handlers.delete(key),
      querySelectorAll: () => [{ querySelectorAll: () => state.items }],
    },
  });
  vm.runInContext(readerSource, context);
  Object.assign(context.WLReader, { rows: () => state.rows.filter(row => row.isConnected),
    videoId: row => row.id, ownerKey: () => state.owner });
  vm.runInContext(source, context);
  state.tabHidden = value => {
    context.document.hidden = value;
    handlers.get('visibilitychange')?.();
  };
  state.removeOne = context.WLRemove.removeOne;
  return state;
}

test('re-finds by video ID and confirms only the chosen row disappeared, including the final row', async () => {
  const f = fixture();
  assert.ok((await f.removeOne(video)).ok);
  assert.ok(f.rows[0].isConnected);
  assert.ok((await f.removeOne(other)).ok);
  assert.deepEqual(f.clicked, [[video, label], [other, label]]);
});

test('requires exact origin, playlist path and one WL list parameter', async () => {
  const f = fixture();
  for (const href of [
    'https://www.youtube.com/playlist?list=WL&list=LL',
    'https://www.youtube.com/playlist?list=LL',
    'https://www.youtube.com/watch?list=WL',
    'https://example.com/playlist?list=WL',
  ]) {
    f.location.href = href;
    assert.equal((await f.removeOne(video)).fatal, true);
  }
  assert.deepEqual(f.opened, []);
});

test('invalid, missing or ambiguous IDs never open a menu', async () => {
  const f = fixture([video, video]);
  for (const id of [video, other, '', '1234', null]) {
    assert.equal((await f.removeOne(id)).fatal, false);
  }
  assert.deepEqual(f.opened, []);
});

test('prefers the explicit menu when a quick-delete icon is also a dropdown trigger', async () => {
  const f = fixture();
  const row = f.rows[1];
  const [menu] = row.querySelectorAll();
  const trash = {...menu, closest: selector=>selector.includes('#yt-quick-delete-btn') ? {} : null,
    click() { f.clicked.push('wrong trash click'); }};
  row.querySelectorAll = selector => selector.includes('dropdown-trigger') ? [trash,menu] :
    selector.includes('Action menu') ? [menu] : [];
  assert.ok((await f.removeOne(video)).ok);
  assert.deepEqual(f.clicked,[[video,label]]);
});

test('a lone quick-delete button or multiple real menus cannot start a removal', async () => {
  for (const mode of ['trash','duplicate','disabled']) {
    const f = fixture();
    const row = f.rows[1];
    const [menu] = row.querySelectorAll();
    const blocked = mode === 'trash' ? '#yt-quick-delete-btn' : '[disabled]';
    row.querySelectorAll = () => mode === 'duplicate' ? [menu,{...menu}] :
      [{...menu,closest:selector=>selector.includes(blocked) ? {} : null}];
    assert.equal((await f.removeOne(video)).fatal,true);
    assert.deepEqual(f.opened,[]);
    assert.deepEqual(f.clicked,[]);
  }
});

test('waits for a lazy row menu but abandons a changed or interrupted target', async () => {
  for (const mode of ['lazy','recycled','interrupted','stop']) {
    const f = fixture();
    const row = f.rows[1];
    const [menu] = row.querySelectorAll();
    let ready = false;
    row.querySelectorAll = () => ready ? [menu] : [];
    f.tick = now => {
      if (now < 360) return;
      ready = true;
      if (mode === 'recycled') row.id = other;
      if (mode === 'interrupted') f.interfere();
    };
    const result = await f.removeOne(video,()=>ready && mode === 'stop');
    assert.equal(result.ok,mode === 'lazy');
    assert.deepEqual(f.opened,mode === 'lazy' ? [video] : []);
  }
});

test('recognizes a delayed localized menu and skips hidden, stale items', async () => {
  const f = fixture();
  f.items = [f.item(label, { getClientRects: () => [] })];
  f.open = () => {};
  const german = 'Aus „Später ansehen“ entfernen';
  f.tick = now => { if (f.opened.length && now === 480) f.items.push(f.item(german)); };
  assert.ok((await f.removeOne(video)).ok);
  assert.deepEqual(f.clicked, [[video, german]]);
});

test('waits for activation, stops when hidden, and never acts through a cached closed menu', async () => {
  for (const mode of ['activating','hidden','switched','closed','unknown']) {
    const f = fixture();
    if (mode === 'activating' || mode === 'hidden') f.tabHidden(true);
    if (mode === 'activating') f.tick = now => { if (now >= 300) f.tabHidden(false); };
    if (mode === 'switched') f.open = () => {
      f.items = [f.item(label)];
      f.tabHidden(true);
      f.tabHidden(false);
    };
    if (mode === 'closed') {
      f.items = [f.item(label, {closest:selector => selector.includes('aria-hidden') ? {} : null})];
      f.open = () => {};
    }
    if (mode === 'unknown') f.open = () => { f.items = [f.item('Remove from Library')]; };
    const result = await f.removeOne(video);
    assert.equal(result.ok,mode === 'activating',mode);
    assert.equal(f.clicked.length,mode === 'activating' ? 1 : 0,mode);
    if (mode === 'hidden') assert.deepEqual(f.opened,[]);
    if (mode === 'switched' || mode === 'hidden') assert.match(result.reason,/hidden/);
    if (mode === 'closed') assert.match(result.reason,/menu did not open/);
    if (mode === 'unknown') assert.match(result.reason,/without a recognized/);
  }
});

test('rejects existing menus, two matching actions, conflicting labels and partial matches', async () => {
  for (const mode of ['open', 'multiple', 'conflict', 'partial', 'disabled']) {
    const f = fixture();
    if (mode === 'open') f.items.push(f.item(label));
    if (mode === 'multiple') f.open = () => f.items.push(f.item(label), f.item(label));
    if (mode === 'conflict') f.open = () => f.items.push(f.item(label, { getAttribute: () => 'Delete' }));
    if (mode === 'partial') f.open = () => f.items.push(f.item(label + ' test'), f.item('Save to Watch later'));
    if (mode === 'disabled') f.open = () => f.items.push(f.item(label, { closest: s => s.includes('disabled') }));
    assert.equal((await f.removeOne(video)).fatal, true, mode);
    assert.deepEqual(f.clicked, []);
  }
});

test('stops before clicking when interrupted or the menu target changes', async () => {
  for (const mode of ['stop', 'navigation', 'interference', 'duplicate', 'recycled']) {
    const f = fixture();
    f.open = row => {
      f.items.push(f.item(label));
      if (mode === 'navigation') f.location.href += '&list=LL';
      if (mode === 'interference') f.interfere();
      if (mode === 'duplicate') f.rows[0].id = video;
      if (mode === 'recycled') row.id = other;
    };
    assert.equal((await f.removeOne(video, () => mode === 'stop' && f.opened.length)).ok, false, mode);
    assert.deepEqual(f.clicked, []);
  }
});

test('a no-op, temporary redraw or vanished list is not proof of removal, and never triggers a retry', async () => {
  for (const mode of ['noop', 'redraw', 'vanished']) {
    const f = fixture();
    f.remove = row => {
      if (mode === 'vanished') f.rows = [];
      if (mode === 'redraw') {
        row.isConnected = false;
        f.tick = () => { row.isConnected = true; };
      }
    };
    assert.equal((await f.removeOne(video)).fatal, true, mode);
    assert.deepEqual(f.clicked, [[video, label]]);
  }
});

test('while confirmation is pending another removal cannot run, and Stop still accounts for the clicked row', async () => {
  const f = fixture();
  const pending = f.removeOne(video, () => f.clicked.length > 0);
  for (let turn = 0; turn < 10 && !f.clicked.length; turn++) await Promise.resolve();
  assert.equal(f.clicked.length,1);
  assert.equal((await f.removeOne(other)).ok, false);
  assert.ok((await pending).ok);
  assert.deepEqual(f.clicked, [[video, label]]);
});

test('continuations preserve confirmation only when original survivors are still in order', async () => {
  const third = 'p1234567890';
  for (const mode of ['append','same-count','replacement','reordered','reappeared','owner','rebound','last']) {
    const f = fixture(mode === 'last' ? [video] : [other,video,third]);
    f.remove = row => {
      row.isConnected = false;
      const appended = {id:'n1234567890', isConnected:true};
      f.rows.push(appended);
      if (mode === 'append') f.rows.push({id:'a1234567890',isConnected:true});
      if (mode === 'replacement') f.rows[0].id = 'x1234567890';
      if (mode === 'reordered') f.rows.reverse();
      if (mode === 'reappeared') f.tick = () => { appended.id = video; };
      if (mode === 'owner') f.owner = '/@another';
      if (mode === 'rebound') {
        row.isConnected = true;
        row.id = 'x1234567890';
      }
    };
    const result = await f.removeOne(video);
    assert.equal(result.ok, ['append','same-count'].includes(mode),mode);
    assert.equal(f.frames,2);
    assert.deepEqual(f.clicked,[[video,label]]);
  }
});

test('owner loss, stop and unrecognized labels dismiss only our popup without clicking a command', async () => {
  for (const mode of ['owner','stop','unrecognized','missing']) {
    const f = fixture();
    if (mode === 'missing') f.owner = '';
    f.open = () => {
      f.items = [f.item(mode === 'unrecognized' ? 'Remove from Library' : label)];
      if (mode === 'owner') f.owner = '';
    };
    assert.equal((await f.removeOne(video,()=>mode === 'stop' && f.opened.length)).fatal,true);
    assert.equal(f.dismissed,mode === 'missing' ? 0 : 1);
    assert.equal(f.items.length,0);
    assert.deepEqual(f.clicked,[]);
  }
});

test('Tab can reach the stop panel but unrelated keys still halt the click', async () => {
  for (const key of ['Tab', 'Enter']) {
    const f = fixture();
    f.open = () => { f.items.push(f.item(label)); f.key(key); };
    assert.equal((await f.removeOne(video)).ok, key === 'Tab');
  }
});

test('localized menu items are exact matches and translated quick-delete tooltips are never clicked', async () => {
  for (const localized of [
    '나중에 볼 동영상에서 삭제','Удалить из «Смотреть позже»','Usuń z „Do obejrzenia”',
    '“Daha sonra izle” listesinden kaldır','إزالة من "المشاهدة لاحقًا"','"बाद में देखें" से हटाएं',
    'Remover de Ver mais tarde','Supprimer de « Regarder plus tard »',
  ]) {
    const f = fixture();
    f.open = () => { f.items = [f.item(localized)]; };
    assert.equal((await f.removeOne(video)).ok, true, localized);
    assert.deepEqual(f.clicked, [[video,localized]]);
    const g = fixture();
    const [trigger] = g.rows[1].querySelectorAll();
    trigger.getAttribute = name => name === 'title' ? localized : 'More options';
    assert.equal((await g.removeOne(video)).ok, false, localized);
    assert.deepEqual(g.opened,[]);
  }
});
