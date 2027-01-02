// Offline integration test. Local fixtures intercept ALL browser requests,
// including playlist navigations and thumbnails. No existing profile is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const python = require('./python.cjs');
const {chromium} = require('playwright');
const project = path.join(__dirname, '..');
const previews = path.join(project,'dist','previews');
if (process.env.PREVIEW) fs.mkdirSync(previews,{recursive:true});
const posters = require('./posters.cjs');
const progress = [42,0,100,76,0,100,33,0,83,100,0,21];
const times = ['18:42','12:06','24:31','9:15','1:02:39','16:02','28:46','11:51','15:28','8:32','22:30','17:09'];
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const videoId = n => 'test_' + String(n).padStart(6,'0');
const watchLater = 'https://www.youtube.com/playlist?list=WL';
const edit = 'https://www.youtube.com/youtubei/v1/browse/edit_playlist';
// Optional inert extraction. Only the allowlisted menu markup reaches the
// fixture. No saved scripts, video identities or other resources are used.
const dropdown = process.env.SAVED_PLAYLIST
  ? python(['-B',path.join(__dirname,'menu_fixture.py'),process.env.SAVED_PLAYLIST])
  : `<tp-yt-iron-dropdown aria-hidden="true" style="display:none">
      <ytd-menu-popup-renderer role="menu"><tp-yt-paper-listbox>
      <tp-yt-paper-item>Save to playlist</tp-yt-paper-item>
      <ytd-menu-service-item-renderer role="menuitem"><tp-yt-paper-item role="menuitem" aria-disabled="false">
      <div><yt-formatted-string class="title"><span>Remove from </span><span>Watch later</span></yt-formatted-string></div>
      </tp-yt-paper-item></ytd-menu-service-item-renderer>
      <tp-yt-paper-item>Remove from another playlist</tp-yt-paper-item>
      </tp-yt-paper-listbox></ytd-menu-popup-renderer>
    </tp-yt-iron-dropdown>`;

