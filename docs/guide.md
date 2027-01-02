# YT Cleanup guide

[Download and install](../README.md#install) · [Remove videos](#clear-out-watched-videos) · [Restore videos](#restore-removed-videos) · [Filter by channel](#filter-by-channel) · [Filter by date](#track-new-saves-and-filter-by-date)

## Install from GitHub

If you downloaded **YT-Cleanup.zip** from [Releases](https://github.com/sromer1992/ytcleanup/releases/latest), choose the extracted folder when you click **Load unpacked**. If you used **Code → Download ZIP** or cloned the repo, choose the `extension` subfolder instead. The folder you choose should contain `manifest.json`.

YT Cleanup opens in a separate window and follows YouTube’s light or dark theme. Leave the Watch Later tab open while you use it.

## Update YT Cleanup

1. Close the YT Cleanup window and [download the latest ZIP](https://github.com/sromer1992/ytcleanup/releases/latest/download/YT-Cleanup.zip).
2. Extract the ZIP to a new folder. Keep a backup of the old extension folder. Replace only the unpacked extension folder with the new one at the same path. Leave the rest of the project alone if you’re running from source.
3. Open `chrome://extensions` and click **Reload** on YT Cleanup.

Keep the same folder and Chrome profile to keep your history, dates and playback marks.

## Mark videos as not watched

Click a video’s playback label or select several thumbnails and choose **Mark as not watched**. The **Not watched** filter appears when you have marked videos. These marks persist across refreshes and hide the original progress in YT Cleanup until you restore it. They leave your YouTube history and recommendations alone.

Use **Undo** immediately, click **Not watched** under a video, or select a group of marked videos and choose **Restore YouTube status**. To restore all of them, open **Not watched** with no other filters or selections, then select all matches.

## Filter by subject

Open the **Settings** gear, turn on **Automatic subject detection** and click **Save**. It starts off. YT Cleanup checks titles for English words and phrases, then uses the channel name if the title gives no clues. It runs on your device without an API key. It can miss videos or suggest the wrong subject.

Choose **All subjects** and tick one or more subjects. Click **Apply** to see videos matching any of them. The counts reflect your other filters. A video can appear under several subjects, but you can only select it once. **Uncategorised** includes videos without a match.

Click the subject below a video to change it. Tick the labels you want, or type a new one and click **Add**, then **Save**. You can reuse your custom labels on other videos. Choose **Use automatic** and **Save** to undo a correction. Editing needs a verified playlist owner and a unique, available video.

Turning the setting off clears just the subject filter and hides the labels. Your corrections stay in this Chrome profile for the same YouTube account. Removing a video with YT Cleanup clears its correction.

## Filter by channel

Click the channel under a video to isolate it. Click again to clear that filter. To include several creators, open **All channels**, search by name or handle, tick the channels you want, then choose **Apply**. YT Cleanup uses channel links where available to distinguish identical display names. It falls back to the displayed name if the page omits the link.

After a removal, YT Cleanup drops any selected channel whose last video you removed. If none of the selected channels remain, the filter returns to **All channels**. Other filters stay in place. This check uses the whole loaded playlist, including videos hidden by your filters, and waits for a complete scan.

## Sort the whole playlist without an export

Open the **Playlist order** menu and choose **Newest added** or **Oldest added**. These use YouTube’s own date-added order and include older videos whose dates are unknown. Sorting does not reveal their individual dates.

If YT Cleanup can verify the current date order of a fully loaded playlist, it can reverse it locally. If the YouTube setting needs to change, YT Cleanup asks you first. **Sort on YouTube** affects the entire playlist, including filtered-out videos, and may replace a custom order across devices. Cancel to leave the order as it was. **Playlist order** shows the current order on YouTube. It cannot recover a previous custom order.

The automatic sort looks for a known date label in the dropdown or the newer chip menu. Translations and layouts can vary. If it cannot verify the change, check the YouTube tab, choose **Sort by → Date added (newest)** or **Date added (oldest)** there if available, then **Refresh** in YT Cleanup. **Playlist order** and **Reverse order** work locally even when YouTube's date menu is missing.

## Track new saves and filter by date

Tracking is on by default. Save a video to Watch Later on `www.youtube.com` in the same Chrome profile, even with YT Cleanup closed. Open YT Cleanup or click **Refresh**. The card shows the day of the save as observed by Chrome. Hover over the date to see its source.

- Open **Date added** to check how many dates are available. Pick a preset or enter a start date, an end date, or both. Choose **Apply**. Ranges include both endpoints in local calendar days and skip undated videos. **Unknown dates** finds these videos.
- **Newest known date** and **Oldest known date** sort locally using recorded and imported dates. Both put missing dates last. When two dates exist for a video, YT Cleanup uses the later one and prefers the export on a tie.
- To pause tracking for this Chrome profile, switch off **Track new saves in Chrome** and choose **Apply**. **Clear tracked dates → Apply** clears dates associated with the current playlist. Imported dates are separate. Each profile has its own data. Use separate Chrome profiles if you switch accounts.

Dates from before installation, other devices, other profiles, the mobile app or paused tracking can be missing. A scan never assigns today's date to existing videos. Saves and removals that Chrome misses can leave a date missing or stale, especially if a video is removed and re-added elsewhere.

### Optional import for older dates

YouTube’s playlist page does not reliably expose individual save dates. For historical coverage, import the [playlist video timestamp from Google’s export](https://developers.google.com/data-portability/schema-reference/youtube).

1. Visit [Google Takeout](https://takeout.google.com/) with the same account. Deselect all, choose **YouTube and YouTube Music**, and under the included data select **playlists**. Create the export, download it once ready, and extract the ZIP.
2. Open **Date added → Import older dates from Google Takeout → Import CSV**. In the export’s playlists folder, select **Watch later-videos.csv** or the older **Watch later.csv**. Check the filename carefully. Different playlists can have identical columns.
3. Check the matching count and choose **Apply**. **Any date** saves the dates without narrowing the list. Applying a new file replaces the previous import for this profile or playlist owner.

If the same video has conflicting save dates, you’ll see a warning and the latest day will be used. Only IDs in the loaded playlist are matched, so finish loading your list first. To forget an import, expand **Import older dates from Google Takeout** and choose **Clear imported dates → Apply**.

You can combine channel, subject and date filters with search and playback filters. Selections persist across filters, including when you mark videos or review removals. The selection bar shows how many selected items are currently hidden.

## Clear out watched videos

1. YT Cleanup opens a window with the manager and a YouTube Watch Later tab. Leave both open. Click **YouTube** to check the active account before making changes.
2. Choose **Watched** and **Select all matches**, or click individual thumbnails. Click a video title or its play icon to watch it in a separate tab.
3. Click **Remove selected**. Check the titles, including any selected under a different filter. **Save links** optionally downloads a text file of the reviewed titles and URLs.
4. Check the number on the confirmation button, such as **Remove 3**, before clicking it. Keep the YouTube tab visible. **Stop after this video** ends the batch after the current video. Changes happen as each item is removed. You can restore one or more videos from **History**.
5. YT Cleanup refreshes Watch Later automatically. If the batch stops, the remaining videos stay selected. Review them and click **Remove selected** when you’re ready. Removal never restarts on its own.

YT Cleanup scrolls to the end of Watch Later for you. If loading stalls, it retries and may briefly show the YouTube tab before returning to the grid. If some videos still haven’t loaded, choose **Check again** to continue from the same page. If the connection fails, use **Refresh**. It keeps the unfinished selection in this window for the same account. **Clear** drops the selection. Outside an interrupted batch, **Refresh** resets your selection and filters.

For large lists, use **Previous** and **Next** to move between pages. Each page shows up to 240 videos, 100 channels or 100 review entries. **Select all matches** and **Save links** include matches on other pages. Check the full count before confirming.

| Shortcut | Action |
| --- | --- |
| Shift + click | Select or deselect a range in the current order |
| Ctrl + A or ⌘ + A | Select every eligible match, including offscreen videos |
| / | Focus search |
| Esc | Dismiss an open dialog or clear the selection outside search |

## Restore removed videos

1. Open **History** in the toolbar or **View history** after a removal. Search by title, channel or video ID. The most recent removals appear first.
2. Click **Restore** beside one video, or tick several and click **Restore selected**. **Select all** includes videos below the fold. While searching, **Select matches** applies to the search results. Selections carry across searches, and the count shows how many are hidden. Click **Clear** to deselect everything.
3. Leave the YouTube tab open. The extension skips duplicate IDs and videos already present. It restores up to 50 videos at a time. If YouTube stops responding or rejects a group, it stops and checks what made it back. The extension never starts playback or retries a write automatically.
4. Check the **Restored** labels. Videos the playlist could not confirm stay selected for review. The grid updates automatically. Active filters can hide restored videos.

Restoring saves the video again. YouTube determines the new position and save date. History keeps the original removal entry. If the save cannot be confirmed, refresh the playlist before trying again. A video that is private, deleted or unavailable may be impossible to restore. Clicking a thumbnail or title still opens YouTube if you want to view the video.

YT Cleanup uses Chrome’s `scripting` permission for **Restore** and **Restore selected**. It checks the companion tab, the playlist and the owner link before each group, then asks YouTube’s own page to add the selected videos. YouTube can change this page action, so YT Cleanup checks the updated playlist before reporting success. It never automatically retries a save.

Without a verified owner, you can browse the playlist, but YT Cleanup disables changes to YouTube. Check that you’re signed in and refresh. Older history without an owner stays separate from identified accounts.

History starts with version 1.3. It records each confirmed removal made in YT Cleanup, including completed removals in a stopped batch. Earlier removals and actions performed directly on YouTube are unavailable. The video ID, title, channel, duration and removal time stay in this Chrome profile, grouped by playlist owner when YouTube provides an owner link.

**Save links** exports all matching history entries to a text file. YT Cleanup reserves room for dates and settings. If a new entry would push extension storage above 8 MiB, it keeps the entry in memory and warns you. Save those links before closing the window. **Clear history** asks for confirmation and erases the full local history for this playlist, including entries outside your search. It leaves Watch Later and your YouTube viewing history alone. Export a copy before uninstalling the extension.

## What the grid shows

- **Watched** means a 100% playback marker. **In progress** shows the percentage YouTube reports. To find nearly finished videos, choose **In progress** and sort by **Most watched**.
- **No progress** means YouTube shows no progress bar or reports zero. Previously watched videos can appear here, for example after clearing history. [YouTube explains how progress bars work](https://support.google.com/youtube/answer/7174115).
- Durations and total running time include video lengths YouTube hides on thumbnails if the timestamps agree. Unavailable videos and duplicate or missing IDs are excluded from bulk actions. YouTube may hide private or deleted videos entirely.
- If YouTube explicitly reports hidden unavailable videos and the list has finished loading, the summary shows the visible count, playlist total and difference. Hidden videos stay outside selections. If a page is still pending or the difference is unexplained, use **Check again** to continue loading. If YouTube still won’t load more, check its tab for an error or sign-in prompt. That checks the existing page and keeps matching selections.
- YT Cleanup uses the row’s three-dot menu even when a separate quick-delete button appears beside it. Close any open YouTube menus before starting a batch. A missing or ambiguous menu stops the operation without clicking a trash icon.
- A menu that stays closed is distinct from a menu with an unrecognized label. YT Cleanup skips hidden menu copies. If the batch stops, check YouTube for open dialogs or other extensions changing the menu, then review the remaining selection. English menus are best supported.

## How it works

The [YouTube Data API does not support Watch Later](https://developers.google.com/youtube/data/revision_history). YT Cleanup reads the signed-in playlist page and uses the same [Remove from Watch Later action](https://support.google.com/youtube/answer/56101) offered in each video’s menu. It checks that the selected video disappears while other playlist rows stay in order, including when another page of videos loads. After the batch, it reloads the playlist from YouTube.

The extension has no separate login, remote code, analytics or backend. It loads thumbnails from YouTube’s image service. The CSV is parsed locally. The companion tab ID stays in session storage. **Save links** downloads selected titles and links on request.

YT Cleanup uses three Chrome permissions with host access limited to `www.youtube.com`.

- **storage** saves history and tracked dates locally. The manager also uses local storage for imported dates, manual marks and appearance.
- **webRequest** watches for additions and removals on YouTube’s playlist edit endpoint. It reads request bodies in memory without modifying requests. It does not request headers or save raw bodies. As Chrome can suspend the background worker, pending edit IDs, dates, owner information and request metadata are held temporarily in session storage.
- **scripting** checks the current playlist and calls YouTube’s save action in that same document when you restore videos.

YouTube may not identify the account behind a save on another page. Dates can stay provisional until a playlist containing that video loads. A successful HTTP status alone does not guarantee an edit succeeded. A verified full scan can clear old dates for videos that are no longer present. See the [privacy policy](../PRIVACY.md) for storage and deletion details.

## Icon credit

The toolbar and manager use [List Video](https://lucide.dev/icons/list-video), © 2026 Lucide Icons and Contributors, under the [ISC licence](https://lucide.dev/license). The adaptation adds a coral background, a filled play symbol and heavier strokes for small sizes. The copyright and permission notices are included in `extension/icons/lucide-LICENSE.txt` and in the packaged extension’s `icons` folder.

## Development

Run the extension directly from `extension` with **Load unpacked**. There is no build step. For tests and packaging use Node 22.13 or newer, desktop Chrome and `npm ci`. Run `npm run icons` to regenerate icons. Run `npm run package` to build `dist/YT-Cleanup.zip`. Both the source code and ZIP include the [MIT licence](../LICENSE) and Lucide notice.

## Verification

To exercise the menu from a local English Watch Later page saved with its menu closed, set `SAVED_PLAYLIST` to the HTML path before running the Chrome test. This option needs Python 3. The test reads only a sanitized menu structure into the test page. It uses synthetic playlist entries and runs no saved scripts.

Run `npm test` for the unit tests, `npm run test:fixture` for the optional Python 3 menu tests and `npm run test:zip` to exercise the packaged extension in a disposable Chrome profile. The test routes requests to local fixtures and a loopback HTTPS server. It generates a temporary certificate in memory. No signed-in YouTube session is used. Set `COLD_START=1` to test worker suspension or `PREVIEW=1` to save test screenshots to `dist/previews`. See the [release checklist](release.md) for store assets and packaging.
