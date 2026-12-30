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

  function ownerKey() {
    // Only use the playlist byline. A video's author is not the signed-in user.
    return channelPath(playlist().querySelector([
      "ytd-playlist-header-renderer #owner-text a[href]",
      "ytd-playlist-sidebar-secondary-info-renderer ytd-channel-name a[href]",
      'yt-page-header-renderer yt-content-metadata-view-model a[href^="/@"]',
      'yt-page-header-renderer yt-content-metadata-view-model a[href^="/channel/"]'
    ].join(",")));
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
    const unavailable = !id || row.hasAttribute("is-unplayable") ||
      /^\[?(private|deleted|unavailable) video\]?$/i.test(title);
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

  function readAll() {
    return rows().map(readRow);
  }

  function pageState(root = playlist()) {
    const signIn = document.querySelector(
      'ytd-masthead a[href*="accounts.google.com/ServiceLogin"], ytd-masthead a[href*="/signin"], ' +
      'ytd-background-promo-renderer a[href*="accounts.google.com"]'
    );
    const signedOut = !!signIn && !signIn.closest("[hidden]");
    const header = root.querySelector(
      "yt-page-header-renderer yt-content-metadata-view-model, ytd-playlist-header-renderer #stats, " +
      "ytd-playlist-sidebar-primary-info-renderer #stats, ytd-playlist-byline-renderer"
    );
    // Metadata spans may be adjacent without whitespace between values.
    const stats = clean(header && [...header.childNodes].map(node => node.textContent).join(" "));
    const count = stats.match(/\b(no|\d{1,3}(?:[, ]\d{3})+|\d+) videos?\b/i)?.[1];
    const expected = count ? Number(count.replace(/\D/g, "")) : null;
    const message = clean(root.querySelector(
      "ytd-message-renderer, ytd-background-promo-renderer, ytd-playlist-video-list-renderer #empty"
    )?.textContent);
    const empty = expected === 0 || /\b(no videos|playlist (?:is empty|has no videos)|haven.t added any videos)\b/i.test(message);
    const alert = root.querySelector('#alerts ytd-alert-with-button-renderer #text, #alerts ytd-alert-renderer #text');
    const hidesUnavailable = !!alert && !alert.closest('[hidden],[aria-hidden="true"]') &&
      /^unavailable videos are hidden[.!]?$/i.test(labelText(alert));
    return { signedOut, empty, expected, hidesUnavailable };
  }

  async function loadAll({ onProgress = () => {}, shouldStop = () => false } = {}) {
    const start = Date.now();
    let changed = start;
    let lastCount = 0;
    let previousTarget;
    let lastScroll = 0;
    const fail = reason => ({ items: [], complete: false, reason });

    while (true) {
      if (shouldStop()) return fail("Loading stopped.");
      if (!watchLater()) return fail("The YouTube tab left Watch Later. Refresh to reconnect.");

      const root = playlist();
      const entries = rows(root);
      const { signedOut, empty, expected, hidesUnavailable } = pageState(root);
      const now = Date.now();
      if (signedOut && !entries.length && now - start >= 1000) {
        return fail("Sign in to YouTube in this Chrome profile, then refresh.");
      }
      if (entries.length !== lastCount) {
        changed = now;
        lastCount = entries.length;
        onProgress(lastCount);
      }

      if (!entries.length) {
        if (empty && now - changed >= 1500) return { items: [], complete: true, reason: "" };
        if (now - changed >= 20000) return fail("Could not read Watch Later. Check the YouTube tab, then refresh.");
      } else {
        const last = entries.at(-1);
        const scope = last.closest(`${listSelector}, ytd-item-section-renderer, yt-item-section-renderer`) || root;
        const continuation = scope.querySelector(
          "ytd-continuation-item-renderer:not([hidden]), yt-continuation-item-renderer:not([hidden]), yt-continuation-item-view-model:not([hidden])"
        );
        const target = continuation || last;
        // Background tabs can have throttled timers. Always request a scroll
        // before checking for a stall and measure elapsed time between batches.
        if (target !== previousTarget || now - lastScroll >= 2500) {
          target.scrollIntoView({ block: "center", behavior: "instant" });
          lastScroll = now;
          previousTarget = target;
        }
        const stalled = now - changed;
        const missing = expected !== null && expected > entries.length;
        if (!continuation && !missing && stalled >= 2000) {
          return { items: entries.map(readRow), complete: true, reason: "" };
        }
        // A finished list can be shorter than its header. Require YouTube's
        // explicit notice as well as a stable end with no more pages pending.
        if (missing && hidesUnavailable && !continuation && stalled >= 5000) {
          return { items: entries.map(readRow), complete: true, reason: "", hiddenCount: expected - entries.length };
        }
        if (stalled >= (continuation ? 15000 : 5000) || now - start >= 300000) {
          const reason = missing ? `YouTube shows ${entries.length} of ${expected} videos. Some may be hidden. `
            : "YouTube stopped loading videos. ";
          return { items: entries.map(readRow), complete: false, reason: reason + "Scroll to the end of the playlist in the YouTube tab, then check again here." };
        }
      }
      await new Promise(resolve => setTimeout(resolve, 400));
    }
  }

  globalThis.WLReader = { rows, videoId, readRow, readAll, pageState, loadAll, ownerKey };
})();