// CDP's fulfill() can skip webRequest. Use a disposable, loopback-only
// HTTPS origin for the mock POSTs to exercise the real Chrome event path.
async function localEndpoint() {
  const {private: key, cert} = await require('selfsigned').generate(
    [{name:'commonName',value:'localhost'}], {keySize:2048, algorithm:'sha256'});
  const server = https.createServer({key,cert}, (req, res) => {
    req.resume();
    if (req.method !== 'POST' || !req.url.startsWith(new URL(edit).pathname)) {
      res.destroy();
      return;
    }
    res.writeHead(req.url.includes('failed') ? 403 : 200, {'Content-Type':'application/json'});
    res.end('{}');
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  server.unref();
  return server;
}

function row(index) {
  const i = index % 12;
  const id = videoId(index);
  const {title,channel} = index === 594 ? {title:'Regression short',channel:'Example Studio'} : posters[i];
  const duration = index === 594 ? '4:47' : times[i];
  if (i % 2) {
    return `<yt-lockup-view-model data-video="${id}">
      <a class="ytLockupMetadataViewModelTitle" href="/watch?v=${id}&amp;list=WL">${escape(title)}</a>
      <a href="/@creator${i}">${escape(channel)}</a>
      <yt-thumbnail-badge-view-model>${times[i]}</yt-thumbnail-badge-view-model>
      ${progress[i] ? `<div class="ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment" style="width:${progress[i]}%"></div>` : ''}
      <div class="ytLockupMetadataViewModelMenuButton"><button onclick="showMenu(this)">More</button></div>
    </yt-lockup-view-model>`;
  }
  const marker = progress[i] ?
    `<ytd-thumbnail-overlay-resume-playback-renderer><div id="progress" style="width:${progress[i]}%"></div></ytd-thumbnail-overlay-resume-playback-renderer>` : '';
  return `<ytd-playlist-video-renderer data-video="${id}">
    <a id="video-title" href="/watch?v=${id}&amp;list=WL">${escape(title)}</a>
    <ytd-channel-name id="channel-name"><div id="container">
      <div id="text-container"><yt-formatted-string id="text"><a href="/@creator${index === 594 ? 'special' : i}">${escape(channel)}</a></yt-formatted-string></div>
      <tp-yt-paper-tooltip style="display:none">${escape(channel)}</tp-yt-paper-tooltip>
    </div></ytd-channel-name>
    <ytd-thumbnail-overlay-time-status-renderer><badge-shape><div class="ytBadgeShapeText">${duration}</div></badge-shape><div style="display:none"><span class="ytdThumbnailOverlayTimeStatusRendererText">${duration}</span></div></ytd-thumbnail-overlay-time-status-renderer>
    ${marker}
    <div id="menu"><ytd-menu-renderer>
      <yt-icon-button id="yt-quick-delete-btn" class="dropdown-trigger"><button id="button" onclick="console.error('WRONG QUICK DELETE')">Trash</button></yt-icon-button>
      <yt-icon-button id="button" class="dropdown-trigger"><button id="button" aria-label="Action menu" onclick="showMenu(this)">More</button></yt-icon-button>
    </ytd-menu-renderer></div>
  </ytd-playlist-video-renderer>`;
}

function fixture(ids, mode) {
  const pageSize = mode === 'stalled' ? 100 : 6;
  const pages = [];
  const batchSize = mode === 'stalled' ? pageSize : ids.length;
  for (let i = pageSize; i < ids.length; i += batchSize) {
    pages.push(ids.slice(i, i + batchSize).map(row).join(''));
  }
  const gap = mode === 'hidden' ? 23 : mode === 'partial' ? 1 : 0;
  const body = mode === 'signedOut' ? '<ytd-masthead><a href="/signin">Sign in</a></ytd-masthead>' :
    `<ytd-browse page-subtype="playlist">
      <ytd-playlist-header-renderer><div id="owner-text"><a href="/@fixture">Owner</a></div><div id="stats">${ids.length + gap} videos</div></ytd-playlist-header-renderer>
      ${mode==='hidden' ? `<div id="alerts"><ytd-alert-with-button-renderer><yt-formatted-string id="text">Unavailable videos are hidden</yt-formatted-string></ytd-alert-with-button-renderer></div>
        <ytd-item-section-renderer><div id="header"><chip-bar-view-model>
          <button role="combobox" onclick="console.error('UNNECESSARY SORT')">Date added (newest)</button>
        </chip-bar-view-model></div></ytd-item-section-renderer>` : ''}
      <yt-sort-filter-sub-menu-renderer id="sort-filter-menu" ${mode === 'hidden' ? 'hidden' : ''}><yt-dropdown-menu>
        <tp-yt-paper-button id="label" onclick="this.nextElementSibling.hidden = false">Sort by</tp-yt-paper-button>
        <tp-yt-paper-listbox hidden>
          <tp-yt-paper-item aria-selected="true">Manual</tp-yt-paper-item>
          <tp-yt-paper-item>Date published (newest)</tp-yt-paper-item>
          <tp-yt-paper-item>Date added (newest)</tp-yt-paper-item>
          <tp-yt-paper-item>Date added (oldest)</tp-yt-paper-item>
        </tp-yt-paper-listbox>
      </yt-dropdown-menu></yt-sort-filter-sub-menu-renderer>
      <ytd-playlist-video-list-renderer>${ids.slice(0,pageSize).map(row).join('')}
        ${ids.length > pageSize ? '<ytd-continuation-item-renderer>More</ytd-continuation-item-renderer>' : ''}
      </ytd-playlist-video-list-renderer>
      <div id="recommendations">${row(999)}</div>
    </ytd-browse>`;
  return `<!DOCTYPE html><html dark><meta charset="utf-8"><style>ytd-playlist-video-renderer,yt-lockup-view-model{display:block;height:180px}
      ${mode === 'stalled' ? 'ytd-playlist-video-list-renderer{display:block;max-height:530px;overflow-y:auto;overflow-anchor:none}' : ''}
      ytd-continuation-item-renderer{display:block;height:80px}
      ytd-menu-popup-renderer,yt-sheet-view-model{display:block;position:fixed;top:35px;left:40px}
      ytd-playlist-video-renderer:nth-child(3n) ytd-thumbnail-overlay-time-status-renderer {display:none}</style>
    ${body}
    <ytd-popup-container>${dropdown}</ytd-popup-container>
    <script>
      for (const option of document.querySelectorAll('#sort-filter-menu tp-yt-paper-listbox tp-yt-paper-item')) {
        option.onclick = () => {
          console.log('SORT:' + option.textContent);
          option.parentElement.querySelector('[aria-selected="true"]').removeAttribute('aria-selected');
          option.setAttribute('aria-selected','true');
          option.parentElement.hidden = true;
          const list = document.querySelector('ytd-playlist-video-list-renderer');
          list.append(...[...list.children].reverse());
        };
      }
      const more = document.querySelector('ytd-continuation-item-renderer');
      const pages = ${JSON.stringify(pages)};
      // Reuse the same sentinel. At 200 rows require a fresh crossing and
      // a visible document, simulating a stalled background continuation.
      window.stalls = 0;
      if (more) new IntersectionObserver(([entry], observer) => {
        if (!entry.isIntersecting) return;
        if (${mode === 'stalled'} && pages.length === 3 && (++window.stalls === 1 || document.hidden)) return;
        const html = pages.shift();
        if (!pages.length) observer.disconnect();
        setTimeout(() => {
          more.insertAdjacentHTML('beforebegin',html);
          if (!pages.length) more.remove();
        },100);
      }).observe(more);
      const popup = document.querySelector('ytd-popup-container tp-yt-iron-dropdown');
      let bound;
      popup.onclick = event => {
        const item = event.target.closest('tp-yt-paper-item');
        if (!bound || document.hidden || !item || item.textContent.trim().replace(/\\s+/g,' ')!=='Remove from Watch later' ||
            popup.getAttribute('aria-hidden') === 'true' || !item.getClientRects().length) {
          console.error('WRONG OR HIDDEN MENU ITEM');
          return;
        }
        console.log('REMOVE:' + bound.dataset.video);
        bound.remove();
        bound = null;
        popup.style.display = 'none';
        popup.setAttribute('aria-hidden','true');
      };
      // Model a scroll handler closing the menu and a render-dependent popup.
      let scrolling = false;
      document.addEventListener('scroll',()=>{scrolling=true; requestAnimationFrame(()=>{scrolling=false;});});
      function showMenu(button) {
        if (document.hidden) return console.error('HIDDEN PLAYLIST');
        const newer = button.closest('yt-lockup-view-model');
        if (!newer || ${mode === 'hidden'}) {
          requestAnimationFrame(()=>{
            if (scrolling || document.hidden) return;
            bound = button.closest('[data-video]');
            popup.style.display = 'block';
            popup.removeAttribute('aria-hidden');
          });
          return;
        }
        const menu = document.createElement('yt-sheet-view-model');
        menu.innerHTML = '<yt-list-item-view-model>Save to playlist</yt-list-item-view-model><yt-list-item-view-model><span class="ytListItemViewModelTitle">Remove from Watch Later</span></yt-list-item-view-model>';
        menu.firstElementChild.onclick = () => console.error('WRONG CLICK');
        menu.lastElementChild.onclick = () => {
          const target = button.closest('[data-video]');
          console.log('REMOVE:' + target.dataset.video);
          target.remove();
          menu.remove();
        };
        setTimeout(() => document.body.append(menu), 30);
      }
    </script>`;
}

(async () => {
  const server = await localEndpoint();
  const ctx = await chromium.launchPersistentContext('', {
    channel: process.env.CHROME_CHANNEL || 'chrome', headless: true, ignoreHTTPSErrors:true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging','--no-proxy-server','--disable-quic','--disable-lcd-text',
      '--host-resolver-rules=MAP www.youtube.com 127.0.0.1:' + server.address().port + ', MAP * ~NOTFOUND'],
    viewport: {width: 1440, height: 980}
  });
  const errors = [];
  const clicks = [];
  const sorts = [];
  const preview = process.argv.includes('--store-preview');
  let ids = Array.from({length: preview ? 8 : 12}, (_, i) => i);
  let mode = '';
  const listen = page => {
    // chrome.tabs.create can start navigation before CDP has attached the
    // route. In that case DNS is blocked, so repeat once with routing active.
    let retried = false;
    const ensureFixture = () => {
      if (!retried && page.url().startsWith('chrome-error:')) {
        retried = true;
        page.goto(watchLater).catch(e => errors.push(String(e)));
      }
    };
    page.on('framenavigated',ensureFixture);
    ensureFixture();
    page.on('console', message => {
      const text = message.text();
      if (text.startsWith('SORT:')) sorts.push(text.slice(5));
      if (text.startsWith('REMOVE:')) {
        const id = text.slice(7);
        clicks.push(id);
        ids = ids.filter(n => videoId(n) !== id);
      }
      if (message.type() === 'error') errors.push(text + ' ' + message.location().url);
    });
    page.on('pageerror', e => errors.push(String(e)));
  };
  ctx.on('page', listen);
  if (process.env.DEBUG_WL) {
    ctx.on('request',r=>console.log('request',r.url()));
    ctx.on('requestfailed',r=>console.log('failed',r.url(),r.failure()));
  }
  let ui;
  try {
    await ctx.route('**/*', async r => {
      const url = r.request().url();
      if (process.env.DEBUG_WL) console.log('route',url);
      if (url.startsWith('chrome-extension:')) return r.continue();
      if (url === watchLater) return r.fulfill({contentType:'text/html', body: fixture(ids, mode)});
      if (url.startsWith(edit)) return r.continue();
      if (url === 'https://www.youtube.com/') return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Mock YouTube</title>'});
      if (url.startsWith('https://i.ytimg.com/')) {
        const i = Number(url.match(/test_(\d+)/)[1]) % 12;
        return r.fulfill({contentType:'image/svg+xml', body: posters[i].svg});
      }
      return r.abort();
    });
    const cdp = await ctx.browser().newBrowserCDPSession();
    const packagePath = process.env.UNPACKED_DIR || path.join(project,'extension');
    const {id} = await cdp.send('Extensions.loadUnpacked',{path:path.resolve(packagePath)});
    let worker = ctx.serviceWorkers().find(w => w.url().includes(id)) ||
      await ctx.waitForEvent('serviceworker', w => w.url().includes(id));
    const feed = ctx.pages()[0];
    assert.ok(await worker.evaluate(()=>chrome.webRequest.onBeforeRequest.hasListeners() &&
      chrome.webRequest.onCompleted.hasListeners()));
    await feed.goto('https://www.youtube.com/');
    const sendEdit = (n,playlistId='WL',failed=false,remove=false) => feed.evaluate(async args => {
      const action = args.remove ? {action:'ACTION_REMOVE_VIDEO_BY_VIDEO_ID',removedVideoId:args.video} :
        {action:'ACTION_ADD_VIDEO',addedVideoId:args.video};
      await fetch(args.url, {method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({playlistId:args.playlistId, actions:[action]})});
    }, {url:edit+(failed?'?failed=1':'?prettyPrint=false'),video:videoId(n),playlistId,remove});
    if (process.env.COLD_START) {
      const pageCDP = await ctx.newCDPSession(feed);
      await pageCDP.send('ServiceWorker.enable');
      await worker.evaluate(()=>{self.testMarker='initial'});
      await pageCDP.send('ServiceWorker.stopAllWorkers');
      await new Promise(resolve=>setTimeout(resolve,500));
      await sendEdit(10);
      await new Promise(resolve=>setTimeout(resolve,500));
      worker = ctx.serviceWorkers().find(w => w.url().includes(id)) || worker;
      assert.equal(await Promise.race([
        worker.evaluate(()=>self.testMarker),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error('Worker did not resume')),4000))
      ]),undefined);
      console.log('PASS save event started a suspended worker');
    } else await sendEdit(10);
    await sendEdit(11,'PLother');
    await sendEdit(8,'WL',true);
    await sendEdit(9);
    await sendEdit(9,'WL',false,true);
    if (process.env.PROBE) console.log(JSON.stringify(await worker.evaluate(()=>[chrome.webRequest.onCompleted.hasListeners(),chrome.runtime.getManifest().version,typeof WLTracker])));
    const tracked = () => worker.evaluate(()=>chrome.storage.local.get(null));
    if (process.env.DEBUG_WL) console.log('Tracked',await tracked());
    const pageWait = ctx.waitForEvent('page', p => p.url().includes(id) || p.url() === 'about:blank');
    await worker.evaluate(() => openManager());
    ui = await pageWait;
    await ui.waitForURL('chrome-extension://' + id + '/manager.html');
    ui.setDefaultTimeout(12000);
    const $ = selector => ui.locator(selector);
    const waitForCards = n => ui.waitForFunction(n => document.querySelectorAll('article').length === n, n, {timeout:25000});
    async function setYouTubeTheme(theme) {
      const tab = ctx.pages().find(p => p.url() === watchLater);
      await tab.evaluate(dark => document.documentElement.toggleAttribute('dark', dark),theme === 'dark');
      await ui.waitForFunction(theme => document.documentElement.dataset.theme === theme,theme);
      await ui.mouse.move(1,1);
      assert.equal(await ui.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor),
        theme === 'dark' ? 'rgb(15, 15, 15)' : 'rgb(255, 255, 255)');
      assert.equal(await $('[data-filter=all]').evaluate(el=>getComputedStyle(el).backgroundColor),
        theme === 'dark' ? 'rgb(241, 241, 241)' : 'rgb(15, 15, 15)');
    }
    async function exerciseUnclearRemoval() {
      ids = [0,1,2,3,4];
      await $('#refresh').click();
      await waitForCards(5);
      const tab = ctx.pages().find(p => p.url() === watchLater);
      // Another row arrives ahead of the others as the video goes, so the
      // remaining order no longer proves which video was removed.
      await tab.evaluate(extra => {
        const list = document.querySelector('ytd-playlist-video-list-renderer');
        new MutationObserver((changes, observer) => {
          if (!changes.some(change => change.removedNodes.length)) return;
          observer.disconnect();
          const row = list.querySelector('[data-video]').cloneNode(true);
          row.dataset.video = extra;
          for (const a of row.querySelectorAll('a')) a.setAttribute('href',a.getAttribute('href').replace(/test_\d+/,extra));
          list.prepend(row);
        }).observe(list,{childList:true});
      },videoId(500));
      const before = clicks.length;
      await $('#sort').selectOption('original');
      await $('.pick').first().click();
      await $('#review').click();
      await $('#remove').click();
      await $('#noticeText').filter({hasText:/did not confirm the removal.*1 video from an interrupted removal has left Watch Later/}).waitFor({timeout:30000});
      assert.deepEqual(clicks.slice(before),[videoId(0)]);
      await waitForCards(4);
      assert.equal(await $('#actionBar').isVisible(),false);
      await $('#noticeHistory').click();
      await $('.historyRow[data-id="'+videoId(0)+'"] .restoreVideo').first().waitFor();
      await $('#closeHistory').click();
      assert.deepEqual(Object.keys(await tracked()).filter(key=>key.startsWith('ytcleanup.pending.')),[]);
      // exerciseRestore starts from an empty playlist.
      await ui.evaluate(async () => {
        const keys = Object.keys(await chrome.storage.local.get(null)).filter(key=>key.startsWith('ytcleanup.removal.'));
        await chrome.storage.local.remove(keys);
      });
      ids = [];
      await $('#refresh').click();
      await $('#stateTitle').filter({hasText:'Your Watch Later is empty'}).waitFor();
      console.log('PASS unclear removal reaches History after the automatic refresh');
    }
    async function exerciseRestore() {
      const tab = ctx.pages().find(p => p.url() === watchLater);
      const before = ids.slice();
      const calls = [];
      const tabs = ctx.pages().length;
      const entries = Object.fromEntries([14,15,18,19,20,14].map((n,i) => ['ytcleanup.removal.restore'+i, {
        owner:'/@fixture', id:videoId(n), title:posters[n%12].title, channel:posters[n%12].channel,
        duration:times[n%12], removedAt:Date.now()-60000*i
      }]));
      await ui.evaluate(seed=>chrome.storage.local.set(seed),entries);
      await tab.exposeFunction('fixtureAdd', (body, outcome) => {
        calls.push(body);
        const added = body.actions.map(action => Number(action.addedVideoId.slice(5)));
        if (outcome === 'save') ids.unshift(...added);
        if (outcome === 'partial') ids.unshift(added[0]);
      });
      const installHandler = outcome => tab.evaluate(({url,outcome}) => {
        if (!document.querySelector('ytd-app')) document.body.append(document.createElement('ytd-app'));
        window.default_base_module_set = {example:class Handler {
          static instance = new Handler();
          commandResolverMap = {playlistEditEndpoint() {}};
          resolveCommandAsync(command, {commandController}) {
            const body = command.playlistEditEndpoint;
            const complete = async () => {
              await window.fixtureAdd(body,outcome);
              if (outcome === 'reject') return commandController.onServerError(command,{error:{code:403}});
              if (outcome === 'save') {
                await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
              }
              // Also simulate a positive callback for an edit that did not persist.
              commandController.onSuccess(command,{status:'STATUS_SUCCEEDED'});
            };
            return {handled:true,completion:complete()};
          }
        }};
      }, {url:edit,outcome});
      await ui.setViewportSize({width:1440,height:940});
      await $('#openHistory').click();
      const restore = n => $('.historyRow[data-id="'+videoId(n)+'"] .restoreVideo').first();
      const pick = n => $('.historyRow[data-id="'+videoId(n)+'"] input').first();
      await restore(14).waitFor();
      assert.ok(await $('#restoreSelected').isDisabled());
      await pick(14).check();
      assert.equal(await $('.historyRow input:checked').count(),2);
      assert.equal(await $('#historySelected').innerText(),'1 selected');
      assert.equal(await $('#historyAll').evaluate(input=>input.indeterminate),true);
      await $('#historyDeselect').click();
      assert.equal(await $('.historyRow input:checked').count(),0);
      await installHandler('reject');
      await restore(15).click();
      await ui.getByText(/YouTube declined the save/).waitFor();
      assert.equal(await restore(15).isEnabled(),true);
      await installHandler('ignore');
      await restore(15).click();
      await ui.getByText(/Couldn’t confirm this video/).waitFor({timeout:25000});
      assert.equal(await $('.returned:visible').count(),0);
      assert.deepEqual(ids,before);
      await installHandler('save');
      await $('#historySearch').fill(videoId(14));
      await restore(14).click();
      await ui.getByText(/Checking your updated Watch Later/).waitFor();
      assert.equal(await $('#historyClear').isDisabled(),true);
      assert.equal(await restore(14).isDisabled(),true);
      await $('#restoreStatus').filter({hasText:'Video restored to Watch Later.'}).waitFor({timeout:25000});
      assert.deepEqual(calls,[15,15,14].map(n=>({playlistId:'WL',actions:[{action:'ACTION_ADD_VIDEO',addedVideoId:videoId(n)}]})));
      assert.deepEqual(ids,[14,...before]);
      assert.equal(await $('#historySearch').inputValue(),videoId(14));
      assert.equal(await $('.returned:visible').count(),2);
      assert.equal(await $('.restoreVideo:visible').count(),0);
      assert.equal(await ui.evaluate(async ()=>(await chrome.tabs.getCurrent()).active),true);
      assert.equal(ctx.pages().length,tabs);
      assert.equal(tab.url(),watchLater);
      await $('#historySearch').fill('');
      if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'YT Cleanup-restore.png')});
      await $('#historySearch').fill(videoId(15));
      await $('#historyAll').check();
      await $('#historySearch').fill(videoId(18));
      assert.equal(await $('#historySelected').innerText(),'1 selected · 1 hidden');
      await pick(18).check();
      await $('#historySearch').fill('');
      assert.equal(await $('#historySelected').innerText(),'2 selected');
      assert.equal(await pick(14).isDisabled(),true);
      if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'YT Cleanup-bulk-restore.png')});
      await setYouTubeTheme('light');
      assert.equal(await $('#historyDialog').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
      assert.equal(await $('#historySelected').innerText(),'2 selected');
      if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'YT Cleanup-bulk-restore-light.png')});
      await setYouTubeTheme('dark');
      await ui.setViewportSize({width:320,height:700});
      assert.ok(await $('#historyDialog').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth));
      assert.ok(await $('#historyList').evaluate(list=>list.scrollWidth<=list.clientWidth));
      if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'YT Cleanup-restore-narrow.png')});
      await ui.setViewportSize({width:1440,height:940});
      await installHandler('save');
      await $('#restoreSelected').click();
      await ui.getByText(/Checking your updated Watch Later/).waitFor();
      assert.equal(await $('#restoreSelected').isDisabled(),true);
      assert.equal(await $('#historyAll').isDisabled(),true);
      assert.equal(await $('#historyClear').isDisabled(),true);
      await $('#restoreStatus').filter({hasText:'2 videos restored to Watch Later.'}).waitFor({timeout:25000});
      assert.equal(calls.length,4);
      assert.deepEqual(calls.at(-1),{playlistId:'WL', actions:[15,18].map(n =>
        ({action:'ACTION_ADD_VIDEO',addedVideoId:videoId(n)}))});
      assert.deepEqual(ids,[15,18,14,...before]);
      assert.equal(await $('.returned:visible').count(),4);
      assert.equal(await $('#historySelected').innerText(),'');
      await $('#historyAll').check();
      assert.equal(await $('#historySelected').innerText(),'2 selected');
      await installHandler('partial');
      await $('#restoreSelected').click();
      await $('#restoreStatus').filter({hasText:'1 of 2 videos confirmed'}).waitFor({timeout:25000});
      assert.equal(await pick(19).isDisabled(),true);
      assert.equal(await pick(20).isChecked(),true);
      assert.equal(await $('#historySelected').innerText(),'1 selected');
      assert.deepEqual(ids,[19,15,18,14,...before]);
      assert.equal(ctx.pages().length,tabs);
      assert.equal(tab.url(),watchLater);
      console.log('PASS one playlist edit for a multi-video restore, selections across searches, duplicate rows, partial result and no playback');
      await $('#closeHistory').click();
      await waitForCards(ids.length);
      assert.equal(await $('article a[href*="'+videoId(14)+'"]').count()>0,true);
      await $('#openHistory').click();
      await restore(20).waitFor();
      await tab.evaluate(()=>document.querySelector('#owner-text a').setAttribute('href','/@different'));
      await restore(20).click();
      await ui.getByText(/Check the YouTube tab and account/).waitFor();
      assert.equal(calls.length,5);
      await $('#closeHistory').click();
      console.log('PASS background restore, verified membership, repeat entries, rejection, false success, changed account and no playback');
    }
    await waitForCards(preview ? 8 : 12);
    if (preview) {
      await require('./store-preview.cjs')(ui, project, setYouTubeTheme);
      assert.deepEqual(errors,[]);
      return;
    }
    // Subjects must stay fully optional. Exercise the actual packaged UI.
    const setDetection = async checked => {
      await $('#settings').click();
      await $('#autoSubjects').setChecked(checked);
      await $('#saveSettings').click();
    };
    const option = name => $('#subjectList input[value="'+name+'"]');
    const subjectOn = n => $('article:has(.videoTitle[href*="'+videoId(n)+'"]) .subject');
    assert.ok(await $('#subjects').isHidden());
    assert.equal(await $('.subject:visible').count(),0);
    await $('#settings').click();
    assert.equal(await $('#autoSubjects').isChecked(),false);
    if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'subjects-settings.png')});
    await $('#autoSubjects').check();
    await $('#cancelSettings').click();
    assert.ok(await $('#subjects').isHidden());
    await setDetection(true);
    assert.equal(await subjectOn(7).innerText(),'Technology');
    assert.equal(await subjectOn(1).innerText(),'Science & Education · Music');
    if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'subjects-grid.png')});
    await $('#subjects').click();
    assert.equal(await $('#subjectList label').filter({hasText:'Technology'}).locator('small').innerText(),'1');
    await option('Technology').check();
    await option('Travel').check();
    if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'subjects-filter.png')});
    await $('#applySubjects').click();
    await waitForCards(2);
    assert.equal(await $('#subjects span').innerText(),'2 subjects');
    await $('#selectAll').check();
    await $('#search').fill('CPU');
    await waitForCards(1);
    await $('#subjects').click();
    assert.equal(await $('#subjectList label').filter({hasText:'Travel'}).locator('small').innerText(),'0');
    await $('#clearSubjects').click();
    await $('#cancelSubjects').click();
    assert.equal(await $('#subjects span').innerText(),'2 subjects');
    await setDetection(false);
    assert.equal(await $('#search').inputValue(),'CPU');
    assert.equal(await $('#selectedCount').innerText(),'2 selected');
    assert.equal(await $('#selectedInfo').innerText(),'1 hidden by filters');
    await $('#search').fill('');
    await waitForCards(12);
    await $('#clear').click();
    await setDetection(true);
    assert.equal(await $('#subjects span').innerText(),'All subjects');
    await subjectOn(7).click();
    await option('Technology').uncheck();
    await $('#subjectName').fill('My Builds');
    await $('#newSubject button').click();
    assert.ok(await option('My Builds').isChecked());
    await $('#applySubjects').click();
    assert.equal(await subjectOn(7).innerText(),'My Builds');
    await ui.reload();
    await waitForCards(12);
    assert.equal(await subjectOn(7).innerText(),'My Builds');
    await $('#list').click();
    await $('#subjects').click();
    await option('My Builds').check();
    await $('#applySubjects').click();
    await waitForCards(1);
    assert.equal(await $('.videoTitle').innerText(),posters[7].title);
    await ui.setViewportSize({width:320,height:700});
    assert.ok(await ui.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'subjects toolbar overflow');
    await subjectOn(7).click();
    assert.ok(await $('#subjectDialog').evaluate(e=>e.scrollWidth<=e.clientWidth));
    if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'subjects-edit-small.png')});
    await $('#clearSubjects').click();
    assert.ok(await option('Technology').isChecked());
    await $('#applySubjects').click();
    await $('#reset').click();
    await waitForCards(12);
    assert.equal(await subjectOn(7).innerText(),'Technology');
    await $('#grid').click();
    await ui.setViewportSize({width:1440,height:940});
    await setDetection(false);
    assert.ok(await $('#subjects').isHidden());
    assert.equal(clicks.length,0);
    console.log('PASS opt-in subjects, counts, multi-filter, custom correction, reload, reset, narrow list and preserved selection');
    if (process.env.SUBJECTS_ONLY) {
      assert.deepEqual(errors,[]);
      return;
    }
    await $('#help').click();
    assert.equal(await ui.evaluate(()=>document.activeElement.id),'aboutTitle');
    await ui.keyboard.press('Escape');
    assert.match(await $('.pick').first().getAttribute('aria-label'),/18:42/);
    assert.equal(await ui.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',
      {key:'A',ctrlKey:true,shiftKey:true,cancelable:true,bubbles:true}))),true);
    const neighbour = await $('article').nth(1).elementHandle();
    await $('.status').first().click();
    await $('#undo').click();
    assert.equal(await neighbour.evaluate(element=>element.isConnected),true);
    console.log('PASS help focus, accessible duration, browser shortcut and local mark/undo patch');
    assert.equal(await ui.title(),'Watch Later · YT Cleanup');
    assert.equal(await ui.evaluate(()=>document.documentElement.dataset.theme),'dark');
    await setYouTubeTheme('light');
    if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'YT Cleanup-light.png'),fullPage:true});
    await $('#help').click();
    assert.deepEqual(await $('#about').evaluate(dialog => [dialog.scrollTop, document.activeElement.id]),[0,'aboutTitle']);
    assert.equal(await $('.helpTopics details[open] summary').innerText(),'Remove videos');
    assert.match(await $('.iconCredit').innerText(),/List Video by Lucide Icons and Contributors/);
    assert.equal(await $('.iconCredit a').last().getAttribute('href'),'icons/lucide-LICENSE.txt');
    await $('#about button').click();
    await setYouTubeTheme('dark');
    if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'YT Cleanup-dark.png'),fullPage:true});
    console.log('PASS live YouTube theme changes, light and dark manager and icon credit');
    assert.equal(await ui.evaluate(()=>chrome.runtime.getManifest().name),'YT Cleanup');
    const iconSizes = await ui.evaluate(async () => {
      const manifest = chrome.runtime.getManifest();
      const sizes = {...manifest.icons,...manifest.action.default_icon};
      return Promise.all(Object.entries(sizes).map(async ([size,url]) => {
        const image = new Image();
        image.src = chrome.runtime.getURL(url);
        await image.decode();
        return Number(size) === image.naturalWidth && Number(size) === image.naturalHeight;
      }));
    });
    assert.ok(iconSizes.length >= 4 && iconSizes.every(Boolean));
    console.log('PASS all toolbar and extension icon sizes load in Chrome');
    console.log('PASS loaded unpacked MV3 extension in Chrome, opened manager and paginated to 12 items');
    if (process.env.RESTORE_ONLY) {
      await exerciseRestore();
      assert.deepEqual(errors,[]);
      return;
    }
    assert.deepEqual(Object.keys(await tracked()),['latergrid.save.'+videoId(10)]);
    assert.equal(await $('.added').filter({hasText:'Added '}).count(),1);
    assert.match(await $('.added').nth(10).getAttribute('title'),/observed in this Chrome profile/);
    await $('#dates').click();
    await $('#preset').selectOption('7');
    if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'YT Cleanup-tracking.png')});
    await $('#applyDates').click();
    await waitForCards(1);
    assert.equal(await $('.channel').innerText(),posters[10].channel);
    await $('#reset').click();
    await $('#dates').click();
    await $('#track').uncheck();
    await $('#clearTracked').click();
    await $('#applyDates').click();
    await $('#dateDialog').waitFor({state:'hidden'});
    await sendEdit(8);
    assert.deepEqual(await tracked(),{'latergrid.trackSaves':false});
    await $('#dates').click();
    await $('#track').check();
    await $('#applyDates').click();
    await $('#dateDialog').waitFor({state:'hidden'});
    console.log('PASS Chrome observes saves with manager closed, ignores other playlists and failures, clears and pauses');
    await $('.pick').first().click();
    await $('#sort').selectOption('yt-newest');
    if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,'YT Cleanup-sorting.png')});
    await $('#cancelOrder').click();
    assert.deepEqual(sorts,[]);
    assert.equal(await $('#sort').inputValue(),'original');
    await $('#sort').selectOption('yt-newest');
    await $('#applyOrder').click();
    await ui.waitForFunction(()=>document.querySelector('#sort').value === 'yt-newest' && !document.querySelector('#sort').disabled);
    assert.deepEqual(sorts,['Date added (newest)']);
    assert.equal(await $('.channel').first().innerText(),posters[11].channel);
    assert.equal(await $('.pick').last().getAttribute('aria-checked'),'true');
    await $('#sort').selectOption('yt-oldest');
    assert.equal(await $('.channel').first().innerText(),posters[0].channel);
    assert.deepEqual(sorts,['Date added (newest)']);
    assert.equal(await $('.added:not(:empty)').count(),0);
    await $('#sort').selectOption('original');
    await $('#refresh').click();
    await waitForCards(12);
    console.log('PASS native newest, cancel, local reversal, preserved selection and no guessed dates');
    await worker.evaluate(() => openManager());
    assert.equal(ctx.pages().filter(p => p.url().includes(id)).length, 1);
    assert.equal(await $('article.watched').count(),3);
    assert.deepEqual(await $('.duration').allInnerTexts(),times);
    assert.equal(await $('article.started').count(),5);
    assert.equal(await $('article.fresh').count(),4);
    assert.equal(await $('article progress').first().getAttribute('value'),'42');
    assert.equal(await $('.videoTitle').first().getAttribute('href'),'https://www.youtube.com/watch?v='+videoId(0));
    await ui.setViewportSize({width:1440,height:1165});
    await ui.evaluate(() => Promise.all([...document.images].map(img => img.decode())));
    const screenshot = async name => {
      if (process.env.PREVIEW) await ui.screenshot({path:path.join(previews,name+'.png'),fullPage:true});
    };
    await screenshot('YT Cleanup');
    await $('.channel').nth(1).click();
    await waitForCards(1);
    assert.equal(await $('.channel').innerText(),posters[1].channel);
    await $('#reset').click();
    await $('#channels').click();
    await $('#channelSearch').fill('@creator0');
    await $('#channelList input').check();
    await $('#channelSearch').fill(posters[2].channel);
    await $('#channelList input').check();
    await $('#channelSearch').fill('@creator0');
    await screenshot('YT Cleanup-channels');
    await $('#applyChannels').click();
    await waitForCards(2);
    assert.deepEqual(await $('.channel').allInnerTexts(),[posters[0].channel,posters[2].channel]);
    await $('#selectAll').check();
    await $('#mark').click();
    assert.equal(await $('article.unwatched').count(),2);
    assert.equal(await $('article.unwatched .track:visible').count(),0);
    assert.equal(await $('[data-filter=watched] span').innerText(),'0');
    await $('#undo').click();
    assert.equal(await $('article.unwatched').count(),0);
    await $('.status').nth(1).click();
    await $('[data-filter=unwatched]').click();
    await waitForCards(1);
    assert.equal(await $('.status').innerText(),'Not watched');
    assert.deepEqual(clicks,[]);
    await $('#reset').click();
    console.log('PASS channel shortcut, channel multi-select, mark in bulk, undo and filter marked videos');
    const importFile = async text => {
      await $('#file').setInputFiles({name:'Watch later-videos.csv', mimeType:'text/csv', buffer:Buffer.from(text)});
    };
    await $('#dates').click();
    await $('#olderDates summary').click();
    await importFile('Video ID,Time Added\n'+videoId(99)+',2026-02-01 00:00:00 UTC');
    await ui.getByText(/No video IDs match/).waitFor();
    const csv = 'Video ID,Playlist Video Creation Timestamp\n'+[0,1,2,3,4,5,6,7].map(i=>
      videoId(i)+',2026-02-0'+(i+1)+'T04:00:00+00:00').join('\n');
    await importFile(csv);
    await ui.getByText(/8 matching video IDs/).waitFor();
    await $('#dateFrom').fill('2026-02-04');
    await $('#dateTo').fill('2026-02-01');
    await $('#applyDates').click();
    await ui.getByText(/end date on or after/).waitFor();
    await $('#dateFrom').fill('2026-02-02');
    await $('#dateTo').fill('2026-02-04');
    await screenshot('YT Cleanup-dates');
    await $('#applyDates').click();
    await waitForCards(3);
    assert.deepEqual(await $('.channel').allInnerTexts(),[1,2,3].map(i=>posters[i].channel));
    await $('#sort').selectOption('newest');
    assert.equal(await $('.channel').first().innerText(),posters[3].channel);
    await $('[data-filter=started]').click();
    await waitForCards(1);
    await $('#selectAll').check();
    assert.equal(await $('#selectedCount').innerText(),'1 selected');
    await $('#clear').click();
    await $('#sort').selectOption('original');
    await $('#refresh').click();
    await waitForCards(12);
    assert.equal(await $('article.unwatched').count(),1);
    assert.equal(await $('.added').filter({hasText:'Added '}).count(),8);
    await $('article.unwatched .status').click();
    assert.equal(await $('article.watched').count(),3);
    await $('#dates').click();
    await $('#preset').selectOption('unknown');
    await $('#applyDates').click();
    await waitForCards(4);
    await $('#reset').click();
    assert.deepEqual(clicks,[]);
    console.log('PASS local date import, validation, inclusive range, sort, unknown dates, refresh persistence and restore');
    await $('.pick').first().click({position:{x:18,y:18}});
    await $('.pick').nth(2).click({position:{x:18,y:18},modifiers:['Shift']});
    assert.equal(await $('#selectedCount').innerText(),'3 selected');
    await $('.pick').nth(1).click({position:{x:18,y:18}});
    await $('.pick').nth(5).click({position:{x:18,y:18}});
    await ui.mouse.move(1,1);
    await ui.setViewportSize({width:1440,height:await ui.evaluate(()=>document.body.offsetHeight)});
    await screenshot('YT Cleanup-selection');
    await $('[data-filter=watched]').click();
    await waitForCards(3);
    await $('#selectAll').check();
    assert.equal(await $('#selectedCount').innerText(),'4 selected');
    assert.equal(await $('#selectedInfo').innerText(),'1 hidden by filters');
    await $('#review').click();
    assert.equal(await $('.reviewRow').count(),4);
    assert.match(await $('#impact').innerText(),/1 video is hidden/);
    const download = ui.waitForEvent('download');
    await $('#download').click();
    const saved = fs.readFileSync(await (await download).path(),'utf8');
    assert.equal(saved.split('watch?v=').length-1,4);
    await $('#cancel').click();
    assert.deepEqual(clicks,[]);
    await $('#openHistory').click();
    await ui.getByText(/Videos you remove with YT Cleanup/).waitFor();
    assert.equal(await $('.historyRow').count(),0);
    await $('#closeHistory').click();
    await $('#clear').click();
    await $('#selectAll').check();
    await $('#review').click();
    await $('#remove').click();
    await $('#actionBar').waitFor({state:'hidden'});
    assert.deepEqual(clicks,[2,5,9].map(videoId));
    await $('#noticeHistory').click();
    await $('.historyRow').nth(2).waitFor();
    assert.equal(await $('#historyWarning').textContent(),'');
    assert.deepEqual(await $('.historyLink').evaluateAll(rows=>rows.map(r=>r.href)),
      [9,5,2].map(i=>'https://www.youtube.com/watch?v='+videoId(i)));
    assert.equal(await $('.historyDuration').first().innerText(),times[9]);
    assert.equal(await $('.returned:visible').count(),0);
    await screenshot('YT Cleanup-history');
    await $('#historySearch').fill(posters[5].channel);
    assert.equal(await $('.historyRow').count(),1);
    assert.equal(await $('.historyTitle').innerText(),posters[5].title);
    const historyDownload = ui.waitForEvent('download');
    await $('#historyExport').click();
    const historyFile = fs.readFileSync(await (await historyDownload).path(),'utf8');
    assert.equal(historyFile.split('watch?v=').length-1,1);
    assert.ok(historyFile.includes(videoId(5)));
    await $('#historyClear').click();
    await $('#cancelErase').click();
    await $('#closeHistory').click();
    await ui.reload();
    await waitForCards(9);
    await $('#openHistory').click();
    await $('.historyRow').nth(2).waitFor();
    assert.equal(await $('.historyRow').count(),3);
    await ui.setViewportSize({width:320,height:700});
    assert.ok(await $('#historyDialog').evaluate(e=>e.scrollWidth<=e.clientWidth));
    await $('#closeHistory').click();
    await ui.setViewportSize({width:1440,height:950});
    console.log('PASS history excludes cancelled removal, newest first, search, export, cancel clear, reload and narrow view');
    console.log('PASS selection range, hidden selections, review, backup, cancel and only confirmed removals');
    await $('#refresh').click();
    await waitForCards(9);
    assert.equal(await $('.added').filter({hasText:'Added '}).count(),6);
    await $('#dates').click();
    await $('#olderDates summary').click();
    await $('#forget').click();
    await $('#applyDates').click();
    assert.equal(await $('.added:not(:empty)').count(),0);
    assert.equal(ctx.pages().filter(p => p.url() === watchLater).length, 1);
    await $('#list').click();
    assert.equal(await $('#videos.list').count(),1);
    await $('#sort').selectOption('long');
    assert.equal(await $('.duration').first().textContent(),'1:02:39');
    const channel = await $('.channel').first().innerText();
    await $('#search').fill(channel);
    assert.ok(await $('article').count() < 9);
    await $('#search').fill('zzzznonezzzz');
    await $('#stateButton').click();
    await waitForCards(9);
    await $('#grid').click();
    for (const width of [1024,800,600,390,320]) {
      await ui.setViewportSize({width,height:760});
      assert.ok(await ui.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at '+width);
      if (width === 390) await screenshot('YT Cleanup-narrow');
    }
    await ui.setViewportSize({width:1300,height:830});
    console.log('PASS refresh uses one YouTube tab, list mode, sorting, search, responsive layouts');
    await $('#sort').selectOption('original');
    await $('#selectAll').check();
    await $('#review').click();
    await $('#remove').click();
    const activeHelper = ctx.pages().find(p=>p.url() === watchLater);
    const inPageStop = activeHelper.getByRole('button',{name:'Stop after this video'});
    const panelColors = await inPageStop.evaluate(button => {
      const panel = button.closest('section');
      const dark = getComputedStyle(panel).backgroundColor;
      document.documentElement.removeAttribute('dark');
      const light = getComputedStyle(panel).backgroundColor;
      document.documentElement.setAttribute('dark','');
      return [dark, light];
    });
    assert.deepEqual(panelColors,['rgb(33, 33, 33)','rgb(255, 255, 255)']);
    // A new save is only present on the server. It must appear automatically
    // without replacing any of the remaining selections.
    ids.unshift(13);
    ids.push(...Array.from({length:467},(_,i)=>14+i));
    mode = 'stalled';
    await inPageStop.click({timeout:4000});
    await $('#noticeHistory').waitFor({timeout:40000});
    assert.match(await $('#summary').innerText(),/476 videos/);
    assert.ok(await activeHelper.evaluate(()=>window.stalls >= 2));
    assert.equal(await activeHelper.locator('ytd-playlist-video-list-renderer [data-video]').count(),476);
    await waitForCards(80);
    const checkedIds = () => $('article:has(.pick[aria-checked=true]) .videoTitle')
      .evaluateAll(links => links.map(link => new URL(link.href).searchParams.get('v')).sort());
    assert.deepEqual(await checkedIds(), ids.filter(n => n < 12).map(videoId).sort());
    assert.ok(await $('#review').isEnabled());
    assert.match(await $('#noticeText').innerText(), /Stopped at your request.*8 still selected/);
    assert.equal(await inPageStop.count(),0);
    assert.equal(await ui.evaluate(async ()=>(await chrome.tabs.getCurrent()).active),true);
    assert.equal(clicks.length,4);
    assert.equal(await $('#selectedCount').innerText(),'8 selected');
    await $('#openHistory').click();
    await $('.historyRow').nth(3).waitFor();
    assert.equal(await $('.historyRow').count(),4);
    await $('#closeHistory').click();
    await $('#clear').click();
    console.log('PASS 476 videos in five pages after Stop, stalled at 200, recovered without manual scrolling, eight still selected');
    mode = '';
    ids = Array.from({length:230},(_, i) => i);
    await $('#refresh').click();
    await waitForCards(80);
    await $('#selectAll').check();
    assert.equal(await $('#selectedCount').innerText(),'230 selected');
    await $('#review').click();
    assert.equal(await $('.reviewRow').count(),100);
    await $('#reviewPages button').last().click();
    await $('#reviewPages button').last().click();
    assert.equal(await $('.reviewRow').count(),30);
    assert.match(await $('#reviewPages span').innerText(),/201–230 of 230/);
    assert.equal(await $('#remove').innerText(),'Remove 230');
    await ctx.pages().find(p => p.url() === watchLater).close();
    await $('#confirm').waitFor({state:'hidden'});
    assert.equal(await $('#review').isDisabled(),true);
    assert.equal(clicks.length,4);
    console.log('PASS stop between videos, 230-item selection and disconnect cancels review');
    mode = 'signedOut';
    await $('#refresh').click();
    await $('#state').getByText(/Sign in to YouTube/).waitFor();
    assert.equal(await $('#selectAll').isDisabled(),true);
    await $('#dates').click();
    assert.equal(await $('#track').isChecked(),true);
    assert.equal(await $('#preset').isDisabled(),true);
    assert.equal(await $('#olderDates').isVisible(),false);
    await $('#cancelDates').click();
    mode = 'partial';
    ids = [0,1,2];
    await $('#refresh').click();
    await waitForCards(3);
    await $('.pick').first().click();
    const youtube = ctx.pages().find(p=>p.url() === watchLater);
    await youtube.evaluate(html=>document.querySelector('ytd-playlist-video-list-renderer').insertAdjacentHTML('beforeend',html),row(3));
    await $('#resume').click();
    await waitForCards(4);
    assert.equal(await $('#selectedCount').innerText(),'1 selected');
    assert.equal(await $('#notice').isVisible(),false);
    console.log('PASS signed-out state, partial scan warning and recovery with preserved selections');
    await $('#clear').click();
    await $('#sort').selectOption('original');
    await $('.channel').first().click();
    await waitForCards(1);
    await youtube.evaluate(()=>document.querySelector('ytd-playlist-video-list-renderer').firstElementChild.remove());
    await $('#sort').selectOption('yt-oldest');
    await $('#applyOrder').click();
    // A known gap now gets up to 16 seconds of automatic retries.
    await $('#state').getByText('No matching videos').waitFor({timeout:30000});
    assert.match(await $('#noticeText').innerText(), /3 of 4 videos.*Check again/);
    assert.equal(await $('#selectAll').isDisabled(),true);
    assert.equal(await $('#channels span').innerText(),posters[0].channel);
    await $('#sort').selectOption('yt-newest');
    await $('#cancelOrder').click();
    assert.equal(await $('#sort').inputValue(),'yt-oldest');
    assert.deepEqual(sorts,['Date added (newest)','Date added (oldest)']);
    console.log('PASS partial sort retains missing channel filter and asks before reordering an incomplete list');
    await $('#sort').selectOption('original');
    mode = 'hidden';
    ids = [...Array.from({length:593},(_,i)=>i),594];
    await $('#refresh').click();
    await waitForCards(80);
    assert.match(await $('#summary').innerText(),/594 of 617 videos.*23 hidden/);
    await $('#videoPages button').last().click();
    assert.equal(await $('article').first().getAttribute('data-index'),'240');
    await $('#selectAll').check();
    assert.equal(await $('#selectedCount').innerText(),'594 selected');
    await $('#videoPages button').last().click();
    assert.equal(await $('article').first().getAttribute('data-index'),'480');
    assert.equal(await $('.pick').first().getAttribute('aria-checked'),'true');
    await $('#clear').click();
    await $('#search').fill('Regression short');
    await waitForCards(1);
    await $('#search').fill('');
    await waitForCards(80);
    console.log('PASS bounded video pages, full selection, debounced large-list search');
    assert.equal(await $('#notice').isVisible(),false);
    await $('#sort').selectOption('yt-oldest');
    assert.equal(await $('#orderDialog').isVisible(),false);
    assert.equal(await $('.videoTitle').first().innerText(),'Regression short');
    assert.equal(await $('.duration').first().innerText(),'4:47');
    assert.equal(await $('.channel').first().innerText(),'Example Studio');
    await $('.channel').first().click();
    await waitForCards(1);
    await $('#selectAll').check();
    await $('#review').click();
    assert.equal(await $('.reviewRow').count(),1);
    const before = clicks.length;
    await $('#remove').click();
    await $('#actionBar').waitFor({state:'hidden',timeout:30000});
    assert.deepEqual(clicks.slice(before),[videoId(594)]);
    assert.match(await $('#summary').innerText(),/593 of 616 videos.*23 hidden/);
    assert.equal(await $('#noticeText').innerText(),'1 video removed from Watch Later.');
    console.log('PASS 594 of 617, timestamp and channel duplicates, local chip sort, confirmed menu removal, no quick-delete click');
    assert.equal(await $('#channels span').innerText(),'All channels');
    assert.equal(await $('#reset').isVisible(),false);
    assert.equal(await $('#sort').inputValue(),'yt-oldest');
    assert.equal(await $('article').count(),80);
    await $('#noticeHistory').click();
    await $('.historyRow').nth(4).waitFor();
    assert.equal(await $('.historyRow').count(),5);
    assert.equal(await $('.returned:visible').count(),4);
    await $('#closeHistory').click();
    await $('#sort').selectOption('original');
    await $('[data-filter=watched]').click();
    const watchedEight = [2,5,9,14,17,21,26,29];
    for (let i=0;i<8;i++) await $('.pick').nth(i).click();
    const offset = clicks.length;
    await $('#review').click();
    assert.equal(await $('.reviewRow').count(),8);
    await $('#remove').click();
    await $('#actionBar').waitFor({state:'hidden',timeout:35000});
    assert.deepEqual(clicks.slice(offset),watchedEight.map(videoId));
    assert.equal(await $('#noticeText').innerText(),'8 videos removed from Watch Later.');
    assert.equal(await ui.evaluate(async ()=>(await chrome.tabs.getCurrent()).active),true);
    assert.equal(await youtube.locator('ytd-popup-container tp-yt-iron-dropdown').getAttribute('aria-hidden'),'true');
    console.log('PASS eight confirmed removals through the same cached ' + (process.env.SAVED_PLAYLIST ? 'saved-page' : 'sample') + ' menu and return to manager');
    mode = '';
    ids = [0,12,1,2,5];
    await $('#refresh').click();
    await waitForCards(5);
    await $('#channels').click();
    for (const i of [0,1,2]) {
      await $('#channelSearch').fill('@creator'+i);
      await $('#channelList input').check();
    }
    await $('#applyChannels').click();
    await waitForCards(4);
    await $('#dates').click();
    await $('#preset').selectOption('unknown');
    await $('#applyDates').click();
    await $('#sort').selectOption('reverse');
    const removeFiltered = async () => {
      await $('#selectAll').check();
      await $('#review').click();
      await $('#remove').click();
      await $('#actionBar').waitFor({state:'hidden'});
    };
    await $('[data-filter=watched]').click();
    await waitForCards(1);
    await removeFiltered();
    assert.equal(await $('#channels span').innerText(),'2 channels');
    assert.equal(await $('[data-filter=watched]').getAttribute('aria-pressed'),'true');
    await $('[data-filter=all]').click();
    await waitForCards(3);
    await $('.pick').last().click();
    await $('#review').click();
    await $('#remove').click();
    await $('#actionBar').waitFor({state:'hidden'});
    assert.equal(await $('#channels span').innerText(),'2 channels');
    await removeFiltered();
    assert.equal(await $('#channels span').innerText(),'All channels');
    assert.equal(await $('#dates span').innerText(),'Unknown dates');
    assert.equal(await $('#sort').inputValue(),'reverse');
    assert.equal(await $('.channel').innerText(),posters[5].channel);
    await $('#noticeHistory').click();
    await $('.historyRow').nth(16).waitFor();
    assert.equal(await $('.historyRow').count(),17);
    await $('#historyClear').click();
    await $('#eraseHistory').click();
    await ui.getByText(/Videos you remove with YT Cleanup/).waitFor();
    await $('#closeHistory').click();
    await $('#openHistory').click();
    await ui.getByText(/Videos you remove with YT Cleanup/).waitFor();
    await $('#closeHistory').click();
    assert.equal(await $('.channel').innerText(),posters[5].channel);
    console.log('PASS multi-channel cleanup, partial removal retains creator, date/status/order survive, history clear leaves playlist intact');
    // Simulate a long removal history and a second playlist owner in the
    // disposable profile. Clearing a filtered view must respect that boundary.
    const seeded = Object.fromEntries(Array.from({length:62}, (_,i) => ['ytcleanup.removal.test'+i,{
      id:videoId(i), title:'Removed video '+i, channel:'Example Studio', duration:'5:55',
      owner:i === 61 ? '/@other' : '/@fixture', removedAt:Date.now()-86400000*i
    }]));
    await ui.evaluate(data => chrome.storage.local.set(data),seeded);
    await $('#openHistory').click();
    await $('#historyMore').waitFor();
    assert.equal(await $('.historyRow').count(),60);
    await $('#historyAll').check();
    assert.equal(await $('#historySelected').innerText(),'60 selected');
    await $('#historyMore').click();
    assert.equal(await $('.historyRow').count(),61);
    assert.equal(await $('.historyRow input').last().isChecked(),true);
    await $('#historyDeselect').click();
    assert.equal(await $('.historyTitle').last().textContent(),'Removed video 60');
    await $('#historySearch').fill(videoId(60));
    assert.equal(await $('.historyRow').count(),1);
    await $('#historyClear').click();
    await $('#eraseHistory').click();
    await ui.getByText(/Videos you remove with YT Cleanup/).waitFor();
    await $('#closeHistory').click();
    const remaining = await ui.evaluate(()=>chrome.storage.local.get(null));
    assert.deepEqual(Object.keys(remaining).filter(key=>key.startsWith('ytcleanup.removal.')),['ytcleanup.removal.test61']);
    assert.equal(remaining['latergrid.trackSaves'],true);
    console.log('PASS paging, ID search, clear all results for one owner and preserve other owners and preferences');
    ids = [];
    await $('#refresh').click();
    await $('#state').getByText('Your Watch Later is empty').waitFor();
    console.log('PASS empty playlist message');
    await exerciseUnclearRemoval();
    await exerciseRestore();

    // Reproduce an interruption after 21 of 64 removals. A partial response
    // cannot tell us whether the other 20 selected rows are still on YouTube.
    await ui.evaluate(async () => {
      const {Session} = await import('./session.js');
      const rows = Array.from({length:476}, (_,i) => ({
        id:'test_'+String(i).padStart(6,'0'), title:'Pick '+i, channel:'Example', duration:'1:00'
      }));
      const removed = new Set();
      const owner = '/@interrupted';
      const calls = window.batchCalls = {scans:[], edits:0};
      Session.prototype.scan = async (resume, direction, expected) => {
        calls.scans.push([resume, expected]);
        const step = calls.scans.length;
        const items = rows.filter(row => !removed.has(row.id));
        if (step === 1) return {owner, items:items.slice(0,200), complete:false, reason:'200 of 476 videos.'};
        if (step === 2) return {owner, items:items.slice(0,159), complete:false, reason:'159 of 455 videos.'};
        if (step === 4) return {owner:'/@other', complete:true, items:[rows[0]]};
        if (step === 5) throw new Error('Offline during refresh.');
        return {owner, items:items.reverse(), complete:true};
      };
      Session.prototype.remove = async id => {
        calls.edits++;
        if (calls.edits > 21) return {ok:false,fatal:true,reason:'YouTube was hidden.'};
        removed.add(id);
        return {ok:true};
      };
      Session.prototype.finishRemoval = async () => {};
    });
    await $('#refresh').click();
    await waitForCards(80);
    await $('#sort').selectOption('reverse');
    await $('.pick').first().click();
    await $('.pick').nth(63).click({modifiers:['Shift']});
    assert.equal(await $('#selectedCount').innerText(),'64 selected');
    await $('#review').click();
    await $('#remove').click();
    await $('#noticeHistory').waitFor();
    assert.equal(await $('#selectedCount').innerText(),'43 selected');
    assert.match(await $('#noticeText').innerText(),/21 videos removed.*43 still selected.*hidden.*159 of 455/);
    assert.doesNotMatch(await $('#noticeText').innerText(),/200 of 476/);
    assert.match(await $('#selectedInfo').innerText(),/20 not loaded/);
    assert.ok(await $('#review').isDisabled());
    assert.ok(await $('#mark').isDisabled());
    await $('#resume').click();
    await $('#review:enabled').waitFor();
    assert.match(await $('#summary').innerText(),/455 videos/);
    assert.equal(await $('#sort').inputValue(),'reverse');
    const picks = Array.from({length:43}, (_,i) => 157 + i);
    await $('#review').click();
    const reviewNames = () => $('.reviewRow > span').evaluateAll(names=>names.map(name=>name.firstChild.textContent).sort());
    assert.deepEqual(await reviewNames(), picks.map(i=>'Pick '+i).sort());
    assert.deepEqual(await ui.evaluate(()=>window.batchCalls), {
      scans:[[false,''],[false,'/@interrupted'],[true,'/@interrupted']], edits:22
    });
    // Even a zero-success interruption refreshes. Never apply a different
    // account's results or issue another edit on a retry of the read.
    await $('#remove').click();
    await $('#noticeText').filter({hasText:'playlist owner changed'}).waitFor();
    assert.equal(await $('#selectedCount').innerText(),'43 selected');
    assert.ok(await $('#review').isDisabled());
    await $('#refresh').click();
    await $('#noticeText').filter({hasText:'Offline during refresh'}).waitFor();
    assert.equal(await $('#selectedCount').innerText(),'43 selected');
    assert.ok(await $('#review').isDisabled());
    await $('#refresh').click();
    await $('#review:enabled').waitFor();
    await $('#review').click();
    assert.deepEqual(await reviewNames(), picks.map(i=>'Pick '+i).sort());
    assert.equal(await ui.evaluate(()=>window.batchCalls.edits),23);
    await $('#cancel').click();
    await $('#clear').click();
    console.log('PASS auto-refresh, 21 removed and 43 still selected across partial load, account change and retry');

    // Isolate manager scaling from how many pages the mock website serves.
    // All rows have a distinct channel, including those on the final page.
    await ui.evaluate(async () => {
      const {Session} = await import('./session.js');
      Session.prototype.scan = async () => ({
        owner:'/@large', complete:true, items:Array.from({length:5000},(_,i)=>({
          id:'test_'+String(i).padStart(6,'0'), title:'Test video '+i,
          channel:'Channel '+i, channelId:'/@creator'+i, duration:'1:00', progress:0,
        }))
      });
    });
    await $('#refresh').click();
    await waitForCards(80);
    assert.match(await $('#summary').innerText(),/5,000 videos/);
    await $('#channels').click();
    assert.equal(await $('#channelList input').count(),100);
    await $('#channelPages button').last().click();
    assert.match(await $('#channelPages span').innerText(),/101–200/);
    await $('#channelSearch').fill('@creator4999');
    await ui.waitForFunction(()=>document.querySelectorAll('#channelList input').length===1);
    await $('#channelList input').check();
    await $('#allChannels').click();
    assert.equal(await ui.evaluate(()=>document.activeElement.id),'channelSearch');
    await $('#cancelChannels').click();
    await $('#selectAll').check();
    await $('#review').click();
    assert.equal(await $('.reviewRow').count(),100);
    assert.equal(await $('#remove').innerText(),'Remove 5,000');
    await $('#cancel').click();
    const beforeClicks = clicks.length;
    await ui.evaluate(async () => {
      const {Session} = await import('./session.js');
      Session.prototype.scan = async () => ({owner:'',complete:true,items:[{id:'test_000000',title:'Unverified',channel:'Sample'}]});
    });
    await $('#refresh').click();
    await waitForCards(1);
    await $('#selectAll').check();
    assert.equal(await $('#review').isDisabled(),true);
    assert.match(await $('#noticeText').innerText(),/identify the Watch Later owner/);
    assert.equal(clicks.length,beforeClicks);
    console.log('PASS 5,000 unique videos and channels, bounded review, ownerless read-only mode');
    assert.deepEqual(errors,[]);
  } catch (e) {
    console.log('URLs',ctx.pages().map(p=>p.url()), 'errors',errors);
    const fixtureTab = ctx.pages().find(p=>p.url() === watchLater);
    if (fixtureTab) console.log('Fixture',await fixtureTab.evaluate(()=>({
      items:document.querySelectorAll('ytd-playlist-video-list-renderer [data-video]').length,
      continuation:document.querySelector('ytd-continuation-item-renderer')?.getBoundingClientRect().top,
      viewport:innerHeight, scroll:scrollY, state:document.readyState
    })));
    if (ui) console.log((await ui.locator('body').innerText()).slice(0,700),await ui.locator('#restoreStatus').textContent());
    throw e;
  } finally {
    await ctx.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
