# YT Cleanup privacy policy

YT Cleanup lets you manage your YouTube Watch Later playlist in Chrome. It works with the YouTube account signed in to your browser. It has no separate account, analytics or developer server.

## What the extension uses

- **Watch Later.** When you open YT Cleanup, it reads the playlist page in a companion tab. It uses the visible owner link, video IDs, titles, channels, thumbnails, durations and playback progress to display and filter the list.
- **Optional subjects.** Subject detection starts off. When enabled, it matches titles and channel names against rules on your device. It sends no extra requests. Automatic suggestions stay in memory. Corrections and custom labels are stored locally by playlist owner and video ID.
- **Changes you request.** Removing, restoring and changing the order of videos uses YouTube in that tab. YouTube receives those actions. Chrome loads thumbnails from YouTube’s image service. Clicking a video opens YouTube.
- **Save dates.** Tracking is on by default. The extension observes playlist edits on www.youtube.com in this Chrome profile, including when the manager window is closed. It checks the request body in memory for additions to or removals from Watch Later. It does not store the raw body, read your password or request your cookie headers. It keeps the video ID, local date and playlist owner link when available. Chrome session storage can temporarily hold the request ID, expiry time, owner and pending video edits across worker restarts. Pending edits expire after ten minutes and are discarded when next checked or when the browser session ends.
- **Imported dates.** If you choose a Google Takeout file, the extension reads it locally. It keeps only matching video IDs and dates when you apply the import.
- **Removal history.** The extension saves the ID, title, channel, duration, removal time and available playlist owner link for videos it removes. It saves these details just before each removal, then deletes them if the video is still in your playlist. If storage is nearly full, new recovery links may only last until the window closes. Use **Save links** to keep a copy.

## Storage and control

History, dates, manual playback marks, subject corrections, the last theme and settings stay in this Chrome profile. The companion tab ID is kept for the manager session. YT Cleanup does not sync these records to a developer server, sell data or send your playlist to an AI service. It uses data only to provide the playlist features described here.

Use separate Chrome profiles if you switch YouTube accounts. An edit observed outside the Watch Later page may have no account identifier. A matching playlist scan can associate it with a playlist later. Some older records may also lack an owner.

- Turn off **Automatic subject detection** in Settings to hide labels and keep your corrections. To remove a correction, click the video’s subject and choose **Use automatic** then **Save**.
- Open **Date added** to pause tracking for this profile, clear tracked dates for this playlist or clear imported dates. Click **Apply**. Pausing keeps existing records.
- Use **Restore YouTube status** to clear local marks. Marking a video as not watched in the extension leaves YouTube watch history alone.
- Use **History → Clear history** to clear this playlist’s removal history, including entries outside a search. This does not change the playlist.
- Local records stay until removed, cleared or the extension is uninstalled. Confirmed removals also clear the affected local marks, dates and subject corrections. A complete, verified scan can retire old tracked dates for videos no longer in the playlist. Exported text files stay wherever you saved them.

For questions, use [the project’s issue tracker](https://github.com/sromer1992/ytcleanup/issues). Issues are public. Please leave out your account details, personal watch history, saved YouTube pages and exports.
