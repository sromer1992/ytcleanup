# YT Cleanup guide

[Install](../README.md#install) · [Update](#update-yt-cleanup) · [Remove](#remove-videos-in-bulk) · [Restore](#restore-removed-videos) · [Troubleshooting](#troubleshooting) · [How it works](how-it-works.md)

<a id="clear-out-watched-videos"></a>

## Remove videos in bulk

1. Tick the videos you want to remove or click **Watched → Select all matches** to select the ones you’ve already watched.
2. Click **Remove selected** and check the list. **Videos stay selected when you change filters**, even if you can’t see them.
3. If you want a copy of the links, click **Save links**. Click **Remove** to confirm.

Keep the YouTube tab visible until it’s done. Click **Stop after this video** to finish early.

## Restore removed videos

Removed something by mistake? Open **History** and click **Restore**. To add a few back in one go, tick them and click **Restore selected**.

YT Cleanup adds them back to Watch Later without playing them. YouTube treats them as new saves, so their position can change.

**History** only covers videos removed through YT Cleanup. **Clear history** deletes all those entries, including any hidden by your search. It leaves Watch Later alone.

## Filter by channel

Click the channel name under a video to show just that channel. Click it again to clear the filter.

For multiple channels, click **All channels**, tick the ones you want and click **Apply**. To group everything by channel, choose **Playlist order → Channel A–Z**.

Once the full playlist has loaded, removing the last video from a channel clears that channel’s filter.

## Mark videos as not watched

Tick the videos and click **Mark as not watched**. For one video, just click its playback status.

Your YouTube watch history stays the same. To undo it, click **Not watched** under the video or select a few and click **Restore YouTube status**.

<a id="sort-the-whole-playlist-without-an-export"></a>

## Sort by date added

Want to see what’s been sitting in Watch Later the longest? Click **Playlist order → Oldest added**. You don’t need Google Takeout for this.

**Sort on YouTube** reorders your entire playlist and can replace a custom order. To sort in YT Cleanup only, choose **Oldest known date** or **Newest known date**. Videos with missing dates go last.

<a id="track-new-saves-and-filter-by-date"></a>

## Filter by date

Open **Date added**, pick a preset or **Custom range** and click **Apply**. Choose **Unknown dates** to find videos with no recorded date.

Tracking is on by default. It works when you save videos on `www.youtube.com` in this Chrome profile, even with the YT Cleanup window closed. Dates can be missing for videos you saved on your phone or before installing YT Cleanup.

- To pause tracking, turn off **Track new saves in Chrome** and click **Apply**. You’ll keep the dates you already have.
- **Clear tracked dates → Apply** clears tracked dates for every YouTube account in this Chrome profile. You’ll keep any dates you imported.

### Optional import for older dates

1. In [Google Takeout](https://takeout.google.com/), deselect everything, then choose **YouTube and YouTube Music → playlists**. Create the export, then download and extract the ZIP.
2. Wait for Watch Later to finish loading. Open **Date added → Import older dates from Google Takeout → Import CSV**.
3. Select `Watch later-videos.csv` or `Watch later.csv`, check how many videos match and click **Apply**.

A new import replaces the previous one. If a video has two dates, YT Cleanup uses the later one.

## Troubleshooting

| What you’re seeing | What to do |
| --- | --- |
| Only part of Watch Later loaded | Scroll to the bottom of the YouTube tab, then click **Check again** in YT Cleanup. YouTube can hide private or deleted videos. |
| Removal stopped | Close any open YouTube menus and keep the tab visible. English menus work best. In v1.5.0, **Refresh** clears your filters and selection. |
| A restored video isn’t showing | Clear your filters and check **History** for **Restored**. Refresh before trying again. |
| A video you’ve seen says **No progress** | YouTube isn’t showing any progress for it. **Watched** means YouTube reports 100%. |

## Update YT Cleanup

1. Close YT Cleanup and [download the latest ZIP](https://github.com/sromer1992/ytcleanup/releases/latest/download/YT-Cleanup.zip).
2. Back up the old folder, then extract the new files to the same location.
3. Open `chrome://extensions` and click **Reload** on YT Cleanup.

Use the same folder and Chrome profile so you don’t lose your history, dates or playback marks.

<details>
<summary>Keyboard shortcuts</summary>

| Shortcut | Action |
| --- | --- |
| Shift + click | Select a range |
| Ctrl + A or ⌘ + A | Select all matches |
| / | Search |
| Esc | Close a dialog or clear the selection outside search |

</details>

<details>
<summary>What’s saved in Chrome?</summary>

Removal history, playback marks and dates stay in your Chrome profile. If you switch YouTube accounts, some history or dates can overlap. Use separate Chrome profiles to keep them apart.

YT Cleanup reads your Watch Later tab and checks playlist edits for new saves. It processes imported files locally. It doesn’t use analytics or send your playlist to an AI service.

[See how each feature works](how-it-works.md) for diagrams and links to the code.

To keep a copy of your removal history before uninstalling, open **History**, clear the search and click **Save links**.

</details>

<details>
<summary>Running from source</summary>

When you click **Load unpacked**, choose the `extension` folder containing `manifest.json`. No build step is needed.

For v1.5.0, run these commands from the repo with Node.js 22.7 or later and desktop Chrome installed.

```sh
npm install --no-save --package-lock=false playwright sharp
node --test tests/*.test.*
node tests/extension.cjs
```

Browser tests use sample playlists in a temporary Chrome profile. You’ll need PowerShell 7 on Windows or OpenSSL elsewhere. To test a saved English Watch Later menu, install Python 3 and set `SAVED_PLAYLIST` to the HTML file.

Run `node tools/icons.cjs` to rebuild the icons or `pwsh -File tools/package.ps1` to package and check the ZIP.

</details>

[Release notes](https://github.com/sromer1992/ytcleanup/releases/latest) · [List Video icon by Lucide](https://lucide.dev/icons/list-video) ([ISC licence](../extension/icons/lucide-LICENSE.txt))
