'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'reader.js'), 'utf8');
const first = 'ab_CD-ef012';
const second = 'ab_CD-ef013';

function label(textContent, { href, children = [], hidden, innerText } = {}) {
  return {
    textContent, innerText, href,
    closest: selector => hidden && selector.includes('[hidden]') ? {} : null,
    getAttribute: name => name === 'href' ? href : null,
    querySelectorAll: selector => selector.includes('a[href') ? children.filter(child => child.href) : children,
    querySelector: () => children[0] || null,
  };
}

function entry(href, width = '', title = 'Example') {
  return {
    byline: label(' Channel  name '),
    links: [],
    badges: [label('CC'), label(' 1:26:03 ')],
    closest: () => null,
    scrollIntoView() {},
    hasAttribute: () => false,
    querySelector(selector) {
      if (selector.includes('/watch?')) return href ? { getAttribute: () => href } : null;
      if (selector.includes('#video-title')) return { getAttribute: () => title };
      if (selector.includes('#channel-name')) return this.byline;
      if (selector.includes('#progress') && width) {
        return { style: { width }, closest: () => null, getAttribute: () => null };
      }
      return null;
    },
    querySelectorAll(selector) {
      return selector.includes('a[href') ? this.links : this.badges;
    },
  };
}

// A deterministic clock also simulates delays while Chrome throttles a tab.
function fixture() {
  let now = 0;
  const f = {
    location: { href: 'https://www.youtube.com/playlist?list=WL&hl=en' },
    items: [],
    tick() {},
    querySelector(selector) {
      if (selector.startsWith('ytd-playlist-video-list-renderer:')) return f;
      if (selector.startsWith('ytd-masthead') && f.signedOut) return { closest: () => null };
      if (selector.startsWith('yt-page-header-') && f.stats) return { childNodes: [{ textContent: f.stats }] };
      if (selector.startsWith('ytd-continuation-')) return f.continuation;
      if (selector.startsWith('#alerts ')) return f.alert;
      return null;
    },
    querySelectorAll: () => f.items,
  };
  const context = vm.createContext({
    URL, location: f.location, document: f,
    Date: { now: () => now },
    setTimeout(fn, ms) { now += Math.max(ms, f.throttle || 0); f.tick(now); fn(); },
  });
  vm.runInContext(source, context);
  f.reader = context.WLReader;
  return f;
}

test('reads video metadata, playlist order and exact supported link formats', () => {
  const { reader, items } = fixture();
  items.push(entry('/watch?list=WL&v=' + first, '32.6%', ' Test  title '), entry('/shorts/' + second));
  const [a, b] = reader.readAll();
  assert.deepEqual({ ...a }, {
    id: first, title: 'Test title', channel: 'Channel name', duration: '1:26:03',
    progress: 33, unavailable: false, thumbnail: 'https://i.ytimg.com/vi/' + first + '/hqdefault.jpg',
  });
  assert.equal(b.id, second);
  assert.equal(b.progress, null);
  assert.equal(reader.videoId(entry('https://www.youtube.com/live/' + second)), second);
});

test('reads a single duration from nested, hidden or concatenated badge labels', () => {
  const { reader } = fixture();
  const row = entry('/watch?v=' + first);
  for (const [badge, expected] of [
    [label('4:474:47'), '4:47'],
    [label('4:474:47', { innerText: '4:47', children: [label('4:47'), label('4:47', { hidden: true })] }), '4:47'],
    [label('1:02:391:02:39'), '1:02:39'],
    [label('18:42 18:42'), '18:42'],
    [label('9:594:47', { children: [label('9:59', { hidden: true }), label('4:47')] }), '4:47'],
    [label('4:474 minutes, 47 seconds', { innerText: '4:47' }), '4:47'],
    [label('2:474:47'), ''],
    [label('LIVE'), ''],
    [label('12:34:56'), '12:34:56'],
  ]) {
    row.badges = [label('CC'), badge];
    assert.equal(reader.readRow(row).duration, expected, badge.textContent);
  }
});

test('reads a hidden time overlay once and keeps visible labels authoritative', () => {
  const { reader } = fixture();
  const hidden = text => label(text, { hidden: true });
  for (const progress of ['', '42%', '100%']) {
    const row = entry('/watch?v=' + first, progress);
    row.badges = [label('4:474:47', {
      hidden: true, children: [hidden('4:47'), hidden('4:47')],
    })];
    assert.equal(reader.readRow(row).duration, '4:47');
    row.badges = [hidden('1:02:391:02:39')];
    assert.equal(reader.readRow(row).duration, '1:02:39');
    row.badges = [hidden('9:59'), hidden('4:47')];
    assert.equal(reader.readRow(row).duration, '');
    row.badges.push(label('8:28'));
    assert.equal(reader.readRow(row).duration, '8:28');
  }
});

