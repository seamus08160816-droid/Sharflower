# Sharflower

[한국어](README.md) · **English** · [日本語](README.ja.md)

See what friends are playing in a small overlay at the bottom right of Chrome. Share a track or album with everyone in your room. Aurora tints the glass behind the title and artist with colors from the cover. Hover over the small record on the left to reveal a recommendation.

[Download Sharflower 0.9.0](https://github.com/seamus08160816-droid/Sharflower/releases/tag/v0.9.0) · [Setup by platform with screenshots](docs/releases/0.9.0.en.md)

![Chrome overlay with sample tracks](docs/images/sharflower-0.9.0-overlay.png)

> **To see music in every Chrome window, click Allow site access and approve Chrome’s prompt.** You can do this on first launch or under **Settings → Show on other sites**. The overlay appears on the active web page in each window of this Chrome profile, including sites outside the music players. Chrome blocks extensions on certain pages, including `chrome://` and the Chrome Web Store.

[Chrome restrictions](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/extensions/docs/security_faq.md)

## Install and join a room

1. Extract the Chrome ZIP to a permanent folder. GitHub’s source archives are for developers. From a checkout, use the `extension` folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.
4. Approve site access in the welcome tab. If you skip this, supported music sites still work.
5. Pin Sharflower from Chrome’s Extensions menu for quick access.

1. Enter your name and click **Connect**. Use the same server as your friends. The default public server requires no local setup.
2. Hosting? Name the room, optionally set a password, then click **Create room → Copy code**. Send the code to your friends.
3. Joining? Enter the code and any required password, then click **Join**.
4. Check **Rooms → Members**. Join up to five rooms and switch with the dots below your playback controls.
5. Hosts can select **Remove → Confirm removal** beside a member. They can rejoin with the code and password. To transfer ownership, select another member under **Manage room** and confirm **Transfer ownership**.

Sign in to a supported web player and play a track. Playback sharing starts on for new users. Change it in Settings. Existing preferences are preserved. Already open music tabs connect automatically. If access was blocked, allow it and reload the tab.

Click the toolbar icon to open the rounded panel at the upper right, even before granting access to other sites. Click again, click outside, press **Esc** or use **×** to close. Restricted pages use the popup. **Settings → Display language** follows Chrome by default, falling back to English. Choose English, Japanese or Korean for this profile’s panel, overlay and floating window.

## Keep your account when updating

**Updating? Keep the installed extension.** Extract the new Chrome ZIP to a temporary folder, overwrite the files at the original path, click Reload on Sharflower in `chrome://extensions`, then refresh open music tabs. Keep the same Chrome profile, folder and server to retain your rooms, ownership, active room, profile, recommendations and reactions.

The server stores rooms and profiles. Chrome [local storage](https://developer.chrome.com/docs/extensions/reference/api/storage#storage-areas) holds your device credentials. Uninstalling clears them. A new folder, profile or server can create another identity. Reusing a name cannot recover it. Local server operators must retain `.data` or point `SHARFLOWER_DATA_DIR` to the original directory.

## Keep music above other apps

Select **Settings → Always on top → Open floating window**. Drag the top edge to position it. [Chrome controls placement](https://developer.chrome.com/docs/web-platform/document-picture-in-picture). Friends, tracks and controls stay current even with the page overlay disabled. Keep Chrome and the connection tab open. Reopen the window after closing it or restarting Chrome.

## Connect a player

### YouTube Music

1. Sign in to [YouTube Music](https://music.youtube.com/) in the Chrome profile with Sharflower.
2. Set **Music source** to automatic or **Web players only**.
3. Play a track, leave the tab open and check the overlay above the player bar. Click your cover to return to this tab.

### Spotify Web

1. Sign in to [Spotify](https://open.spotify.com/). Web playback needs no Client ID.
2. Choose automatic or **Web players only** and select this browser as the playback device.
3. Play a track and check the title at bottom right. Keep Spotify search open for cross-platform sync.

### Apple Music Web

1. Sign in to [Apple Music](https://music.apple.com/) and play a song in Chrome.
2. Select automatic or **Web players only**. No Mac helper is required.
3. Check the title and artwork and keep the tab open. Use this player for sync and queueing.

### Spotify Connect

1. Open **Settings → Music settings → App connections → Spotify Connect** and copy the redirect URI.
2. Create or select an app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard). Save that exact value in **Redirect URIs**.
3. Paste and save the **Client ID** in Sharflower. Leave the Client Secret out.
4. Sign in to Spotify from Sharflower and grant Chrome and Spotify access.
5. Play music on that account, select **Music source → Spotify playback device** and check the title. The active device may be your phone or another computer.

Controls require Premium. For a 403 after login check the [allowed users](https://developer.spotify.com/personal/documentation/web-api/concepts/user-management). Tracks go to the end of the existing queue.

Spotify Connect shares the current track and cover and supports previous, play, pause, next, track queueing and sync. Add albums in Spotify. Sharflower leaves playback on the current device and cannot bring a remote app forward. Private sessions, local files and podcasts are excluded.

You can add the ID later. Development mode may require Premium for the owner and registration for friends. Wider distribution requires review. See [quotas](https://developer.spotify.com/documentation/web-api/concepts/quota-modes) and [controls](https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback). Register each installation’s URI as the extension ID can depend on its folder. [OAuth PKCE](https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow) tokens stay in trusted local extension storage, away from pages and the room server. Disconnecting clears local tokens. Revoke access separately in your Spotify account.

### Apple Music for Mac

1. Download and extract the [Mac helper ZIP](https://github.com/seamus08160816-droid/Sharflower/releases/download/v0.9.0/sharflower-apple-music-0.9.0-macos.zip) on macOS 14 or later, Apple Silicon or Intel.
2. Copy the extension ID under **Settings → Music settings → App connections → Mac Apple Music**.
3. Run `install.command` and paste the ID into Terminal. No administrator password is required.
4. Play a song in Music, check the country code in Sharflower and connect Apple Music. Allow Chrome access and macOS Automation.
5. Select the Mac app as your music source. Click your cover to open Music or the title to recommend the song. If needed, choose a match or paste a track link.

The helper is ad hoc signed and awaits Apple notarization. See [installation and removal](native/apple-music/README.md). Apple Music apps on iPhone, iPad and Windows are unsupported.

The Mac helper supports transport controls. It searches Apple by title and artist, trying the US if Korea returns no results. Only a unique match with the album and duration gets a public link automatically. Artwork read directly from Music stays on your Mac. Use Apple Music Web for queues and sync. Disconnecting an app preserves your rooms and profile.

### atelier · Windows

1. Install and launch [atelier](https://atelier-local-player.halehen14.chatgpt.site/) 0.9.14 or later.
2. Copy the extension ID from **Settings → Music settings → App connections → atelier (Windows)**.
3. Register the ID under **Settings → Sharflower** in atelier and enable the connection.
4. Connect atelier in Sharflower. Grant Native Messaging access and restart the extension if prompted.
5. Select **atelier (Windows)** as the music source. Play a local track and check the title and cover.

Sharflower shares tags and artwork. Audio and file paths stay local. Friends cannot open, queue or sync local files.

Both sides need an updated extension. Edited title, artist, album, album artist and artwork are shared even on a paused first connection. Cover edits and removal propagate. Stopping, quitting, disabling sharing or disconnecting clears the active share. JPEG covers are limited to 256×256 and 64 KiB with SHA-256 verification. Lyrics and library lists stay private. Open and control your own app directly. Local IDs have no recommendation links. Only `nativeMessaging` is added, with no Mac helper or Apple lookup. Reconnect automatically after a restart.

[atelier protocol and tests](docs/atelier/README.md) · Deploy the server before replacing the extension.

## Playback and recommendations

The most recently started player wins in automatic mode. Your row stays at the bottom, 80 px above its usual position on YouTube Music and 96 px higher on Spotify Web. Previous and next lock for 0.8 seconds or until a slower request finishes or times out. Extra clicks are ignored. Click your cover to focus or restore the existing music window without reloading. A missing connection shows a hint.

Click your title to recommend the track or enter a track or album link in the recommendations tab. Your selection stays until replaced or cleared, even when alone or sharing is off. Future members see it too. A successful HTTP save refreshes the room during reconnects. Click or keyboard-select a friend’s record, cover or title to see the service and item type, open it or queue it on the same platform. The worker rechecks compatibility.

- YouTube Music inserts a track or album of up to 200 tracks immediately after yours.
- Apple Music Web uses MusicKit `playNext` for tracks and albums without interrupting playback.
- Spotify Web uses native search and **Add to queue** in Spotify’s order. Sign in with access to both. Unconfirmed requests are never retried automatically. Even when titles link to albums, identification uses the track URI and matching widget data. The play button takes priority over preview video state.

## Display and profiles

In Settings, hide offline friends and friends without active playback independently. The latter includes paused, stopped and private playback. Show everyone by default and scroll with your controls fixed at the bottom. Set a limit of 1–50 to see **+N** for extra friends after filtering. Click it for the member list. Use **−** above the list to minimize to the glass **별** orb. Click it to restore. Display settings persist across windows and restarts.

Use the slider or type a number. Select All to reset. Under Music settings choose the original, Korean, English or Japanese YouTube Music title for yourself and your room. This uses available titles, falls back to the original and applies even while paused. Friends’ preferences, other services, manual recommendations and history stay unchanged.

Click a friend’s avatar and repeatedly choose ❤️ ❗ 🎉 👍 😄 for their shared track, including a paused one. Each click is saved. Everyone sees floating reactions on the visible tab, within about three seconds on the public server or immediately via local WebSocket. Reduced motion is respected. Old effects do not replay. Open their profile from the menu or click your own avatar for the in-page settings panel.

**Reactions received** is private and survives leaving or closing rooms. Load 50 at a time to see who sent which emoji on which song. Counts reflect loaded records. Name and photo save automatically. Recommendation history loads separately, combines duplicate requests and caches results for 30 seconds. Retry history without losing edits.

## Listen together

Click **Sync** on a friend’s profile to follow track changes, pause and resume. All six directions between YouTube Music, Spotify and Apple Music on the web are supported, along with Spotify Connect. Use your controls or stop sync to take over. Changing room, account or player, or a friend going offline or private, ends sync. Local atelier files and the Mac Music app as a destination are excluded.

Across services, your player searches for one matching title, artist and version within two seconds of the duration. YouTube videos need a recording check. For ambiguous versions or spellings, use **Choose track** below your song or on the profile. Retry or play the matching song and link your current track. A failed search retries once with just the title. Late durations trigger another comparison.

Keep Spotify’s search box open. Sharflower restores your query unless you edit it. The session remembers up to 50 matches across pauses, seeks and worker restarts. Search runs in the player without another matching service, API key or additional Chrome permissions.

Both listeners should update and reload their music tabs. Positions refresh about every five seconds and on seek, play and pause. If your friend is paused on a different song, your player pauses until they resume. When the version and duration match and seeking is available, Sharflower estimates the current position from server time, round trip and player startup. If your friend was at 1:20, it aims for 1:20 plus elapsed playing time. Paused positions stay fixed. Otherwise it follows only the song and state and explains why in the tooltip.

During steady playback, drift over three seconds can trigger corrections at least ten seconds apart. A fresh report can trigger up to two repairs for the same target. Ads, network delays, buffering and player restrictions can still cause differences.

## Rooms and hosting

Create or join up to five rooms in total. Switch in Rooms or with the dots even while idle. Reconnecting restores your selection. Playback is shared in all joined rooms. Friends, recommendations and live reactions follow the selected room. Your private history spans all rooms.

The transfer dialog allows cancellation. After confirmation, the new host controls the password, removals and room closure. The old host stays as a member. **Leaving as host without transferring closes that room.** Another available room is selected automatically.

The [public server](https://sharflower-music-rooms.lucidchant5.chatgpt.site) uses Cloudflare Workers and D1. State refreshes about every 3 seconds, with heartbeats every 20 seconds and offline detection after about 65 seconds. Switch to it in Settings and create a new room. Local data stays on the previous server. Return through the other-server option with saved credentials and display settings.

## Local development · Node.js 24+

```sh
npm install
npm start
```

[Sample preview](http://127.0.0.1:4317/preview) · Enter `http://localhost:4317` under server settings for this computer only.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4317` | HTTP / WebSocket |
| `SHARFLOWER_HOST` | `127.0.0.1` | Bind address |
| `SHARFLOWER_DATA_DIR` | `.data` | SQLite |
| `SHARFLOWER_EXTENSION_IDS` | Optional locally | Comma-separated allowed IDs |

Persist the data directory and forward WebSocket upgrades on `/realtime` through the TLS proxy. Room passwords use scrypt. The API and WebSocket verify membership and device tokens stored per server in the Chrome profile.

## Tests and packaging

```sh
npm run check
npm test
npm run package
npm run package:native
```

The last command builds the Mac helper with Swift. Tests require local ports. Chrome or Chromium is detected automatically or set via `SHARFLOWER_CHROME`. Only browser tests skip when unavailable. Screenshots go to `artifacts/`.

- `extension.test.js`, `web-players.test.js` and `update.test.js` load Manifest V3 in isolated Chrome profiles and test messaging, controls, sharing, queues, source changes and updates.
- `listen-along-extension.test.js`, `listen-along.test.js`, `sync-playback.test.js`, `cross-platform-extension.test.js` and `track-matching.test.js` cover six directions, timing, matching, cancellation, recovery and worker restarts.
- `popup.test.js`, `profile-autosave.test.js`, `ui.test.js`, `overlay-display.test.js` and `snapshot-background.test.js` cover file selection, edits during saves, filters, minimization and stale responses.
- `control-queue.test.js`, `source-controls.test.js`, `control-worker.test.js` and `controls-ui.test.js` cover repeated inputs, timeouts, source switches and Apple Music layouts around 1350 px.

Players, some APIs and accounts are simulated with fixtures and silent media. Check live subscriptions, ads, background tabs, regional restrictions, site changes and Dia separately. Public tests require internet access and create then remove temporary accounts and rooms.

```sh
node scripts/verify-cloud.js
SHARFLOWER_CROSS_SERVER_URL=https://sharflower-music-rooms.lucidchant5.chatgpt.site node --test tests/cross-platform-extension.test.js
```

Packaging writes `dist/sharflower-0.9.0.zip` and its SHA-256 file. Only extension runtime files and icons are included. Regenerate PNGs from `extension/icons/flower.svg` with `npm run icons`. Normal packaging uses existing icons without Chrome.

## Repository

[Product specification](docs/chrome-extension-spec.md) · `extension/` loads directly, `server/` handles local SQLite and WebSocket, `hosting/sharflower-api/` contains Workers, D1 migrations and Sites settings, `preview/` runs the interactive overlay and `tests/` contains the checks.

Accounts belong to a Chrome profile. External sign-in, cross-device recovery, separate friend lists, sample-accurate sync and mobile Apple Music capture are outside this version.
