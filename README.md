# YT Cleanup

Browse Watch Later in a separate Chrome window. Filter by channel, date added or playback progress, remove videos in bulk and restore one or more videos from your local removal history.

YT Cleanup follows the light or dark appearance of its YouTube tab. Change **Appearance** on YouTube to switch themes. The manager remembers the last theme while it waits for the playlist to load.

## Install

1. Use Chrome 116 or later on a computer. If you downloaded the ZIP, extract it to a folder you plan to keep.
2. Enter `chrome://extensions` in Chrome’s address bar and turn on **Developer mode**.
3. Choose **Load unpacked** and select the folder containing `manifest.json`. For a Git clone or GitHub’s **Download ZIP**, choose the `extension` subfolder. For the packaged `YT Cleanup-1.5.0.zip`, select the extracted folder itself.
4. Open the Extensions menu, pin **YT Cleanup**, then click its button. Sign into the YouTube account you want to manage in the same Chrome profile.

[Google’s illustrated installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) also covers pinning and reloading.

### Updating an unpacked copy

Finish any pending operation and close the manager window. If updating from a ZIP, copy its extracted files into the folder Chrome already uses. Skip copying if that folder was updated in place. In `chrome://extensions`, click **Reload** on the existing extension, which may still say **LaterGrid**. Reopen **YT Cleanup** from the toolbar. Keep the same folder and Chrome profile to preserve local data.

## Mark videos as not watched

Click a video’s playback label or select several thumbnails and choose **Mark as not watched**. The **Not watched** filter appears when you have marked videos. These marks persist across refreshes and hide the original progress in YT Cleanup until you restore it. They leave your YouTube history and recommendations alone.

Use **Undo** immediately, click **Not watched** under a video, or select a group of marked videos and choose **Restore YouTube status**. To restore all of them, open **Not watched** with no other filters or selections, then select all matches.

## Filter by channel

Click the channel under a video to isolate it. Click again to clear that filter. To include several creators, open **All channels**, search by name or handle, tick the channels you want, then choose **Apply**. YT Cleanup uses channel links where available to distinguish identical display names. It falls back to the displayed name if the page omits the link.

After a removal, YT Cleanup drops any selected channel whose last video you removed. If none of the selected channels remain, the filter returns to **All channels**. Other filters stay in place. This check uses the whole loaded playlist, including videos hidden by your filters, and waits for a complete scan.

## Sort the whole playlist without an export

Open the **Playlist order** menu and choose **Newest added** or **Oldest added**. These use YouTube’s own date-added order and include older videos whose dates are unknown. Sorting does not reveal their individual dates.

If YT Cleanup can verify the current date order of a fully loaded playlist, it can reverse it locally. If the YouTube setting needs to change, YT Cleanup asks you first. **Sort on YouTube** affects the entire playlist, including filtered-out videos, and may replace a custom order across devices. Cancel to leave the order as it was. **Playlist order** shows the current order on YouTube. It cannot recover a previous custom order.

The automatic sort needs a recognizable English YouTube menu. If it cannot verify the change, check the YouTube tab, choose **Sort by → Date added (newest)** or **Date added (oldest)** there if available, then **Refresh** in YT Cleanup. **Playlist order** and **Reverse order** work locally even when YouTube's date menu is missing.

## Track new saves and filter by date

Tracking is on by default. Save a video to Watch Later on **www.youtube.com** in the same Chrome profile, even with YT Cleanup closed. Open YT Cleanup or click **Refresh**. The card shows the day of the save as observed by Chrome. Hover over the date to see its source.

- Open **Date added** to check how many dates are available. Pick a preset or enter a start date, an end date, or both. Choose **Apply**. Ranges include both endpoints in local calendar days and skip undated videos. **Unknown dates** finds these videos.
- **Newest known date** and **Oldest known date** sort locally using recorded and imported dates. Both put missing dates last. When two dates exist for a video, YT Cleanup uses the later one and prefers the export on a tie.
- To pause, switch off **Track new saves in Chrome** and choose **Apply**. Existing dates stay available. **Clear tracked dates → Apply** deletes automatic dates for all YouTube accounts in this Chrome profile. Imported dates are stored separately.

Dates from before installation, other devices, other profiles, the mobile app or paused tracking can be missing. A scan never assigns today's date to existing videos. Saves and removals that Chrome misses can leave a date missing or stale, especially if a video is removed and re-added elsewhere.

