// Runs in Chrome's isolated content-script world. Use only YouTube's own
// visible controls. A missing label, ambiguous target or timeout is never
// grounds for guessing a menu position or retrying a destructive click.
(() => {
  'use strict';

  const fail = (reason, fatal = true) => ({ ok: false, reason, fatal });
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const normalize = text => (text ?? '').normalize('NFKC').toLowerCase()
    .replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069"'„“”«»「」\[\]]/gu, '');
  const removeLabels = new Set([
    'Remove from Watch later', 'Aus Später ansehen entfernen',
    'Quitar de Ver más tarde', 'Supprimer de À regarder plus tard',
    'Rimuovi da Guarda più tardi', 'Remover de Assistir mais tarde',
    '後で見るから削除', '从稍后观看中移除', '從稍後觀看中移除',
    'Fjern fra Se senere', 'Verwijderen uit Later bekijken',
  ].map(normalize));

  const popupSelector = [
    'ytd-menu-popup-renderer', 'tp-yt-iron-dropdown',
    'ytd-popup-container [role="menu"]', 'yt-sheet-view-model',
  ].join(',');
  const itemSelector = [
    'tp-yt-paper-item', 'ytd-menu-service-item-renderer', 'yt-list-item-view-model',
    '[role="menuitem"]', '[role="option"]',
  ].join(',');

  function onWatchLater() {
    const url = new URL(location.href);
    const lists = url.searchParams.getAll('list');
    return url.origin === 'https://www.youtube.com' && /^\/playlist\/?$/.test(url.pathname)
      && lists.length === 1 && lists[0] === 'WL';
  }

  function visible(el) {
    return el.isConnected && !el.closest('[hidden],[inert],[aria-hidden="true"]')
      && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
  }

  function findTrigger(row) {
    // The quick-delete button and the ellipsis can BOTH be dropdown-trigger
    // elements containing button#button. Never click a generic #menu button.
    for (const selector of [
      'button[aria-label="Action menu" i], button[aria-label="More actions" i], button[aria-label="More options" i]',
      '#menu button[aria-haspopup="menu"], ytd-menu-renderer button[aria-haspopup="menu"],' +
        'yt-icon-button#button.dropdown-trigger button, .yt-lockup-metadata-view-model__menu-button button,' +
        '.ytLockupMetadataViewModelMenuButton button, .yt-lockup-metadata-view-model-wiz__menu-button button',
    ]) {
      const matches = [...row.querySelectorAll(selector)].filter(el =>
        visible(el) && !el.closest('#yt-quick-delete-btn, [disabled], [aria-disabled="true"]') &&
        !/remove|delete|trash/i.test(el.getAttribute('aria-label') || el.getAttribute('title') || ''));
      if (matches.length) return matches;
    }
    return [];
  }

  function openItems() {
    // Older menus nest tp-yt-paper-item inside the service renderer.
    // Only consider the innermost control, once, even in nested popups.
    const items = new Set();
    for (const popup of document.querySelectorAll(popupSelector)) {
      for (const el of popup.querySelectorAll(itemSelector)) {
        if (!el.querySelector(itemSelector) && visible(el)) items.add(el);
      }
    }
    return [...items];
  }

  function isRemoveAction(el) {
    if (el.closest('[disabled],[aria-disabled="true"]')) return false;
    const label = el.querySelector('yt-formatted-string, .yt-list-item-view-model__title, .ytListItemViewModelTitle') || el;
    // The English title can be two adjacent spans ("Remove from " and
    // "Watch later"). Match the complete title, never either span alone.
    const labels = [label.innerText ?? label.textContent, el.getAttribute('aria-label')].map(normalize).filter(Boolean);
    return labels.length > 0 && labels.every(text => removeLabels.has(text));
  }

  // YouTube positions the menu on a render frame and can close it on scroll.
  // Let the row finish scrolling before opening its menu. Never open an
  // action menu in a background tab or click a cached hidden popup.
  async function settle() {
    if (typeof requestAnimationFrame !== 'function') return;
    await Promise.race([
      new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      wait(300)
    ]);
  }

  const inactive = 'YouTube was hidden. Keep its tab visible during removal, then refresh YT Cleanup.';
  const matchesId = (row, id) => WLReader.videoId(row) === id;

  async function confirmRemoval(row, id, count) {
    // Once clicked, finish checking even if the user presses Stop. A transient
    // redraw, the whole list disappearing or a replacement row is inconclusive.
    const deadline = Date.now() + 9000;
    let absentSince = null;
    while (onWatchLater() && Date.now() < deadline) {
      if (!row.isConnected || !matchesId(row, id)) {
        const rows = WLReader.rows();
        if (rows.length === count - 1 && !rows.some(other => matchesId(other, id))) {
          absentSince ??= Date.now();
          if (Date.now() - absentSince >= 350) return { ok: true };
        } else {
          absentSince = null;
        }
      } else {
        absentSince = null;
      }
      await wait(120);
    }
    return { ...fail('YouTube did not confirm the removal. Refresh to check your playlist.'), uncertain: true };
  }

  let busy = false;

  async function removeOne(id, shouldStop = () => false, fromPanel = () => false) {
    if (busy) return fail('Another removal is already in progress.');
    if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id)) return fail('Invalid video ID.', false);
    if (!onWatchLater()) return fail('The YouTube tab has left Watch Later.');
    if (shouldStop()) return fail('Stopped.');

    busy = true;
    let interrupted = false;
    const interrupt = event => { if (event.isTrusted && !fromPanel(event)) interrupted = true; };
    let leftTab = false;
    const visibility = () => { if (document.hidden) leftTab = true; };
    const inputs = ['pointerdown', 'keydown', 'click'];
    for (const input of inputs) document.addEventListener(input, interrupt, true);
    try {
      const showBy = Date.now() + 3000;
      while (document.hidden && !shouldStop() && Date.now() < showBy) await wait(75);
      if (document.hidden) return fail(inactive);
      document.addEventListener('visibilitychange', visibility);
      const matches = WLReader.rows().filter(row => matchesId(row, id));
      if (!matches.length) return fail('This video is no longer in the list.', false);
      if (matches.length !== 1) return fail('Skipped duplicate video ID.', false);
      const [row] = matches;
      row.scrollIntoView({ block: 'center', behavior: 'instant' });
      await settle();
      let trigger;
      const readyBy = Date.now() + 2400;
      while (!trigger) {
        if (shouldStop()) return fail('Stopped.');
        if (leftTab || document.hidden) return fail(inactive);
        if (interrupted || !onWatchLater() || !row.isConnected || !matchesId(row, id)) {
          return fail('The YouTube page changed. Refresh and try again.');
        }
        const candidates = findTrigger(row);
        if (candidates.length > 1) return fail('YouTube showed multiple action menus for this video. Refresh to try again.');
        if (candidates.length) trigger = candidates[0];
        else if (Date.now() >= readyBy) return fail('Could not find the three-dot menu for this video. Check the YouTube tab and refresh.');
        else await wait(120);
      }
      if (!row.contains(trigger)) return fail('The video menu changed. Refresh to try again.');
      if (openItems().length) return fail('Close the open YouTube menu and refresh.');

      trigger.click();
      // Give YouTube a turn to rebind a reused popup to this video.
      await wait(90);
      const deadline = Date.now() + 6000;
      let sawItems = false;
      while (true) {
        if (shouldStop()) return fail('Stopped.');
        if (leftTab || document.hidden) return fail(inactive);
        if (interrupted || !onWatchLater() || !trigger.isConnected || !row.contains(trigger)) {
          return fail('The YouTube page changed. Refresh and try again.');
        }
        const items = openItems();
        sawItems ||= items.length > 0;
        const actions = items.filter(isRemoveAction);
        if (actions.length > 1) return fail('YouTube showed multiple removal actions.');
        if (actions.length === 1) {
          const rows = WLReader.rows();
          const current = rows.filter(other => matchesId(other, id));
          if (current.length !== 1 || current[0] !== row) {
            return fail('The playlist changed while opening the menu. Refresh to continue.');
          }
          actions[0].click();
          return await confirmRemoval(row, id, rows.length);
        }
        if (Date.now() >= deadline) break;
        await wait(90);
      }
      return fail(sawItems
        ? 'YouTube opened the menu without a recognized “Remove from Watch later” action. No click was made for this video.'
        : 'The YouTube menu did not open. Check for overlays or other playlist extensions and refresh YT Cleanup.');
    } catch {
      return fail('Could not verify the YouTube page. Refresh before continuing.');
    } finally {
      for (const input of inputs) document.removeEventListener(input, interrupt, true);
      document.removeEventListener('visibilitychange', visibility);
      busy = false;
    }
  }

  globalThis.WLRemove = { removeOne };
})();
