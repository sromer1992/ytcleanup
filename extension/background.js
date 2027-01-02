importScripts('tracker.js');
WLTracker.install();

const managerURL = chrome.runtime.getURL('manager.html');

async function openManager() {
  const [existing] = await chrome.runtime.getContexts({
    contextTypes: ['TAB'], documentUrls: [managerURL]
  });
  if (existing) {
    try {
      await chrome.tabs.update(existing.tabId, {active: true});
      await chrome.windows.update(existing.windowId, {focused: true});
      return;
    } catch { /* The manager was closed in the meantime. */ }
  }
  await chrome.windows.create({url: managerURL, type: 'normal', focused: true});
}

let opening;
chrome.action.onClicked.addListener(() => {
  opening ??= openManager()
    .catch(() => console.warn('YT Cleanup could not open. Try the toolbar button again.'))
    .finally(() => { opening = null; });
});
