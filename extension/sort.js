// Only the Watch Later sort menu can change order. The initial document's
// selected setting is useful on layouts without a visible sort control.
(() => {
  'use strict';

  const menuSelector = 'yt-sort-filter-sub-menu-renderer, ytd-sort-filter-sub-menu-renderer';
  const chipSelector = 'ytd-browse[page-subtype="playlist"] ytd-item-section-renderer > #header chip-bar-view-model button[role="combobox"]';
  const popupSelector = 'ytd-popup-container [role="listbox"], ytd-popup-container [role="menu"], ytd-popup-container ytd-menu-popup-renderer, ytd-popup-container yt-sheet-view-model';
  const unrelated = 'ytd-comments, ytd-comments-header-renderer, ytd-playlist-video-renderer, yt-lockup-view-model';
  const triggerSelector = 'tp-yt-paper-button, paper-button, button, [role="button"]';
  const optionSelector = 'tp-yt-paper-item, paper-item, [role="option"], [role="menuitemradio"], [role="menuitem"], yt-list-item-view-model, a.yt-dropdown-menu';
  const selectedSelector = '[aria-selected="true"], [aria-checked="true"], .iron-selected, [selected]:not([selected="false"])';
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => el.isConnected && el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility === 'visible' && !el.closest('[hidden],[inert],[aria-hidden="true"]');
  const enabled = el => !el.closest('[disabled],[aria-disabled="true"]');
  const clean = text => (text || '').normalize('NFKC').replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu, '')
    .trim().replace(/\s+/g, ' ').replace(/\s*\(\s*/g, '(').replace(/\s*\)/g, ')').toLowerCase();
  // Match complete labels. "Newest", by itself, might mean *published*.
  const dates = new Map();
  const triggers = new Set();
  for (const [trigger, newest, oldest] of [
    ['Sort by', 'Date added (newest)', 'Date added (oldest)'],
    ['Sortieren nach', 'Hinzugefügt (neueste zuerst)', 'Hinzugefügt (älteste zuerst)'],
    ['Sortieren', 'Hinzugefügt (neueste)', 'Hinzugefügt (älteste)'],
    ['Ordenar por', 'Fecha de añadido (más recientes)', 'Fecha de añadido (más antiguos)'],
    ['Ordenar', 'Fecha en que se agregó (más recientes)', 'Fecha en que se agregó (más antiguos)'],
    ['Trier par', 'Date d’ajout (la plus récente)', 'Date d’ajout (la plus ancienne)'],
    ['Trier', "Date d'ajout (la plus récente)", "Date d'ajout (la plus ancienne)"],
    ['Ordina per', 'Data di aggiunta (più recenti)', 'Data di aggiunta (meno recenti)'],
    ['Classificar por', 'Data de adição (mais recentes)', 'Data de adição (mais antigos)'],
    ['Ordenar por', 'Data de adição (mais recente)', 'Data de adição (mais antiga)'],
    ['Sorteren op', 'Datum toegevoegd (nieuwste)', 'Datum toegevoegd (oudste)'],
    ['Sorter efter', 'Tilføjelsesdato (nyeste)', 'Tilføjelsesdato (ældste)'],
    ['並べ替え', '追加日（新しい順）', '追加日（古い順）'],
    ['排序依据', '添加日期（最新）', '添加日期（最早）'],
    ['排序依據', '新增日期（最新）', '新增日期（最舊）'],
    ['정렬 기준', '추가된 날짜(최신순)', '추가된 날짜(오래된순)'],
    ['Сортировать по', 'Дата добавления (сначала новые)', 'Дата добавления (сначала старые)'],
    ['Sortuj według', 'Data dodania (od najnowszych)', 'Data dodania (od najstarszych)'],
    ['Sıralama ölçütü', 'Eklenme tarihi (en yeni)', 'Eklenme tarihi (en eski)'],
    ['ترتيب حسب', 'تاريخ الإضافة (الأحدث)', 'تاريخ الإضافة (الأقدم)'],
    ['क्रम से लगाएं', 'जोड़ने की तारीख (सबसे नए)', 'जोड़ने की तारीख (सबसे पुराने)']
  ]) {
    triggers.add(clean(trigger));
    dates.set(clean(newest), 'newest');
    dates.set(clean(oldest), 'oldest');
  }
  for (const label of [
    'Sort', 'Manual', 'Most popular', 'Date published (newest)', 'Date published (oldest)',
    'Manuell', 'Manuel', 'Manuale', 'Handmatig', 'Manuelt', '手動', '手动', '手動排序', '수동',
    'Вручную', 'Ręcznie', 'يدوي', 'मैन्युअल'
  ]) {
    triggers.add(clean(label));
  }
  const directionOf = text => dates.get(clean(text)) || '';
  function triggerLabels(el) {
    return [el.textContent || el.innerText, el.getAttribute('aria-label')].map(clean).filter(Boolean);
  }

  function recognized(trigger) {
    const labels = triggerLabels(trigger);
    return labels.length && labels.every(text => dates.has(text) || triggers.has(text)) &&
      new Set(labels.map(directionOf).filter(Boolean)).size <= 1;
  }

  // Exclude comments, video menus and nested duplicate controls.
  function controls() {
    const found = [];
    for (const menu of document.querySelectorAll(menuSelector)) {
      if (!menu.closest('ytd-browse[page-subtype="playlist"]') ||
          menu.closest(unrelated)) continue;
      for (const trigger of menu.querySelectorAll(triggerSelector)) {
        if (trigger.querySelector(triggerSelector) || !visible(trigger) ||
            trigger.closest('tp-yt-paper-listbox, paper-listbox, [role="listbox"], [role="menu"]')) continue;
        if (recognized(trigger)) found.push({menu, trigger});
      }
    }
    for (const trigger of document.querySelectorAll(chipSelector)) {
      const menu = trigger.closest('chip-bar-view-model');
      if (menu && !trigger.closest(unrelated) && visible(trigger) && recognized(trigger)) {
        found.push({menu,trigger,chip:true});
      }
    }
    return found;
  }

  // A collapsed dropdown can retain its selected option.
  function options(menu) {
    return [...menu.querySelectorAll(optionSelector)].filter(el => !el.querySelector(optionSelector));
  }

  function readOption(item) {
    const labels = [item.textContent, item.getAttribute('aria-label')].map(clean).filter(Boolean);
    const direction = directionOf(labels[0]);
    return labels.every(text => directionOf(text) === direction) ? direction : '';
  }

  function popups() {
    const visibleMenus = [...document.querySelectorAll(popupSelector)].filter(visible);
    return visibleMenus.filter(el => !visibleMenus.some(other => el !== other && el.contains(other)));
  }

  function openedOptions({menu,trigger,chip}) {
    if (!chip) return options(menu).filter(visible);
    const controlsId = trigger.getAttribute('aria-controls');
    const ownsId = trigger.getAttribute('aria-owns');
    if (controlsId && ownsId && controlsId !== ownsId) return [];
    const link = controlsId || ownsId;
    if (link) {
      const list = document.getElementById(link);
      if (!list || list.closest(unrelated) || !visible(list) ||
          !list.matches('[role="listbox"],[role="menu"],yt-sheet-view-model,ytd-menu-popup-renderer')) return [];
      return options(list).filter(visible);
    }
    const nested = options(menu).filter(visible);
    if (nested.length) return nested;
    // Some YouTube versions render a detached sheet without aria-controls.
    // Only trust a single newly opened sheet with both date-added choices.
    const menus = popups();
    if (menus.length !== 1 || trigger.getAttribute('aria-expanded') !== 'true') return [];
    const items = options(menus[0]).filter(visible);
    const labels = items.map(readOption);
    return labels.includes('newest') && labels.includes('oldest') ? items : [];
  }

  function uiOrder({menu, trigger}) {
    const chosen = options(menu).filter(el => menu.contains(el.closest(selectedSelector)));
    const labels = triggerLabels(trigger).map(directionOf).filter(Boolean);
    if (chosen.length) labels.push(...chosen.map(readOption));
    if (!labels.length) return null;
    return chosen.length <= 1 && labels.every(label => label === labels[0]) ? labels[0] : '';
  }

  // Parse JSON, never execute anything. Require one explicit Watch Later
  // ordering selection paired with that playlist's matching initial rows.
  let initialValid = true;
  const parsed = new WeakMap();
  function invalidate() {
    initialValid = false;
    document.removeEventListener('yt-navigate-start', invalidate, true);
    document.removeEventListener('click', onMenuClick, true);
  }
  function onMenuClick(event) {
    if (event.target.closest?.(menuSelector + ', ' + chipSelector)) invalidate();
  }
  document.addEventListener('yt-navigate-start', invalidate, true);
  document.addEventListener('click', onMenuClick, true);

  function initialOrder() {
    if (!initialValid) return '';
    for (const script of document.querySelectorAll('script:not([src])')) {
      if (!parsed.has(script)) parsed.set(script, readInitial(script));
      const result = parsed.get(script);
      if (!result) continue;
      const {ids, order} = result;
      const rows = WLReader.rows();
      return ids?.length && ids.every((id, i) => rows[i] && WLReader.videoId(rows[i]) === id) ? order : '';
    }
    return '';
  }

  function readInitial(script) {
    const raw = script.textContent.trim();
    if (!/^(?:var\s+ytInitialData|window\[(["'])ytInitialData\1\])\s*=/.test(raw)) return null;
    let data;
    try {
      data = JSON.parse(raw.slice(raw.indexOf('=') + 1).replace(/;$/, ''));
    } catch { return {}; }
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
      if (!node.playlistVideoRenderer && !node.lockupViewModel) Object.values(node).forEach(inspect);
    }
    inspect(data.contents);
    if (lists.length !== 1 || orders.length !== 1 || !orders[0]) return {};
    const ids = lists[0].contents?.map(row => row.playlistVideoRenderer?.videoId || row.lockupViewModel?.contentId).filter(Boolean);
    return {ids,order:orders[0]};
  }

  function current() {
    if (!WLReader.watchLater()) return '';
    try {
      const matches = controls();
      if (matches.length > 1) return '';
      return (matches.length ? uiOrder(matches[0]) : null) ?? initialOrder();
    } catch { return ''; }
  }

  async function settle() {
    // Background tabs may throttle requestAnimationFrame indefinitely.
    if (typeof requestAnimationFrame !== 'function') return;
    await Promise.race([wait(180),new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))]);
  }

  function closeOpened(control) {
    const {menu,trigger} = control;
    if (!visible(trigger) || !menu.contains(trigger) || !recognized(trigger)) return;
    const options = openedOptions(control);
    if (!options.length && trigger.getAttribute('aria-expanded') !== 'true') return;
    const target = options[0] || trigger;
    if (typeof KeyboardEvent === 'function') {
      target.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',code:'Escape',bubbles:true,cancelable:true}));
    }
    if (trigger.getAttribute('aria-expanded') === 'true' && visible(trigger) && enabled(trigger)) trigger.click();
  }

  let busy = false;
  async function apply(direction, shouldStop = () => false) {
    if (!['newest', 'oldest'].includes(direction)) return {ok: false, reason: 'Unknown sort direction.'};
    const fail = message => ({ok: false, reason: message +
      ' In the YouTube tab, choose Sort by → Date added (' + direction + ') if available, then refresh YT Cleanup.'});
    if (busy) return fail('A sort is already running.');
    let interrupted = false;
    const interrupt = e => { if (e.isTrusted) interrupted = true; };
    const owner = WLReader.ownerKey();
    const samePlaylist = () => owner && WLReader.watchLater() && owner === WLReader.ownerKey();
    const stopped = () => interrupted || shouldStop() || !samePlaylist();
    let opened;
    busy = true;
    const inputs = ['pointerdown', 'keydown', 'click'];
    for (const type of inputs) document.addEventListener(type, interrupt, true);
    try {
      if (stopped()) return fail('Sorting stopped.');
      if (current() === direction) return {ok: true};
      const matches = controls();
      if (matches.length !== 1 || !enabled(matches[0].trigger)) return fail('Could not identify the Watch Later sort menu.');
      const [control] = matches;
      const {menu, trigger} = control;
      if (trigger.getAttribute('aria-expanded') === 'true' || openedOptions(control).length || popups().length) {
        return fail('A YouTube menu is already open.');
      }
      trigger.scrollIntoView({block: 'center', behavior: 'instant'});
      await settle();
      const settled = controls();
      if (stopped() || settled.length !== 1 || settled[0].trigger !== trigger || settled[0].menu !== menu ||
          !enabled(trigger) || !menu.contains(trigger) || openedOptions(control).length || popups().length) {
        return fail('The YouTube page changed.');
      }
      invalidate();
      trigger.click();
      opened = control;
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        await wait(120);
        const active = controls();
        if (stopped() || active.length !== 1 || active[0].trigger !== trigger || active[0].menu !== menu) {
          return fail('The YouTube page changed.');
        }
        if (!enabled(trigger)) return fail('The sort menu is no longer available.');
        const items = openedOptions(control).filter(el => readOption(el) === direction);
        if (!items.length) continue;
        if (items.length !== 1 || !enabled(items[0])) return fail('No unambiguous date-added option.');
        const before = WLReader.rows();
        const ids = before.map(WLReader.videoId);
        if (!before.length || stopped()) return fail('The playlist is unavailable.');
        const item = items[0];
        item.click();
        const until = Date.now() + 10000;
        let stableSince = null;
        let previous = '';
        while (!stopped() && Date.now() < until) {
          await wait(200);
          if (stopped()) break;
          const rows = WLReader.rows();
          const order = rows.map(WLReader.videoId);
          const refreshed = before.length === 1 || rows.some((row, i) => row !== before[i] || order[i] !== ids[i]);
          // When a manual order already matches the requested date order,
          // YouTube may reuse all rows. Require independent acknowledgement
          // by the selected option and the trigger, never a label alone.
          const unchanged = !refreshed && order.length === ids.length && order.every(Boolean) &&
            item.isConnected && item.closest(selectedSelector) && readOption(item) === direction &&
            triggerLabels(trigger).map(directionOf).includes(direction) && !openedOptions(control).length;
          const ready = (refreshed || unchanged) && order.some(Boolean) && current() === direction;
          const signature = order.join(',');
          if (!ready || signature !== previous) stableSince = null;
          previous = signature;
          if (ready) {
            stableSince ??= Date.now();
            if (Date.now() - stableSince >= (unchanged ? 1500 : 600)) {
              opened = null;
              return {ok:true};
            }
          }
        }
        return fail('YouTube did not confirm the new playlist order.');
      }
      return fail('Could not find the requested date-added option.');
    } catch {
      return fail('Could not verify the Watch Later sort menu.');
    } finally {
      try {
        if (opened && samePlaylist()) closeOpened(opened);
      } catch { /* Page or popup disappeared. */ }
      busy = false;
      for (const type of inputs) document.removeEventListener(type, interrupt, true);
    }
  }

  globalThis.WLSort = {current, apply};
})();
