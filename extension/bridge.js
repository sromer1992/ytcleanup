// Isolated content script. Only the extension's own manager can start a scan.
// A port belongs to one document and one scan. It never accepts a batch.
(() => {
  const isWatchLater = () => {
    const url = new URL(location.href);
    return url.origin === 'https://www.youtube.com' && url.pathname === '/playlist'
      && url.searchParams.getAll('list').join() === 'WL';
  };
  const fromManager = sender => sender?.id === chrome.runtime.id &&
    sender.url === chrome.runtime.getURL('manager.html');

  const documentKey = crypto.randomUUID();
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg === 'latergrid:probe' && fromManager(sender) && isWatchLater()) {
      respond({documentKey});
    }
  });
  let connected = false;
  chrome.runtime.onConnect.addListener(port => {
    if (connected || port.name !== documentKey || !fromManager(port.sender) || !isWatchLater()) {
      port.disconnect();
      return;
    }
    connected = true;
    let closed = false;
    let busy = false;
    let scannedOwner;
    let batch;
    const eligible = new Set();
    const shouldStop = () => closed || !isWatchLater();
    const send = data => { if (!closed) port.postMessage(data); };
    let lastTheme;
    function reportTheme() {
      if (shouldStop()) return close();
      const theme = document.documentElement.hasAttribute('dark') ? 'dark' : 'light';
      if (theme === lastTheme) return;
      lastTheme = theme;
      send({type:'theme', theme});
    }
    const themeObserver = new MutationObserver(reportTheme);
    function close() {
      if (closed) return;
      closed = true;
      connected = false;
      themeObserver.disconnect();
      batch?.close();
      document.removeEventListener('yt-navigate-finish', checkPage);
      window.removeEventListener('popstate', checkPage);
      port.disconnect();
    }
    function checkPage() { if (!isWatchLater()) close(); }
    document.addEventListener('yt-navigate-finish', checkPage);
    window.addEventListener('popstate', checkPage);
    port.onDisconnect.addListener(close);
    themeObserver.observe(document.documentElement, {attributes:true, attributeFilter:['dark']});
    reportTheme();
    port.onMessage.addListener(async msg => {
      if (shouldStop() || busy) return close();
      busy = true;
      try {
        if (msg.type === 'scan') {
          eligible.clear();
          if (msg.direction) {
            if (!['newest','oldest'].includes(msg.direction) || msg.owner !== WLReader.ownerKey()) return close();
            const order = await WLSort.apply(msg.direction, () => shouldStop() || WLReader.ownerKey() !== msg.owner);
            if (shouldStop()) return close();
            if (!order.ok) {
              send({type:'playlist', sortFailure:order.reason});
              return;
            }
          }
          const result = await WLReader.loadAll({
            shouldStop, onProgress: count => send({type: 'progress', count})
          });
          if (shouldStop()) return close();
          for (const item of result.items) {
            if (item.id && !item.unavailable) eligible.add(item.id);
          }
          scannedOwner = WLReader.ownerKey();
          send({type: 'playlist', ...result, owner: scannedOwner, nativeOrder: WLSort.current()});
        } else if (msg.type === 'batch-end') {
          batch?.close();
          batch = null;
        } else if (msg.type === 'remove' && eligible.has(msg.id)) {
          if (WLReader.ownerKey() !== scannedOwner) return close();
          if (!batch) batch = WLBatch.create(msg.total, () => send({type:'stop'}));
          else {
            // Pace long batches in the visible tab. The manager's timers can
            // be throttled while it is in the background.
            await new Promise(resolve => setTimeout(resolve, 400));
            if (shouldStop() || WLReader.ownerKey() !== scannedOwner) return close();
          }
          if (batch.stopped) {
            send({type:'removed', id:msg.id, ok:false, stopped:true});
            return;
          }
          batch.show(msg.position);
          const result = await WLRemove.removeOne(msg.id, () => shouldStop() || WLReader.ownerKey() !== scannedOwner,
            event => batch?.owns(event));
          if (result.ok) eligible.delete(msg.id);
          send({type: 'removed', id: msg.id, ...result});
        } else {
          close();
        }
      } catch {
        close();
      } finally {
        busy = false;
      }
    });
  });
})();
