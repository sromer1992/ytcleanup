// A foreground batch needs a reachable stop control on the playlist itself.
// The page receives no list of IDs or account information.
(() => {
  function create(total, onStop) {
    if (!Number.isSafeInteger(total) || total < 1) throw new Error('Invalid batch');
    const host = document.createElement('div');
    const shadow = host.attachShadow({mode:'open'});
    const styles = new CSSStyleSheet();
    styles.replaceSync(`
      :host { all:initial; position:fixed; z-index:2147483646; left:50%; bottom:22px;
        transform:translateX(-50%); width:max-content; max-width:calc(100vw - 32px);
        display:block; color-scheme:light; --bg:#fff; --text:#0f0f0f; --accent:#b6102c; --line:#0002; }
      :host-context(html[dark]) { color-scheme:dark; --bg:#212121; --text:#f1f1f1; --accent:#ff8989; --line:#fff2; }
      section { display:flex; flex-wrap:wrap; align-items:center; gap:12px; padding:12px 14px 12px 18px;
        border-radius:16px; border:1px solid var(--line); box-shadow:0 8px 36px #0003;
        background:var(--bg); color:var(--text); font:500 14px/1.45 Roboto,system-ui,sans-serif; }
      strong { display:block; font-size:13px; color:var(--accent); }
      progress { display:block; width:100%; height:4px; margin-top:5px; accent-color:#ff0033; }
      button { padding:10px 14px; font:600 14px Roboto,system-ui,sans-serif; color:var(--bg);
        background:var(--text); border:none; border-radius:20px; cursor:pointer; }
      button:hover { opacity:.85 } button:disabled { opacity:.65; cursor:default; }
      button:focus-visible { outline:2px solid var(--text); outline-offset:3px; }
    `);
    shadow.adoptedStyleSheets = [styles];
    const panel = document.createElement('section');
    panel.setAttribute('aria-label', 'YT Cleanup removal progress');
    const info = document.createElement('div');
    const brand = document.createElement('strong');
    brand.textContent = 'YT Cleanup';
    const status = document.createElement('span');
    status.setAttribute('role','status');
    const meter = document.createElement('progress');
    meter.setAttribute('aria-label', 'Video in progress');
    meter.max = total;
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.textContent = 'Stop after this video';
    let stopped = false;
    stop.onclick = event => {
      if (!event.isTrusted || stopped) return;
      stopped = true;
      stop.disabled = true;
      stop.textContent = 'Stopping…';
      onStop();
    };
    info.append(brand, status, meter);
    panel.append(info,stop);
    shadow.append(panel);
    document.body.append(host);
    // The playlist may have thousands of links before the panel in tab order.
    // Make the first plain Tab reach Stop. Subsequent Tab presses can leave it.
    function focusStop(event) {
      if (!event.isTrusted || event.key !== 'Tab' || event.altKey || event.metaKey || event.ctrlKey ||
          event.shiftKey || event.composedPath().includes(host) || stopped || !host.isConnected) return;
      event.preventDefault();
      event.stopPropagation();
      stop.focus({preventScroll:true});
      document.removeEventListener('keydown', focusStop, true);
    }
    document.addEventListener('keydown', focusStop, true);
    return {
      get stopped() { return stopped; },
      show(position) {
        if (!host.isConnected || !Number.isSafeInteger(position) || position < 1 || position > total) {
          throw new Error('Removal progress unavailable');
        }
        meter.value = position;
        status.textContent = 'Removing video ' + position.toLocaleString() + ' of ' + total.toLocaleString();
      },
      owns: event => event.composedPath().includes(host),
      close() {
        document.removeEventListener('keydown', focusStop, true);
        host.remove();
      }
    };
  }
  globalThis.WLBatch = {create};
})();