### Optional import for older dates

YouTube’s playlist page does not reliably expose individual save dates. For historical coverage, import the [playlist video timestamp from Google’s export](https://developers.google.com/data-portability/schema-reference/youtube).

1. Visit [Google Takeout](https://takeout.google.com/) with the same account. Deselect all, choose **YouTube and YouTube Music**, and under the included data select **playlists**. Create the export, download it once ready, and extract the ZIP.
2. Open **Date added → Import older dates from Google Takeout → Import CSV**. In the export’s playlists folder, select **Watch later-videos.csv** or the older **Watch later.csv**. Check the filename carefully. Different playlists can have identical columns.
3. Check the matching count and choose **Apply**. **Any date** saves the dates without narrowing the list. Applying a new file replaces the previous import for this profile or playlist owner.

Only IDs in the loaded playlist are matched, so finish loading your list first. To forget an import, expand **Import older dates from Google Takeout** and choose **Clear imported dates → Apply**.

Channel and date filters work together with search and playback filters. Selections persist across filters, including when you mark videos or review removals. The selection bar shows how many selected items are currently hidden.

## Clear out watched videos

1. YT Cleanup opens a window with the manager and a YouTube Watch Later tab. Leave both open. Click **YouTube** to check the active account before making changes.
2. Choose **Watched** and **Select all matches**, or click individual thumbnails. Click a video title or its play icon to watch it in a separate tab.
3. Click **Remove selected**. Check the titles, including any selected under a different filter. **Save links** optionally downloads a text file of the reviewed titles and URLs.
4. Click **Remove** in the dialog. YT Cleanup switches to the YouTube tab so the menus can open. Leave it visible. A progress panel on YouTube shows which video is being processed. Use **Stop after this video** to end the batch early. Each removal changes your playlist immediately and there is no bulk undo. YT Cleanup switches back to the grid when it finishes if you stayed on the YouTube tab.
5. Use **Refresh** to check YouTube’s latest list or progress. Refresh clears your selection and filters.

| Shortcut | Action |
| --- | --- |
| Shift + click | Select or deselect a range in the current order |
| Ctrl + A or ⌘ + A | Select every eligible match, including offscreen videos |
| / | Focus search |
| Esc | Dismiss an open dialog or clear the selection outside search |

## Restore removed videos

1. Open **History** in the toolbar or **View history** after a removal. Search by title, channel or video ID. The most recent removals appear first.
2. Click **Restore** beside one video, or tick several and click **Restore selected**. **Select all** includes videos below the fold. While searching, **Select matches** applies to the search results. Selections carry across searches, and the count shows how many are hidden. Click **Clear** to deselect everything.
3. Leave the YouTube tab open. YT Cleanup sends one playlist edit for the selected videos, skips duplicates and videos already in Watch Later, and reloads the playlist once in the background. No watch pages open and playback never starts.
4. Check the **Restored** labels. Videos the playlist could not confirm stay selected for review. The grid updates automatically. Active filters can hide restored videos.

Restoring saves the video again. YouTube determines the new position and save date. History keeps the original removal entry. If the save cannot be confirmed, refresh the playlist before trying again. A video that is private, deleted or unavailable may be impossible to restore. Clicking a thumbnail or title still opens YouTube if you want to view the video.

YT Cleanup uses Chrome’s `scripting` permission for **Restore** and **Restore selected**. It checks the companion tab, the playlist and its owner link when available, then asks YouTube’s own page to add the selected videos. YouTube can change this page action, so YT Cleanup checks the updated playlist before reporting success. It never automatically retries a save.

History starts with version 1.3. It records each confirmed removal made in YT Cleanup, including completed removals in a stopped batch. Earlier removals and actions performed directly on YouTube are unavailable. The video ID, title, channel, duration and removal time stay in this Chrome profile, grouped by playlist owner when YouTube provides an owner link. If that link is missing, accounts in the same Chrome profile can share history.

**Save links** exports all matching history entries to a text file. If storage fills up, save the links before closing the window. **Clear history** asks for confirmation and erases the full local history for this playlist, including entries outside your search. It leaves Watch Later and your YouTube viewing history alone. Export a copy before uninstalling the extension.

## What the grid shows

- **Watched** means a 100% playback marker. **In progress** shows the percentage YouTube reports. To find nearly finished videos, choose **In progress** and sort by **Most watched**.
- **No progress** means YouTube shows no progress bar or reports zero. Previously watched videos can appear here, for example after clearing history. [YouTube explains how progress bars work](https://support.google.com/youtube/answer/7174115).
- Durations and total running time include video lengths YouTube hides on thumbnails if the timestamps agree. Unavailable videos and duplicate or missing IDs are excluded from bulk actions. YouTube may hide private or deleted videos entirely.
- If YouTube explicitly reports hidden unavailable videos and the list has finished loading, the summary shows the visible count, playlist total and difference. Hidden videos stay outside selections. If a page is still pending or the difference is unexplained, switch to the YouTube tab, scroll down to load more and use **Check again** in YT Cleanup. That checks the existing page and keeps matching selections.
- YT Cleanup uses the row’s three-dot menu even when a separate quick-delete button appears beside it. Close any open YouTube menus before starting a batch. A missing or ambiguous menu stops the operation without clicking a trash icon.
- A menu that stays closed is distinct from a menu with an unrecognized label. YT Cleanup skips hidden menu copies. If the batch stops, check YouTube for open dialogs or other extensions changing the menu, then refresh to verify the remaining videos. English menus are best supported.

## How it works

The [YouTube Data API does not support Watch Later](https://developers.google.com/youtube/data/revision_history). YT Cleanup reads the signed-in playlist page and uses the same [Remove from Watch Later action](https://support.google.com/youtube/answer/56101) offered in each video’s menu. It verifies that the selected ID disappears and the displayed row count decreases. Refresh to confirm the change persisted on YouTube.

The extension has no separate login, remote code, analytics or backend. It loads thumbnails from YouTube’s image service. The CSV is parsed locally. The companion tab ID stays in session storage. **Save links** downloads selected titles and links on request.

YT Cleanup uses Chrome’s [webRequest](https://developer.chrome.com/docs/extensions/reference/api/webRequest) and [storage](https://developer.chrome.com/docs/extensions/reference/api/storage) permissions with access limited to www.youtube.com. A non-blocking listener observes the desktop site's playlist edit endpoint. It reads the request body in memory to identify Watch Later additions and removals. It never requests headers, modifies a request or saves the raw body. It records a video ID and local calendar day for a recognized addition with an HTTP success response. This cannot verify the contents of YouTube's response. The grid only shows the date when the ID also appears in the scanned playlist. YouTube changes can interrupt tracking.

The tracking preference and dates stay in this browser. Dates are keyed by video ID across the Chrome profile. A matching scan links a tracked date to the playlist owner when available. Switching YouTube accounts within a profile can mix up dates for the same video. YT Cleanup stores manual marks and imported dates by playlist owner link where available, otherwise by profile. Use separate Chrome profiles for separate accounts. Confirmed YT Cleanup removals clear those videos' local marks and dates. Some removals on YouTube omit the video ID, so old tracked dates can remain until cleared.

## Icon credit

The toolbar and manager use [List Video](https://lucide.dev/icons/list-video), © 2026 Lucide Icons and Contributors, under the [ISC licence](https://lucide.dev/license). The adaptation adds a coral background, a filled play symbol and heavier strokes for small sizes. The copyright and permission notices are included in `extension/icons/lucide-LICENSE.txt` and in the packaged extension’s `icons` folder.

## Development

The extension runs directly from `extension` without a build step. For local browser tests and icon generation, run `npm install --no-save --package-lock=false playwright sharp`. Run `node tools/icons.cjs` to rebuild PNGs from `extension/icons/mark.svg`. To create and verify a runtime ZIP, use `pwsh -File tools/package.ps1`.

## Verification

To exercise the menu from a local English Watch Later page saved with its menu closed, set `SAVED_PLAYLIST` to the HTML path before running the Chrome test. This option needs Python 3. The test reads only a sanitized menu structure into the test page. It uses synthetic playlist entries and runs no saved scripts.

The project tests use simulated playlists without account access. Run `node --test tests/*.test.*` for the unit tests using Node 22.7 or later. With Playwright installed and desktop Chrome available, `node tests/extension.cjs` loads the unpacked extension in a disposable browser profile. It routes mock edits to a loopback HTTPS server and blocks external DNS. A temporary certificate is generated in memory using PowerShell 7 on Windows or OpenSSL elsewhere. Set `COLD_START=1` to test a suspended worker. The tests and sample artwork are separate from the runtime ZIP.
