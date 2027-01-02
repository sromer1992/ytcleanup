// Read only the signed-in playlist page. No history or credentials are requested.
(() => {
  "use strict";

  const playlistRoot = 'ytd-browse[page-subtype="playlist"]';
  const rowSelector = "ytd-playlist-video-renderer, yt-lockup-view-model";
  const listSelector = "ytd-playlist-video-list-renderer";
  const videoLink = 'a[href*="/watch?"], a[href*="/shorts/"], a[href*="/live/"]';
  const clean = text => (text || "").replace(/[\u200e\u200f]/g, "").replace(/\s+/g, " ").trim();

  function watchLater() {
    const url = new URL(location.href);
    const lists = url.searchParams.getAll("list");
    return url.origin === "https://www.youtube.com" && /^\/playlist\/?$/.test(url.pathname) &&
      lists.length === 1 && lists[0] === "WL";
  }

  function playlist() {
    // YouTube retains hidden pages when navigating between playlists.
    return document.querySelector(`${playlistRoot}:not([hidden])`) || document;
  }

  function linkFor(row) {
    const href = row.querySelector(videoLink)?.getAttribute("href");
    if (!href) return null;
    try {
      const url = new URL(href, "https://www.youtube.com");
      if (!["https://www.youtube.com", "https://youtube.com", "https://m.youtube.com"].includes(url.origin)) return null;
      if (url.searchParams.getAll("list").some(list => list !== "WL")) return null;
      if (url.searchParams.getAll("v").length > 1) return null;
      return url;
    } catch {
      return null;
    }
  }

  function videoId(row) {
    const url = linkFor(row);
    if (!url) return "";
    const id = url.pathname === "/watch" ? url.searchParams.get("v")
      : url.pathname.match(/^\/(?:shorts|live)\/([^/]+)\/?$/)?.[1];
    return /^[\w-]{11}$/.test(id) ? id : "";
  }

  function rows(root = playlist()) {
    // Recommended videos can have the very same row tags. Prefer the list
    // container, and require an explicit Watch Later link on layouts without it.
    const list = root.querySelector(`${listSelector}:not([hidden])`);
    const recommendations = new Map();
    return [...(list || root).querySelectorAll(rowSelector)].filter(row => {
      if (row.closest("[hidden]") || row.parentElement?.closest(rowSelector)) return false;
      if (list) return true;
      const section = row.closest("ytd-item-section-renderer, yt-item-section-renderer");
      if (section && !recommendations.has(section)) {
        recommendations.set(section, section.querySelector('[title-style*="RECOMMENDATIONS"]'));
      }
      return !recommendations.get(section) && linkFor(row)?.searchParams.get("list") === "WL";
    });
  }

  function progressOf(row) {
    const bar = row.querySelector([
      "ytd-thumbnail-overlay-resume-playback-renderer #progress",
      ".ytwThumbnailOverlayResumePlaybackRendererThumbnailOverlayResumePlaybackProgress",
      ".ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment",
      ".yt-thumbnail-overlay-progress-bar-view-model__watched-progress-bar-segment",
      "yt-thumbnail-overlay-progress-bar-view-model [role=progressbar]"
    ].join(","));
    if (!bar || bar.closest("[hidden]")) return null;
    // Never turn the absence of a marker (e.g. paused history) into a zero.
    const value = bar.style.width.match(/^([\d.]+)%$/)?.[1] ?? bar.getAttribute("aria-valuenow");
    if (value === null || !value.trim()) return null;
    const percent = Number(value);
    if (percent === 0 || percent === 100) return percent;
    // Only an exact 100% marker should put a video in the Watched selection.
    return percent > 0 && percent < 100 ? Math.min(99, Math.max(1, Math.round(percent))) : null;
  }

  function labelText(node) {
    if (!node || node.closest?.("[hidden]")) return "";
    // innerText itself falls back to textContent on a CSS-hidden node.
    if (node.isConnected && node.checkVisibility?.({ visibilityProperty: true }) === false &&
        getComputedStyle(node).display !== "contents") return "";
    return clean(node.innerText ?? node.textContent);
  }

  function durationOf(row) {
    const badges = row.querySelectorAll(
      "ytd-thumbnail-overlay-time-status-renderer, yt-thumbnail-overlay-time-status-renderer, " +
      "yt-thumbnail-badge-view-model, .ytBadgeShapeText, .yt-badge-shape__text, .ytwThumbnailOverlayTimeStatusRendererText"
    );
    const clock = /^(\d{1,3}(?::[0-5]\d){1,2})(?:\s*\1)*$/;
    const stored = new Set();
    for (const badge of badges) {
      // Some overlays contain both the old and new badge, or a second
      // accessibility label. Never parse a suffix of a string like 4:474:47.
      const labels = badge.querySelectorAll(
        "#text, span, .ytBadgeShapeText, .yt-badge-shape__text, .ytdThumbnailOverlayTimeStatusRendererText"
      );
      for (const label of [...labels, badge]) {
        const duration = labelText(label).match(clock);
        if (duration) return duration[1];
        // YouTube can hide the whole time overlay, including both copies
        // of its duration. Only use hidden labels if all timestamps agree.
        const fallback = clean(label.textContent).match(clock);
        if (fallback) stored.add(fallback[1]);
      }
    }
    return stored.size === 1 ? [...stored][0] : "";
  }

  function channelPath(link) {
    const href = link?.getAttribute?.("href");
    if (!href) return "";
    try {
      const url = new URL(href, "https://www.youtube.com");
      if (url.origin !== "https://www.youtube.com") return "";
      return url.pathname.match(/^\/(?:@[^/]+|(?:channel|user|c)\/[^/]+)/)?.[0] || "";
    } catch {
      return "";
    }
  }

  function signedOutOnPage() {
    const signIn = document.querySelector(
      'ytd-masthead a[href*="accounts.google.com/ServiceLogin"], ytd-masthead a[href*="/signin"], ' +
      'ytd-background-promo-renderer a[href*="accounts.google.com"]'
    );
    return !!signIn && !signIn.closest("[hidden]");
  }

  function ownerKey() {
    // Only use the playlist byline. A video's author is not the signed-in user.
    if (signedOutOnPage()) return "";
    const links = playlist().querySelectorAll([
      "ytd-playlist-header-renderer #owner-text a[href]",
      "ytd-playlist-sidebar-secondary-info-renderer ytd-channel-name a[href]",
      "yt-page-header-renderer yt-content-metadata-view-model a[href]"
    ].join(","));
    const owners = new Set();
    for (const link of links) {
      if (link.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
      const path = channelPath(link);
      if (path) owners.add(path);
    }
    return owners.size === 1 ? [...owners][0] : "";
  }

  // Match only complete placeholder titles and system notices. A translated
  // word like "private" inside an ordinary title must not hide a real video.
  const normalized = text => clean(text).normalize("NFKC").toLowerCase()
    .replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .replace(/^\[|\]$|[。.!।]+$/gu, "").trim();
  const placeholders = [
    /^(?:private|deleted|unavailable) video$/,
    /^(?:privates|gelöschtes|nicht verfügbares|verwijderde|privé|niet-beschikbare|privat|slettet|utilgængelig) video$/,
    /^(?:privévideo|video verwijderd|video niet beschikbaar|video er ikke tilgængelig)$/,
    /^(?:video|vidéo|vídeo) (?:privad[oa]|eliminad[oa]|no disponible|privée|supprimée|indisponible|privato|eliminato|rimosso|non disponibile|removido|excluído|indisponível)$/,
    /^(?:非公開動画|削除された動画|利用できない動画|私享视频|私人影片|已删除的视频|已刪除的影片|不公开的视频|无法观看的视频|無法播放的影片)$/,
    /^(?:비공개|삭제된|사용할 수 없는) 동영상$/,
    /^(?:видео (?:удалено|недоступно)|частное видео|удаленное видео|удалённое видео|видео с ограниченным доступом)$/,
    /^(?:film (?:prywatny|usunięty|niedostępny)|(?:gizli|özel|silinmiş|silinen|kullanılamayan) video)$/,
    /^(?:فيديو (?:خاص|محذوف|غير متاح)|تم حذف الفيديو|निजी वीडियो|हटाया गया वीडियो|वीडियो उपलब्ध नहीं है)$/
  ];
  const emptyMessages = new Set([
    "no videos", "this playlist is empty", "this playlist has no videos", "you haven't added any videos",
    "diese playlist ist leer", "keine videos", "esta lista de reproducción está vacía", "no hay vídeos",
    "cette playlist est vide", "cette liste de lecture est vide", "aucune vidéo", "questa playlist è vuota",
    "esta playlist está vazia", "esta lista de reprodução está vazia", "deze playlist is leeg",
    "deze afspeellijst is leeg", "denne playliste er tom", "ingen videoer",
    "この再生リストは空です", "この再生リストには動画がありません", "此播放列表为空", "這個播放清單是空的",
    "재생목록이 비어 있습니다", "в этом плейлисте нет видео", "плейлист пуст",
    "ta playlista jest pusta", "bu oynatma listesi boş", "قائمة التشغيل هذه فارغة", "यह प्लेलिस्ट खाली है"
  ]);
  const hiddenNotices = new Set([
    "unavailable videos are hidden", "nicht verfügbare videos sind ausgeblendet",
    "nicht verfügbare videos werden ausgeblendet", "nicht verfügbare videos werden nicht angezeigt",
    "los vídeos no disponibles están ocultos", "los vídeos no disponibles se han ocultado",
    "los videos no disponibles están ocultos", "se han ocultado los vídeos no disponibles",
    "les vidéos indisponibles sont masquées", "les vidéos non disponibles sont masquées",
    "i video non disponibili sono nascosti", "vídeos indisponíveis estão ocultos",
    "os vídeos indisponíveis estão ocultos", "niet-beschikbare video's zijn verborgen",
    "utilgængelige videoer er skjult", "utilgjengelige videoer er skjult",
    "利用できない動画は非表示になっています", "再生できない動画は非表示になっています",
    "已隐藏无法观看的视频", "无法观看的视频已隐藏", "已隱藏無法播放的影片",
    "사용할 수 없는 동영상은 숨겨졌습니다", "недоступные видео скрыты", "niedostępne filmy są ukryte",
    "kullanılamayan videolar gizlendi", "تم إخفاء الفيديوهات غير المتاحة", "जो वीडियो उपलब्ध नहीं हैं वे छिपे हुए हैं"
  ]);

  function videoCount(text) {
    // Consume the whole number before validating grouping. In particular,
    // never read the suffix of "1.000 Videos" or "1.2K videos" as a count.
    const stats = normalized(text).replace(/[٠-٩۰-۹०-९]/gu, digit =>
      String(digit.charCodeAt(0) - (digit >= "०" ? 0x966 : digit >= "۰" ? 0x6f0 : 0x660)));
    const count = stats.match(
      /(?<![\p{L}\p{N}.,٬])(\d(?:[\d.,٬'’ ]*\d)?)\s*(?:v[ií]d[eé]o(?:s|['’]s|er)?|filmy?|filmów|видео(?:записей)?|本の動画|個影片|部影片|个视频|部视频|개 동영상|فيديو(?:هات)?|مقاطع فيديو|वीडियो)(?![\p{L}\p{N}])/u
    )?.[1] ?? stats.match(/(?:動画|影片|视频|동영상)\s*(\d(?:[\d.,٬'’ ]*\d)?)\s*(?:本|部|個|个|개)/u)?.[1];
    if (!count) return /(?:^|\s)(?:no videos|keine videos|aucune vidéo|geen video's)(?:\s|$)/u.test(stats) ? 0 : null;
    if (!/^(?:\d+|\d{1,3}([.,٬'’ ])\d{3}(?:\1\d{3})*)$/.test(count)) return null;
    const value = Number(count.replace(/\D/g, ""));
    return Number.isSafeInteger(value) ? value : null;
  }

  function readRow(row, index = 0) {
    const id = videoId(row);
    const heading = row.querySelector(
      "#video-title, .yt-lockup-metadata-view-model__title, .ytLockupMetadataViewModelTitle, .yt-lockup-metadata-view-model-wiz__title"
    ) || row.querySelector("h3");
    const title = clean(heading?.getAttribute("title")) || clean(heading?.textContent);
    // The wrapper may include a tooltip repeating the name. Keep the name
    // from one link intact, including genuine repetitions such as "Duran Duran".
    const byline = row.querySelector("ytd-channel-name, #channel-name");
    const links = byline ? byline.querySelectorAll("a[href]") :
      row.querySelectorAll('a[href^="/@"], a[href^="/channel/"], a[href^="/user/"], a[href^="/c/"]');
    const author = [...links].find(link => labelText(link));
    const channel = labelText(author) || labelText(byline?.querySelector("#text, yt-formatted-string")) || labelText(byline);
    const channelId = channelPath(author || links[0] || byline);
    const normalizedTitle = normalized(title);
    const unavailable = !id || row.hasAttribute("is-unplayable") ||
      placeholders.some(pattern => pattern.test(normalizedTitle));
    return {
      id,
      title: title || (unavailable ? "Unavailable video" : `Video ${index + 1}`),
      channel,
      ...(channelId && {channelId}),
      duration: durationOf(row),
      progress: progressOf(row),
      unavailable,
      thumbnail: unavailable ? "" : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
    };
  }

  function pageState(root = playlist()) {
    const signedOut = signedOutOnPage();
    const header = root.querySelector(
      "yt-page-header-renderer yt-content-metadata-view-model, ytd-playlist-header-renderer #stats, " +
      "ytd-playlist-sidebar-primary-info-renderer #stats, ytd-playlist-byline-renderer"
    );
    // Metadata spans may be adjacent without whitespace between values.
    const stats = clean(header && [...header.childNodes].map(node => node.textContent).join(" "));
    const expected = videoCount(stats);
    const message = normalized(labelText(root.querySelector(
      "ytd-message-renderer, ytd-background-promo-renderer, ytd-playlist-video-list-renderer #empty"
    )));
    const empty = expected === 0 || (expected === null && (emptyMessages.has(message) ||
      /\b(no videos|playlist (?:is empty|has no videos)|haven.t added any videos)\b/i.test(message)));
    const alert = root.querySelector('#alerts ytd-alert-with-button-renderer #text, #alerts ytd-alert-renderer #text');
    const hidesUnavailable = !!alert && !alert.closest('[hidden],[aria-hidden="true"]') &&
      hiddenNotices.has(normalized(labelText(alert)));
    return { signedOut, empty, expected, hidesUnavailable };
  }

  function nextPage(last, root) {
    const list = last.closest(listSelector);
    const section = last.closest("ytd-item-section-renderer, yt-item-section-renderer");
    const selector = "ytd-continuation-item-renderer:not([hidden]), yt-continuation-item-renderer:not([hidden]), yt-continuation-item-view-model:not([hidden])";
    // Some layouts put the next page on the surrounding section. Empty
    // #continuations containers persist at the end and are not loading signals.
    const next = (list || section || root).querySelector(selector) ||
      (list && section?.querySelector(`:scope > #continuations :is(${selector})`));
    return next?.closest?.("[hidden]") ? null : next;
  }

  async function loadAll({ onProgress = () => {}, onStall = () => {}, shouldStop = () => false } = {}) {
    const start = Date.now();
    let changed = start;
    let lastCount = 0;
    let waitingForRows = false;
    let previousTarget;
    let nextRetry = 0;
    let backedUp = false;
    let attempts = 0;
    let lastAttempt = 0;
    let requestedVisibility = false;
    const fail = reason => ({ items: [], complete: false, reason });

    while (true) {
      if (shouldStop()) return fail("Loading stopped.");
      if (!watchLater()) return fail("The YouTube tab left Watch Later. Refresh to reconnect.");

      const root = playlist();
      const entries = rows(root);
      const { signedOut, empty, expected, hidesUnavailable } = pageState(root);
      const now = Date.now();
      if (signedOut && now - start >= 1000) {
        return fail("Sign in to YouTube in this Chrome profile, then refresh.");
      }
      if (entries.length !== lastCount) {
        changed = now;
        lastCount = entries.length;
        waitingForRows = false;
        previousTarget = null;
        backedUp = false;
        attempts = 0;
        nextRetry = now + 1600;
        onProgress(lastCount);
      }

      if (!entries.length) {
        if (empty && now - changed >= 1500) return { items: [], complete: true, reason: "", verifiedTotal: expected === 0 };
        if (now - changed >= 20000) return fail("Could not read Watch Later. Check the YouTube tab, then refresh.");
      } else {
        const last = entries.at(-1);
        const continuation = nextPage(last, root);
        const target = continuation && continuation.getClientRects?.().length !== 0 ? continuation : last;
        // YouTube may detach the spinner before the next rows arrive.
        if (continuation) waitingForRows = true;
        const stalled = now - changed;
        const missing = expected !== null && expected > entries.length;
        const pending = continuation || (waitingForRows && (expected === null || missing));
        const uncertain = pending || missing || expected === null;
        // Recentring an already visible target does not trigger another
        // intersection. Leave the bottom for one tick, then re-enter it. Use
        // playlist rows so this works inside a nested scroll area too.
        if (uncertain && !backedUp && attempts < 4 && now >= nextRetry) {
          if (!requestedVisibility && document.hidden && (pending || missing) && attempts >= 1) {
            requestedVisibility = true;
            onStall();
          }
          entries[Math.max(0, entries.length - 16)].scrollIntoView({ block: "start", behavior: "instant" });
          backedUp = true;
        } else if (backedUp || previousTarget !== target) {
          target.scrollIntoView({ block: "center", behavior: "instant" });
          previousTarget = target;
          if (backedUp) {
            attempts++;
            lastAttempt = now;
            nextRetry = now + 2400;
            backedUp = false;
          }
        }
        // Throttled timers may skip several seconds. Count actual attempts
        // and give YouTube time to append rows after the last downward scroll.
        const settled = !uncertain || (!backedUp && attempts >= 2 && now - lastAttempt >= 1200);
        if (!pending && !missing && settled && stalled >= (expected === null ? 6000 : 2000)) {
          return { items: entries.map(readRow), complete: true, reason: "", verifiedTotal: expected === entries.length };
        }
        if (missing && hidesUnavailable && !pending && settled && stalled >= 8000) {
          return { items: entries.map(readRow), complete: true, reason: "", hiddenCount: expected - entries.length };
        }
        if ((settled && stalled >= (pending ? 22000 : 16000)) || now - start >= 300000) {
          const reason = missing ? `YouTube loaded ${entries.length} of ${expected} videos. `
            : "YouTube stopped loading videos. ";
          return { items: entries.map(readRow), complete: false, reason: reason + "Check the YouTube tab, then choose Check again to continue loading." };
        }
      }
      await new Promise(resolve => setTimeout(resolve, 400));
    }
  }

  globalThis.WLReader = { watchLater, rows, videoId, readRow, pageState, loadAll, ownerKey };
})();
