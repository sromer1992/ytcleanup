// Runs in Chrome's isolated content-script world. Use only YouTube's own
// visible controls. A missing label, ambiguous target or timeout is never
// grounds for guessing a menu position or retrying a destructive click.
(() => {
  'use strict';

  const fail = (reason, fatal = true) => ({ ok: false, reason, fatal });
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const normalize = text => (text ?? '').normalize('NFKC').toLowerCase()
    .replace(/[\s\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069"'‘’„“”«»「」\[\]]/gu, '');
  const removeLabels = new Set([
    'Remove from Watch later', 'Aus Später ansehen entfernen',
    'Quitar de Ver más tarde', 'Supprimer de À regarder plus tard',
    'Rimuovi da Guarda più tardi', 'Remover de Assistir mais tarde',
    '後で見るから削除', '从稍后观看中移除', '從稍後觀看中移除',
    'Fjern fra Se senere', 'Verwijderen uit Later bekijken',
    'Remover de Ver mais tarde', 'Remover de Assistir depois',
    'Supprimer de Regarder plus tard', 'Retirer de À regarder plus tard',
    'Quitar de Ver luego', 'Eliminar de Ver más tarde', '나중에 볼 동영상에서 삭제',
    '나중에 볼 동영상에서 제거', 'Удалить из Смотреть позже', 'Usuń z Do obejrzenia',
    'Daha sonra izle listesinden kaldır', 'Daha sonra izle oynatma listesinden kaldır',
    'إزالة من المشاهدة لاحقًا', 'إزالة من المشاهدة لاحقا', 'إزالة من قائمة المشاهدة لاحقًا',
    'बाद में देखें से हटाएं', 'बाद में देखें से हटाएँ',
  ].map(normalize));
  const menuLabels = [
    'Action menu', 'More actions', 'More options', 'Aktionsmenü', 'Weitere Aktionen',
    'Menú de acciones', 'Más acciones', 'Menu des actions', "Menu d'actions", 'Altre azioni',
    'Menu de ações', 'Mais ações', 'Actiemenu', 'その他の操作', '操作メニュー', '操作菜单',
    '動作選單', '작업 메뉴', '추가 작업', 'Меню действий', 'Другие действия',
    'Menu działań', 'Więcej opcji', 'İşlem menüsü', 'Diğer işlemler', 'قائمة الإجراءات', 'कार्रवाई मेन्यू',
  ];
  const menuSelector = menuLabels.map(label => 'button[aria-label="' + label + '" i]').join(',');
  const destructive = /remove|delet|trash|entfernen|löschen|quitar|eliminar|supprimer|retirer|rimuovi|remover|excluir|verwijder|fjern|削除|移除|删除|刪除|삭제|제거|удал|usuń|kaldır|sil\b|إزالة|حذف|हटा/iu;

  const popupSelector = [
    'ytd-menu-popup-renderer', 'tp-yt-iron-dropdown',
    'ytd-popup-container [role="menu"]', 'yt-sheet-view-model',
  ].join(',');
  const itemSelector = [
    'tp-yt-paper-item', 'ytd-menu-service-item-renderer', 'yt-list-item-view-model',
    '[role="menuitem"]', '[role="option"]',
  ].join(',');

  function visible(el) {
    return el.isConnected && !el.closest('[hidden],[inert],[aria-hidden="true"]')
      && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
  }

  function findTrigger(row) {
    // The quick-delete button and the ellipsis can BOTH be dropdown-trigger
    // elements containing button#button. Never click a generic #menu button.
    for (const selector of [
      menuSelector,
      '#menu button[aria-haspopup="menu"], ytd-menu-renderer button[aria-haspopup="menu"],' +
        'yt-icon-button#button.dropdown-trigger button, .yt-lockup-metadata-view-model__menu-button button,' +
        '.ytLockupMetadataViewModelMenuButton button, .yt-lockup-metadata-view-model-wiz__menu-button button',
    ]) {
      const matches = [...row.querySelectorAll(selector)].filter(el =>
        visible(el) && !el.closest('#yt-quick-delete-btn, [disabled], [aria-disabled="true"]') &&
        ![el.getAttribute('aria-label'), el.getAttribute('title')].some(value => destructive.test(value || '')));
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

  const inactive = 'YouTube was hidden. Keep its tab visible during removal.';
  const matchesId = (row, id) => WLReader.videoId(row) === id;

  async function confirmRemoval(row, id, survivors, list, sameOwner) {
    // Once clicked, finish checking even if the user presses Stop. A transient
    // redraw, the whole list disappearing or a replacement row is inconclusive.
    const deadline = Date.now() + 9000;
    let absentSince = null;
    while (WLReader.watchLater() && sameOwner() && Date.now() < deadline) {
      if (!row.isConnected || !matchesId(row, id)) {
        const rows = WLReader.rows();
        // A continuation can append rows while the menu action is pending.
        // Require all original survivors, in order, ahead of any new rows.
        // Unidentified placeholders cannot prove identity after a redraw.
        const stable = rows.length >= survivors.length && rows.every((other, index) => {
          const current = WLReader.videoId(other);
          const before = survivors[index];
          return current !== id && (!before || (before.id ? current === before.id : other === before.row));
        });
        const shapeConfirmed = survivors.length
          ? rows.length === survivors.length || !row.isConnected
          : !rows.length && (!list || list.isConnected || WLReader.pageState().empty);
        if (stable && shapeConfirmed) {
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
    return { ...fail('YouTube did not confirm the removal.'), uncertain: true };
  }

  let busy = false;

  async function removeOne(id, shouldStop = () => false, fromPanel = () => false) {
    if (busy) return fail('Another removal is already in progress.');
    if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id)) return fail('Invalid video ID.', false);
    if (!WLReader.watchLater()) return fail('The YouTube tab has left Watch Later.');
    if (shouldStop()) return fail('Stopped.');

    busy = true;
    let interrupted = false;
    let opened = false;
    const interrupt = event => {
      if (event.isTrusted && !fromPanel(event) && !(event.type === 'keydown' && event.key === 'Tab')) interrupted = true;
    };
    let leftTab = false;
    const visibility = () => { if (document.hidden) leftTab = true; };
    const inputs = ['pointerdown', 'keydown', 'click'];
    for (const input of inputs) document.addEventListener(input, interrupt, true);
    try {
      const owner = WLReader.ownerKey();
      const sameOwner = () => !!owner && WLReader.ownerKey() === owner;
      if (!owner) return fail('Cannot verify the Watch Later owner. Check the YouTube account.');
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
        if (interrupted || !WLReader.watchLater() || !sameOwner() || !row.isConnected || !matchesId(row, id)) {
          return fail('The YouTube page changed.');
        }
        const candidates = findTrigger(row);
        if (candidates.length > 1) return fail('YouTube showed multiple action menus for this video.');
        if (candidates.length) trigger = candidates[0];
        else if (Date.now() >= readyBy) return fail('Could not find the three-dot menu for this video.');
        else await wait(120);
      }
      if (!row.contains(trigger)) return fail('The video menu changed.');
      if (openItems().length) return fail('Another YouTube menu was open.');

      opened = true;
      trigger.click();
      // Give YouTube a turn to rebind a reused popup to this video.
      await wait(90);
      const deadline = Date.now() + 6000;
      let sawItems = false;
      while (true) {
        if (shouldStop()) return fail('Stopped.');
        if (leftTab || document.hidden) return fail(inactive);
        if (interrupted || !WLReader.watchLater() || !sameOwner() || !trigger.isConnected || !row.contains(trigger)) {
          return fail('The YouTube page changed.');
        }
        const items = openItems();
        sawItems ||= items.length > 0;
        const actions = items.filter(isRemoveAction);
        if (actions.length > 1) return fail('YouTube showed multiple removal actions.');
        if (actions.length === 1) {
          const rows = WLReader.rows();
          const snapshot = rows.map(other => ({ row:other, id:WLReader.videoId(other) }));
          const current = snapshot.filter(other => other.id === id);
          if (current.length !== 1 || current[0].row !== row) {
            return fail('The playlist changed while opening the menu.');
          }
          const survivors = snapshot.filter(other => other.row !== row);
          const list = row.closest?.('ytd-playlist-video-list-renderer, ytd-browse[page-subtype="playlist"]');
          opened = false;
          actions[0].click();
          return await confirmRemoval(row, id, survivors, list, sameOwner);
        }
        if (Date.now() >= deadline) break;
        await wait(90);
      }
      return fail(sawItems
        ? 'YouTube opened the menu without a recognized “Remove from Watch later” action. No click was made for this video.'
        : 'The YouTube menu did not open. Check for overlays or other playlist extensions.');
    } catch {
      return fail('Could not verify the YouTube page.');
    } finally {
      for (const input of inputs) document.removeEventListener(input, interrupt, true);
      document.removeEventListener('visibilitychange', visibility);
      busy = false;
      // Dismiss only a menu we opened. Never toggle the trigger a second
      // time or touch a popup after the user takes over or leaves the page.
      if (opened && !interrupted && !leftTab && WLReader.watchLater()) {
        try {
          const item = openItems()[0];
          if (item) item.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', code:'Escape', bubbles:true, composed:true}));
        } catch { /* A detached popup cannot be closed. */ }
      }
    }
  }

  globalThis.WLRemove = { removeOne };
})();
