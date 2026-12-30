// These two functions are passed to executeScript and must be self-contained.
// First check the existing reader in the extension's isolated world. The
// resulting documentId pins the write to the exact document checked here.
export function checkRestoreTarget(ids, owner) {
  const reader = globalThis.WLReader;
  const url = new URL(location.href);
  if (!reader || url.origin !== 'https://www.youtube.com' || url.pathname !== '/playlist' ||
      url.searchParams.getAll('list').join() !== 'WL' || reader.pageState().signedOut ||
      reader.ownerKey() !== owner || !Array.isArray(ids)) return null;
  const present = new Set(reader.rows().map(row => reader.videoId(row)));
  return [...new Set(ids)].filter(id => !present.has(id));
}

// Run once in the companion page. YouTube handles the signed-in request.
// Never read credentials, navigate to a video or repeat an uncertain edit.
export async function addToWatchLater(ids) {
  const url = new URL(location.href);
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !/^[\w-]{11}$/.test(id)) ||
      url.origin !== 'https://www.youtube.com' || url.pathname !== '/playlist' ||
      url.searchParams.getAll('list').join() !== 'WL') return 'unavailable';
  const app = document.querySelector('ytd-app');
  if (!app) return 'unavailable';
  const command = {
    commandMetadata:{webCommandMetadata:{sendPost:true, apiUrl:'/youtubei/v1/browse/edit_playlist'}},
    playlistEditEndpoint:{playlistId:'WL',
      actions:[...new Set(ids)].map(addedVideoId => ({action:'ACTION_ADD_VIDEO', addedVideoId}))}
  };
  let rejected = false;
  const controller = {
    onSuccess(_command, response) { if (response?.error || response?.errorMetadata) rejected = true; },
    onServerError() { rejected = true; }
  };
  // The exported class name changes between YouTube builds. Match the
  // playlist command handler by its methods and registered endpoint instead.
  const modules = window.default_base_module_set || {};
  const handler = Object.values(modules).find(value =>
    typeof value === 'function' && typeof value.prototype?.resolveCommandAsync === 'function' &&
    value.instance?.commandResolverMap?.playlistEditEndpoint)?.instance;
  let timer;
  try {
    let completion;
    if (handler) {
      const request = handler.resolveCommandAsync(command, {form:{element:app}, commandController:controller});
      if (request?.handled === false) return 'unavailable';
      completion = request?.completion;
    } else {
      // Older app shells expose the same service through their action event.
      const detail = {actionName:'yt-service-request', optionalAction:false,
        args:[app, command, {}, controller], returnValue:[]};
      app.dispatchEvent(new CustomEvent('yt-action', {bubbles:true, composed:true, detail}));
      completion = detail.returnValue[0]?.ajaxPromise;
    }
    const deadline = new Promise(resolve => { timer = setTimeout(resolve, completion ? 15000 : 2000); });
    const response = await (completion ? Promise.race([completion, deadline]) : deadline);
    if (response?.error || response?.errorMetadata) rejected = true;
  } catch {
    // Even a lost response can mean the write took effect. Check the list.
  } finally { clearTimeout(timer); }
  return rejected ? 'rejected' : 'check';
}
