// These two functions are passed to executeScript and must be self-contained.
// First check the existing reader in the extension's isolated world. The
// resulting documentId pins the write to the exact document checked here.
export function checkRestoreTarget(ids, owner) {
  const reader = globalThis.WLReader;
  if (!reader?.watchLater?.() || typeof owner !== 'string' || !owner.trim() ||
      reader.pageState().signedOut || reader.ownerKey() !== owner || !Array.isArray(ids)) return null;
  const present = new Set(reader.rows().map(row => reader.videoId(row)));
  return [...new Set(ids)].filter(id => !present.has(id));
}

// Run once per distinct group in the companion page. YouTube handles the signed-in request.
// Never read credentials, navigate to a video or repeat an uncertain edit.
export async function addToWatchLater(ids) {
  // The isolated reader is unavailable in the page's MAIN world.
  const url = new URL(location.href);
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 ||
      ids.some(id => typeof id !== 'string' || !/^[\w-]{11}$/.test(id)) ||
      url.origin !== 'https://www.youtube.com' || !/^\/playlist\/?$/.test(url.pathname) ||
      url.searchParams.getAll('list').join() !== 'WL') return 'unavailable';
  const app = document.querySelector('ytd-app');
  if (!app) return 'unavailable';
  const command = {
    commandMetadata:{webCommandMetadata:{sendPost:true, apiUrl:'/youtubei/v1/browse/edit_playlist'}},
    playlistEditEndpoint:{playlistId:'WL',
      actions:[...new Set(ids)].map(addedVideoId => ({action:'ACTION_ADD_VIDEO', addedVideoId}))}
  };
  let rejected = false, acknowledged = false;
  function checkStatus(response) {
    if (response?.error || response?.errorMetadata ||
        (typeof response?.status === 'string' && response.status.startsWith('STATUS_') &&
         response.status !== 'STATUS_SUCCEEDED')) rejected = true;
    if (response?.status === 'STATUS_SUCCEEDED' || response?.playlistEditResults) acknowledged = true;
  }
  const controller = {
    onSuccess(commandOrResponse, response) { checkStatus(response ?? commandOrResponse); acknowledged = true; },
    onServerError() { rejected = true; }
  };
  // The exported class name changes between YouTube builds. Match the
  // playlist command handler by its methods and registered endpoint instead.
  let handler;
  try {
    const modules = window.default_base_module_set || {};
    handler = Object.values(modules).find(value =>
      typeof value === 'function' && typeof value.prototype?.resolveCommandAsync === 'function' &&
      value.instance?.commandResolverMap?.playlistEditEndpoint)?.instance;
  } catch { return 'unavailable'; }
  let timer;
  try {
    let completion;
    if (handler) {
      const request = handler.resolveCommandAsync(command, {form:{element:app}, commandController:controller});
      if (request?.handled === false) return 'unavailable';
      completion = request?.completion ?? (typeof request?.then === 'function' ? request : undefined);
    } else {
      // Older app shells expose the same service through their action event.
      const detail = {actionName:'yt-service-request', optionalAction:false,
        args:[app, command, {}, controller], returnValue:[]};
      app.dispatchEvent(new CustomEvent('yt-action', {bubbles:true, composed:true, detail}));
      if (!detail.returnValue.length && !acknowledged && !rejected) return 'unavailable';
      completion = detail.returnValue[0]?.ajaxPromise;
    }
    if (completion || (!acknowledged && !rejected)) {
      const deadline = new Promise(resolve => { timer = setTimeout(resolve, completion ? 15000 : 2000); });
      const response = await (completion ? Promise.race([completion, deadline]) : deadline);
      checkStatus(response);
    }
  } catch {
    // Even a lost response can mean the write took effect. Check the list.
  } finally { clearTimeout(timer); }
  // Acknowledgement permits the next distinct group, but only a fresh
  // playlist scan can verify membership, including after a lost reply.
  return rejected ? 'rejected' : acknowledged ? 'check' : 'uncertain';
}
