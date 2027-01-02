# Local release checklist

1. Run `npm ci`, `npm test` and `npm run test:fixture` from the project folder. Use Node 22.13 or newer, Python 3 and desktop Chrome.
2. Run `npm run test:zip`. This builds `dist/YT-Cleanup.zip` from an explicit list of runtime files and licences, validates the contents, extracts a fresh copy and runs the isolated browser tests against it. ZIP paths, timestamps and text line endings are fixed. The legacy PowerShell entry point runs the same packager.
3. Run `npm run preview` to capture the store images in `dist/store`. The fixture uses generated videos. Never include a personal Watch Later page or account.
4. Before publishing, review the ZIP, test a separate Chrome profile with a playlist you control and confirm the version in both manifests. Check the menu labels, Stop, a restore, the correct account and a reload. The simulated tests cannot establish compatibility with each live YouTube layout.
5. The manual verification workflow builds a downloadable CI artifact. A separate draft step requires an explicit opt-in on a matching version tag. It does not publish the release or submit to the Chrome Web Store.

## Chrome Web Store listing draft

**Purpose**

Manage YouTube Watch Later in Chrome. Sort videos, check playback progress, remove several at once and restore videos from local removal history.

**Permission explanations**

- `https://www.youtube.com/*` lets YT Cleanup read your Watch Later page and apply the playlist changes you choose. The content script checks the playlist URL and owner before changes.
- `storage` saves removal history and automatic dates locally. Session storage helps match in-flight edits after Chrome suspends the service worker.
- `webRequest` observes edits to Watch Later, including new saves when the manager is closed. The listener is limited to the playlist edit endpoint. It does not modify requests. You can turn off date tracking.
- `scripting` checks the companion tab and its owner, then calls YouTube’s own save action in the same document to restore selected videos. This integration depends on YouTube’s page structure. No remote code is downloaded for execution by the extension.

Publish and link the [privacy policy](../PRIVACY.md) before submitting. Review the dashboard disclosures and Limited Use certification against the packaged version. Check the current [privacy guidance](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) and [image requirements](https://developer.chrome.com/docs/webstore/images). The store submission, certification and publication are separate decisions.
