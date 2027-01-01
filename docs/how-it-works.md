# How YT Cleanup works

YT Cleanup opens two tabs in one window. The manager shows your videos and keeps track of your selections. The extension reads and updates Watch Later through the YouTube tab, using the account you’re signed in to.

The code links point to [v1.5.0](https://github.com/sromer1992/ytcleanup/releases/tag/v1.5.0). Sections marked **v1.6.1 preview** describe changes that haven’t been released yet.

[Load Watch Later](#load-watch-later) · [Filter and select](#filter-and-select-videos) · [Detect subjects](#detect-subjects) · [Date added](#track-the-date-added)

[Mark as not watched](#mark-as-not-watched) · [Remove videos](#remove-selected-videos) · [Interrupted removals](#interrupted-removals) · [Restore videos](#restore-from-history)

## Load Watch Later

![The extension opens the manager, reads the Watch Later tab and builds a grid of video cards.](diagrams/load.svg)

Clicking the extension icon runs [`openManager()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/background.js#L6-L23). If YT Cleanup is already open, Chrome brings that window to the front.

When the manager loads, [`session.js`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/session.js#L41-L69) opens Watch Later and sends a scan request. [`loadAll()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/reader.js#L190-L250) scrolls down as YouTube loads more rows. [`readRow()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/reader.js#L134-L160) gets each video’s ID, title, channel, duration and playback progress. The [manager](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/manager.js#L245-L262) builds the grid in batches so you can browse a long list.

**v1.6.1 preview** — If loading stalls, the reader scrolls up and back down to trigger the next page. It can briefly bring the YouTube tab forward.

## Filter and select videos

![The manager filters loaded videos and saves the IDs of the selected matches.](diagrams/filter.svg)

Choose a channel and **Watched**. [`filterLibrary()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/library.js#L41-L68) checks the channel, date range and search terms, then keeps the watched videos. Sorting changes the order of those results.

**Select all matches** includes videos further down the list. It skips unavailable videos and duplicate or missing IDs. [`setSelection()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/library.js#L80-L86) remembers video IDs, so changing the filter can hide a selected video without deselecting it. The [review dialog](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/manager.js#L486-L495) counts those hidden selections before you confirm.

## Detect subjects

**v1.6.1 preview** — Automatic subject detection is off by default.

![The title My camera setup matches the word camera and gets the Photography and Videography label.](diagrams/subjects.svg)

When you turn on **Automatic subject detection** in **Settings**, `detectSubjects()` in `subjects.js` checks the title against English keywords and phrases. For example, “My camera setup” matches **Photography & Videography**. A title can match several subjects.

If the title gives no clues, the code checks known channel names, then keywords in the channel name. Anything left goes under **Uncategorised**. You can correct a label or choose **Use automatic** to go back to the rules. It all runs locally without an AI service.

## Track the date added

![Chrome observes a Watch Later save, records the local day and matches it to the video ID.](diagrams/dates.svg)

With tracking on, [`tracker.js`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/tracker.js#L56-L84) watches for Watch Later saves on desktop YouTube, even when the manager is closed. If the request gets a successful HTTP response, Chrome stores the video ID and the local day of the save. On the next scan, the [tracker](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/tracker.js#L89-L104) matches that ID to the playlist.

YouTube can sort older videos by date without showing the day you saved each one. If Chrome missed a save, the date stays unknown unless you [import older dates](guide.md#optional-import-for-older-dates). When both dates exist, [`prepare()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/library.js#L27-L34) uses the later one.

## Mark as not watched

![A video with 100 percent YouTube progress displays as Not watched in YT Cleanup after a local mark.](diagrams/unwatched.svg)

[`markVideos()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/manager.js#L77-L89) adds the video ID to a set of [local preferences](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/preferences.js#L4-L12). When the grid is built, [`prepare()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/library.js#L22-L26) keeps YouTube’s original progress and displays zero for marked videos.

**Restore YouTube status** removes the mark. Neither action changes your watch history on YouTube.

## Remove selected videos

![The manager reviews the selection, uses each video’s YouTube menu and saves confirmed removals in local history.](diagrams/remove.svg)

After you confirm, [`removeBatch()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/library.js#L94-L116) processes one video at a time. Keep the YouTube tab visible so the menus can open.

1. [`bridge.js`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/bridge.js#L84-L101) checks that the ID came from the scan and the playlist owner still matches.
2. [`remove.js`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/remove.js#L168-L179) finds the matching row and clicks **Remove from Watch later** in its three-dot menu.
3. [`confirmRemoval()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/remove.js#L92-L111) checks that the ID is gone and the list has one fewer row for at least 350 milliseconds.
4. Only then does the [manager](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/manager.js#L611-L625) deselect that ID and call [`recordRemoval()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/history.js#L13-L24). Chrome saves the video details and removal time so you can restore it later.

**v1.6.1 preview** — The check also handles new rows loading during removal. It verifies that the other videos remain in order.

## Interrupted removals

![Of 64 selected videos, 21 removals are confirmed before the batch stops. The remaining 43 stay selected.](diagrams/interrupted.svg)

Say you select **64 videos** and stop after **21 confirmed removals**. The [manager](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/manager.js#L611-L652) has removed those 21 IDs from the selection, leaving **43 selected**. **Stop after this video** lets the current check finish. If YouTube’s reply is unclear, the extension stops without repeating the click.

In **v1.5.0**, [a fresh scan](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/manager.js#L321-L330) clears the selection and filters. If the extension asks you to refresh, check which videos are still in Watch Later before selecting them again.

**v1.6.1 preview** — The manager reloads Watch Later automatically. If only part of the playlist loads, `reconcileSelection()` in `view.js` keeps unseen IDs pending until it can check them. You review and confirm the remaining videos before another batch starts.

## Restore from history

![Choose removed videos in History, add them back through YouTube and check the refreshed playlist.](diagrams/restore.svg)

Choose **Restore** or **Restore selected** in **History**. [`checkRestoreTarget()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/restore.js#L4-L12) checks the playlist and owner, removes duplicate IDs and skips videos already in Watch Later.

[`addToWatchLater()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/restore.js#L16-L27) uses YouTube’s own `ACTION_ADD_VIDEO` command without opening or playing the videos. [`restoreVideos()`](https://github.com/sromer1992/ytcleanup/blob/v1.5.0/extension/manager.js#L559-L575) reloads Watch Later and counts the IDs it can find. A restored video counts as a new save. YouTube decides where it goes in the playlist.

**v1.6.1 preview** — For larger selections, the manager sends up to 50 distinct IDs per group before checking the updated playlist.

[Back to the YT Cleanup guide](guide.md)