test('reads the channel link once, excludes tooltip duplicates and preserves repeated words', () => {
  const { reader } = fixture();
  const row = entry('/watch?v=' + first);
  const author = label('Example Studio', { href: '/@example' });
  row.byline = label('Example Studio Example Studio', { children: [author, label('Example Studio')] });
  const item = reader.readRow(row);
  assert.equal(item.channel, 'Example Studio');
  assert.equal(item.channelId, '/@example');
  row.byline = label('Duran Duran Duran Duran', { children: [label('Duran Duran'), label('Duran Duran')] });
  assert.equal(reader.readRow(row).channel, 'Duran Duran');
  row.byline = null;
  row.links = [
    label('', { href: '/@avatar' }),
    label('Old name', { href: '/@old', hidden: true }),
    label('Duran Duran', { href: '/channel/abc/videos' }),
  ];
  const modern = reader.readRow(row);
  assert.equal(modern.channel, 'Duran Duran');
  assert.equal(modern.channelId, '/channel/abc');
});

test('missing, malformed, unrelated and ambiguous URLs never supply actionable IDs', () => {
  const { reader } = fixture();
  for (const href of [
    '', '/watch?v=short', 'https://example.com/watch?v=' + first, '/watch?v=' + first + '&list=LL',
    '/watch?v=' + first + '&v=' + second, '/watch?v=' + first + '&list=WL&list=PL',
  ]) {
    const item = reader.readRow(entry(href));
    assert.equal(item.id, '', href);
    assert.equal(item.unavailable, true);
    assert.equal(item.thumbnail, '');
  }
  assert.equal(reader.readRow(entry('/watch?v=' + first, '', '[Deleted video]')).unavailable, true);
});

test('explicit zero and completion differ from absent or invalid progress', () => {
  const { reader } = fixture();
  for (const [width, expected] of [
    ['0%', 0], ['0.2%', 1], ['99.8%', 99], ['100%', 100], ['20px', null], ['110%', null], ['', null],
  ]) {
    assert.equal(reader.readRow(entry('/watch?v=' + first, width)).progress, expected);
  }
});

test('waits for the first batch and a delayed continuation, then snapshots both', async () => {
  const f = fixture();
  const progress = [];
  f.throttle = 1000;
  f.stats = '2 videos';
  let requested = false;
  f.continuation = { scrollIntoView() { requested = true; } };
  f.tick = now => {
    if (now === 2000) f.items.push(entry('/watch?v=' + first));
    if (requested && now === 8000) {
      f.items.push(entry('/watch?v=' + second));
      f.continuation = null;
    }
  };
  const result = await f.reader.loadAll({ onProgress: count => progress.push(count) });
  assert.equal(result.complete, true);
  assert.equal(result.items.length, 2);
  assert.deepEqual(progress, [1, 2]);
});

test('a hidden-video alert explains a stable count gap only after all continuations finish', async () => {
  for (const mode of ['complete','pending','other','hiddenAlert']) {
    const f = fixture();
    f.items.push(entry('/watch?v=' + first));
    f.stats = '24 videos';
    f.alert = label(mode === 'other' ? 'Something went wrong' : 'Unavailable videos are hidden',
      {hidden:mode === 'hiddenAlert'});
    if (mode === 'pending') f.continuation = {scrollIntoView(){}};
    const result = await f.reader.loadAll();
    assert.equal(result.complete,mode === 'complete');
    assert.equal(result.hiddenCount,mode === 'complete' ? 23 : undefined);
  }
});

test('a stalled continuation or a known missing batch returns partial results', async () => {
  for (const stalled of [true, false]) {
    const f = fixture();
    f.items.push(entry('/watch?v=' + first));
    if (stalled) f.continuation = { scrollIntoView() {} };
    else f.stats = '1,020 videos';
    const result = await f.reader.loadAll();
    assert.equal(result.complete, false);
    assert.equal(result.items.length, 1);
    assert.match(result.reason, stalled ? /stopped loading/ : /1 of 1020/);
  }
});

test('distinguishes an explicitly empty playlist, sign-in, timeout, navigation and cancellation', async () => {
  const f = fixture();
  assert.match((await f.reader.loadAll()).reason, /Could not read/);
  f.stats = 'No videos';
  assert.equal((await f.reader.loadAll()).complete, true);
  f.signedOut = true;
  assert.match((await f.reader.loadAll()).reason, /Sign in/);
  f.location.href += '&list=LL';
  assert.match((await f.reader.loadAll()).reason, /left Watch Later/);
  assert.match((await f.reader.loadAll({ shouldStop: () => true })).reason, /stopped/);
});
