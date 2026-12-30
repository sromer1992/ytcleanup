// Only the Watch Later sort menu can change order. The initial document's
// selected setting is useful on layouts without a visible sort control.
(() => {
  'use strict';

  const menuSelector = 'yt-sort-filter-sub-menu-renderer, ytd-sort-filter-sub-menu-renderer';
  const triggerSelector = 'tp-yt-paper-button, paper-button, button, [role="button"]';
  const optionSelector = 'tp-yt-paper-item, paper-item, [role="option"], [role="menuitemradio"], a.yt-dropdown-menu';
  const selectedSelector = '[aria-selected="true"], [aria-checked="true"], .iron-selected, [selected]:not([selected="false"])';
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => el.isConnected && el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility === 'visible' && !el.closest('[hidden],[inert],[aria-hidden="true"]');
  const enabled = el => !el.closest('[disabled],[aria-disabled="true"]');
  const clean = text => (text || '').replace(/[\u200e\u200f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
  const directionOf = text => clean(text).match(/^date added \((newest|oldest)\)$/)?.[1] || '';

  function onWatchLater() {
    const url = new URL(location.href);
    const lists = url.searchParams.getAll('list');
    return url.origin === 'https://www.youtube.com' && url.pathname === '/playlist' &&
      lists.length === 1 && lists[0] === 'WL';
  }

  // Exclude comments, video menus and nested duplicate controls.
  function controls() {
    const found = [];
    for (const menu of document.querySelectorAll(menuSelector)) {
      if (!menu.closest('ytd-browse[page-subtype="playlist"]') ||
          menu.closest('ytd-comments, ytd-comments-header-renderer, ytd-playlist-video-renderer, yt-lockup-view-model')) continue;
      for (const trigger of menu.querySelectorAll(triggerSelector)) {
        if (trigger.querySelector(triggerSelector) || !visible(trigger) ||
            trigger.closest('tp-yt-paper-listbox, paper-listbox, [role="listbox"], [role="menu"]')) continue;
        const labels = [trigger.textContent, trigger.getAttribute('aria-label')].map(clean).filter(Boolean);
        if (labels.length && labels.every(text => /^(sort( by)?|manual|most popular|date (published|added) \((newest|oldest)\))$/.test(text))) {
          found.push({menu, trigger});
        }
      }
    }
    return found;
  }

  // A collapsed dropdown can retain its selected option. Only a visible,
  // enabled option inside this exact control may ever receive a click.
  function options(menu) {
    return [...menu.querySelectorAll(optionSelector)].filter(el => !el.querySelector(optionSelector));
  }

  function readOption(item) {
    const labels = [item.textContent, item.getAttribute('aria-label')].map(clean).filter(Boolean);
    const direction = directionOf(labels[0]);
    return labels.every(text => directionOf(text) === direction) ? direction : '';
  }

  function uiOrder({menu, trigger}) {
    const chosen = options(menu).filter(el => menu.contains(el.closest(selectedSelector)));
    const labels = [trigger.textContent, trigger.getAttribute('aria-label')].map(directionOf).filter(Boolean);
    if (chosen.length) labels.push(...chosen.map(readOption));
    if (!labels.length) return null;
    return chosen.length <= 1 && labels.every(label => label === labels[0]) ? labels[0] : '';
  }

  // Parse JSON, never execute anything. Require one explicit Watch Later
  // ordering selection paired with that playlist's matching initial rows.
  let initialValid = true;
  const invalidate = () => { initialValid = false; };
  document.addEventListener('yt-navigate-start', invalidate, true);
  document.addEventListener('click', event => {
    if (event.target.closest?.(menuSelector)) invalidate();
  }, true);

  function initialOrder() {
    if (!initialValid) return '';
    for (const script of document.querySelectorAll('script:not([src])')) {
      const raw = script.textContent.trim();
      if (!/^(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=/.test(raw)) continue;
      let data;
      try {
        data = JSON.parse(raw.slice(raw.indexOf('=') + 1).replace(/;$/, ''));
      } catch { return ''; }
      const orders = [], lists = [];
      function inspect(node) {
        if (!node || typeof node !== 'object') return;
        const list = node.playlistVideoListRenderer;
        if (list?.playlistId === 'WL') lists.push(list);
        const items = node.sortFilterSubMenuRenderer?.subMenuItems;
        if (Array.isArray(items)) {
          const selected = items.filter(item => item?.selected === true);
          const edit = selected[0]?.serviceEndpoint?.playlistEditEndpoint;
          if (selected.length === 1 && edit?.playlistId === 'WL' &&
              edit.actions?.length === 1 && edit.actions[0].action === 'ACTION_SET_PLAYLIST_VIDEO_ORDER') {
            orders.push(directionOf(selected[0].title));
          }
        }
        if (!node.playlistVideoRenderer) Object.values(node).forEach(inspect);
      }
      inspect(data.contents);
      if (lists.length !== 1 || orders.length !== 1 || !orders[0]) return '';
      const ids = lists[0].contents?.map(row => row.playlistVideoRenderer?.videoId).filter(Boolean);
      const rows = WLReader.rows();
      return ids?.length && ids.every((id, i) => rows[i] && WLReader.videoId(rows[i]) === id) ? orders[0] : '';
    }
    return '';
  }

  function current() {
    if (!onWatchLater()) return '';
    try {
      const matches = controls();
      if (matches.length > 1) return '';
      const order = matches.length ? uiOrder(matches[0]) : null;
      // Newer layouts put the active order in a chip beside All / Videos /
      // Shorts and keep a second, hidden copy of the old menu.
      const chips = [...document.querySelectorAll(
        'ytd-browse[page-subtype="playlist"] ytd-item-section-renderer > #header chip-bar-view-model button[role="combobox"]'
      )].filter(el => el.isConnected && visible(el));
      if (chips.length) {
        if (chips.length !== 1) return '';
        const direction = directionOf(chips[0].innerText);
        return order === null || order === direction ? direction : '';
      }
      return order ?? initialOrder();
    } catch { return ''; }
  }

  let busy = false;
  async function apply(direction, shouldStop = () => false) {
    if (!['newest', 'oldest'].includes(direction)) return {ok: false, reason: 'Unknown sort direction.'};
    const fail = message => ({ok: false, reason: message +
      ' In the YouTube tab, choose Sort by → Date added (' + direction + ') if available, then refresh YT Cleanup.'});
    if (busy) return fail('A sort is already running.');
    let interrupted = false;
    const interrupt = e => { if (e.isTrusted) interrupted = true; };
    const stopped = () => interrupted || shouldStop() || !onWatchLater();
    busy = true;
    const inputs = ['pointerdown', 'keydown', 'click'];
    for (const type of inputs) document.addEventListener(type, interrupt, true);
    try {
      if (stopped()) return fail('Sorting stopped.');
      if (current() === direction) return {ok: true};
      const matches = controls();
      if (matches.length !== 1 || !enabled(matches[0].trigger)) return fail('Could not identify the Watch Later sort menu.');
      const [{menu, trigger}] = matches;
      if (options(menu).some(visible)) return fail('A YouTube sort menu is already open.');
      trigger.scrollIntoView({block: 'center', behavior: 'instant'});
      if (stopped() || !visible(trigger) || !menu.contains(trigger)) return fail('The YouTube page changed.');
      invalidate();
      trigger.click();
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        await wait(120);
        const active = controls();
        if (stopped() || active.length !== 1 || active[0].trigger !== trigger || active[0].menu !== menu) {
          return fail('The YouTube page changed.');
        }
        const items = options(menu).filter(visible).filter(el => readOption(el) === direction);
        if (!items.length) continue;
        if (items.length !== 1 || !enabled(items[0])) return fail('No unambiguous date-added option.');
        const before = WLReader.rows();
        const ids = before.map(WLReader.videoId);
        if (!before.length || stopped()) return fail('The playlist is unavailable.');
        items[0].click();
        const until = Date.now() + 10000;
        let stableSince = null;
        let previous = '';
        while (!stopped() && Date.now() < until) {
          await wait(200);
          if (stopped()) break;
          const rows = WLReader.rows();
          const order = rows.map(WLReader.videoId);
          const refreshed = before.length === 1 || rows.some((row, i) => row !== before[i] || order[i] !== ids[i]);
          const ready = refreshed && order.some(Boolean) && current() === direction;
          const signature = order.join(',');
          if (!ready || signature !== previous) stableSince = null;
          previous = signature;
          if (ready) {
            stableSince ??= Date.now();
            if (Date.now() - stableSince >= 600) return {ok: true};
          }
        }
        return fail('YouTube did not confirm the new playlist order.');
      }
      return fail('Could not find the requested date-added option.');
    } catch {
      return fail('Could not verify the Watch Later sort menu.');
    } finally {
      busy = false;
      for (const type of inputs) document.removeEventListener(type, interrupt, true);
    }
  }

  globalThis.WLSort = {current, apply};
})();
