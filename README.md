<p align="left">
  <img src="./extension/icons/icon128.png" alt="Stream Studio Pro Icon" width="76" />
</p>

# Stream Studio Pro (`v2.5.0`)

<p align="left">
  <img src="./assets/promo_small_440x280.png" alt="Stream Studio Pro Promotional Banner" width="440" />
</p>

**Stream Studio Pro** is a **100% local, privacy-first Chrome Extension (Manifest V3)** engineered for recording live broadcasts, capturing WebRTC video sessions with live layout switching, trimming video segments right inside your browser, and downloading HD videos, multi-slide posts, and `.zip` archives directly into your local `Downloads` folder.

Everything runs **on-device** inside Chrome — **zero external backend servers, zero telemetry or analytics, zero account logins, and zero cloud uploads**.

---

## Featured Showcase · Multi-Stream Capture & Celebrity Media Studio

Record concurrent live broadcasts across **Instagram, YouTube, TikTok, Discord, Twitch, and Kick**, organize creator archives cleanly, bookmark live highlights, log synchronized `.srt` chat transcripts, and trim HD clips locally:

<p align="left">
  <img src="./docs/images/04_preview_trim_studio.png" alt="Local Preview, Saved Celebrity Media & Trim Studio" width="900" />
</p>

<p align="left">
  <img src="./docs/images/03_live_manager.png" alt="Live Studio Manager Multi-Session Dashboard" width="900" />
</p>

---

## Table of Contents

- [Core Engineering Highlights](#core-engineering-highlights)
- [Capture Engines Explained](#capture-engines-explained)
- [Visual Walkthrough by Section](#visual-walkthrough-by-section)
  - [1. Popup Studio & Drop Zone](#1-popup-studio--drop-zone)
  - [2. Persistent Chrome Side Panel](#2-persistent-chrome-side-panel)
  - [3. On-Page Floating Bar, Live HUD & Session Controls](#3-on-page-floating-bar-live-hud--session-controls)
  - [4. Live Studio Manager (Multi-Session Dashboard)](#4-live-studio-manager-multi-session-dashboard)
  - [5. Local Preview, Highlight Bookmarks & Trim Studio](#5-local-preview-highlight-bookmarks--trim-studio)
  - [6. WebRTC Session Dual/PiP Studio Preview](#6-webrtc-session-dualpip-studio-preview)
  - [7. First-Run Onboarding & 24-Platform Directory](#7-first-run-onboarding--24-platform-directory)
- [Supported Platforms (24 Dedicated + Universal Mode)](#supported-platforms-24-dedicated--universal-mode)
- [Command Palette (`Ctrl+K`) & Quick Utilities](#command-palette-ctrlk--quick-utilities)
- [Settings, Filename Templates & Optional Modules](#settings-filename-templates--optional-modules)
- [Chrome Permissions Transparency](#chrome-permissions-transparency)
- [Architecture & Build Verification](#architecture--build-verification)
- [Load Unpacked in Chrome](#load-unpacked-in-chrome)
- [Privacy Commitment](#privacy-commitment)

---

## Core Engineering Highlights

- **24 Dedicated Platforms + Universal Mode:** Purpose-built adapters for live streaming, gaming, social feeds, short-form video, and WebRTC calling platforms — plus an attachable **Universal Studio** for any arbitrary HTML5 `<video>` or live player webpage.
- **Triple-Layer Live Recording Resilience:**
  1. Begins with direct in-page `<video>.captureStream()` whenever readable frames are available.
  2. Automatically switches seamlessly **without user prompts** to an internal 30 FPS offscreen `<canvas>` + Web Audio pipeline when MediaSource Extensions (MSE) or buffered streams return zero encoded bytes.
  3. Provides a dedicated **Tab Capture** fallback (`chrome.tabCapture` / `getDisplayMedia` with tab audio) when encrypted hardware players or background-throttled tabs require compositor capture.
- **Guaranteed Auto-Save on Broadcast End & Disconnect:** Automatically finalizes `MediaRecorder`, flushes buffered chunks, and writes your file to disk whenever a host ends a live broadcast (`ended` / player replacement), video freezes/stalls for over 4 seconds, recording reaches your auto-split threshold, or the tab closes/navigates (`beforeunload` + `pagehide` + background disconnect backup).
- **WebRTC Multi-Track Session Compositor:** Records calls and live stages in **Side-by-Side (`1280x720`)**, **Picture-in-Picture**, **Remote Feed Only**, **Self Camera Only**, or **Full Browser Tab**, switchable **live mid-recording** with mixed echo-cancelled **Remote + Microphone**, **Remote Audio Only**, or **Microphone Only** tracks.
- **Native Containers (`MP4 H.264`, `MKV`, `WebM VP8/VP9`):** Exports directly in modern browser-native containers, alongside an offline pure-JS **EBML Duration Seekbar Repair** pass for `MediaRecorder` WebM streams so recorded clips scrub smoothly in VLC, desktop players, and messaging apps.
- **Live Chat Subtitle Logger (`.srt`):** Optionally records real-time live chat messages synced against recording timestamps across **YouTube Live, Twitch, Kick, Trovo, SOOP, CHZZK, Rumble, Bigo Live, TikTok Live, and Instagram Live**, exporting a ready-to-load `.srt` subtitle track beside your video.
- **Pre-Flight HD Candidate Inspector & Multi-Slide ZIP Picker:** Ranks extracted media streams by bitrate and pixel area (`codec`, bitrate, resolution), supports original-quality image and carousel extraction, and packages multi-item selections into a zero-dependency uncompressed **STORE `.zip`** archive directly in `Downloads`.

---

## Capture Engines Explained

| Mode | How It Works | Best For | User Prompt Needed? |
|---|---|---|---|
| **Direct `captureStream()`** | Attaches directly to decoded HTML5 `<video>` tracks at native resolution | Standard HTML5 streams, unencrypted HLS/MP4 players, social feeds | None |
| **Auto Canvas + Audio Engine** | Draws live decoded frames at 30 FPS paired with `AudioContext` mixing when direct stream stalls at `0 B` | MSE players (YouTube Live, Twitch, Kick, TikTok) where direct track capture yields empty bytes | None |
| **Tab Capture** | Captures rendered browser tab video + stereo tab audio | DRM-protected playback, custom WebGL canvases, backgrounded tabs | Single native Chrome tab-allow dialog |
| **WebRTC Session Studio** | Intercepts peer connection tracks in MAIN world (`run_at: document_start`) and composites Dual / PiP / Single views | WhatsApp Web, Discord Web, Telegram Web, Rubika, Bale, Eitaa calls | None |

---

## Visual Walkthrough by Section

### 1. Popup Studio & Drop Zone

The `380px` toolbar popup gives immediate status feedback for the open tab alongside quick access to every workflow:

- **Top Action Strip:** Toggle **Privacy Safe Blur**, launch the keyboard-driven **Command Palette (`Cmd` / `Ctrl+K`)**, or dock permanently into the **Side Panel**.
- **Studio View:** Shows detected page state (`Studio`, active stream/feed status, or non-video page), one-click **Open recording manager**, and manual attachment for **Universal Mode**.
- **Drop & Analyze Zone:** Paste any `https://` video or post link to strip tracking parameters (`utm_*`, `si`, `s`, `pp`, `igshid`, `fbclid`, etc.) while preserving playback queries (`?v=`, `&t=`), **or drag & drop a local `.mp4` / `.mkv` / `.webm` file** to launch Local Trim & Seekbar Studio offline.
- **Current Capture Profile Strip:** Live summary of your active **Format**, **Layout**, **Audio**, and **Save mode**.

<p align="left">
  <img src="./docs/images/01_popup_studio.png" alt="Stream Studio Pro Popup Interface" width="380" />
</p>

---

### 2. Persistent Chrome Side Panel

Click **Side Panel** in the popup header (or the quick-tour CTA) to pin Stream Studio Pro permanently next to your active browsing tab while scrolling feeds or monitoring broadcasts. Every tab switches cleanly without losing your place:

- **Studio:** Contextual controls synchronized with whichever browser tab is currently focused.
- **Active (`0..N`):** Live duration counters, real-time buffered byte totals, **Pause / Resume**, and **Stop & Save** for every active tab.
- **Library:** Local history of up to **250 saved streams and downloads** with instant keyword filtering (`platform`, `username`, `filename`), **Show in folder**, and one-click **Export ZIP** (`JSON` + `CSV` catalog bundle).
- **Sites & Live Watchlist Alerts:** Filterable 24-platform launcher + optional background online monitor (`chrome.alarms`) for **Twitch, Kick, YouTube, Trovo, and CHZZK**.
- **Settings:** Persistent configuration of codecs, folders, filename templates, skins, accent colors, density, privacy blur, and optional modules.

<p align="left">
  <img src="./docs/images/02_sidepanel_studio.png" alt="Stream Studio Pro Persistent Side Panel" width="440" />
</p>

---

### 3. On-Page Floating Bar, Live HUD & Session Controls

On supported sites and Universal-enabled pages, a non-intrusive floating pill bar gives direct recording and media extraction controls without leaving the video player:

- **Draggable & Host-Remembered Placement:** Drag the bar to any corner; its `(x, y)` coordinates and minimized/expanded state are persisted automatically per hostname so it never blocks video player controls or chat boxes.
- **Bar Skins:** Switch between **Studio Flat** (high contrast), **Ghost Stealth** (translucent until hovered), and **Minimal Dot** (ultra-compact floating dot).
- **Live Recording (`REC`) Telemetry Pill:** Displays live clock (`HH:MM:SS`), accumulated MB size, a **4-bar live audio VU meter**, **`Mark`** button to drop highlight timestamps during recording, **`Pause / Resume`**, and **`Stop & Save`**.
- **Pre-Flight Card Pills & Utility Actions:**
  - Hovering `Save HD` on supported video cards resolves candidate stream metadata and previews exact pixel resolution before download starts.
  - **Snap** exports an instant lossless `.png` frame straight from the video element (`videoWidth × videoHeight`), bypassing site watermarks, UI buttons, and chat overlays.
  - **Clean URL** copies a tracking-free link directly to your clipboard.
  - **Carousel Picker Modal:** Preview multi-photo/video slides with checkboxes (`Select All` / `Clear`), download individually, or click **Bundle Selected as ZIP**.

<p align="left">
  <img src="./assets/screenshot_1_1280x800.png" alt="Stream Studio Pro Controls & On-Page Session UI" width="900" />
</p>

---

### 4. Live Studio Manager (Multi-Session Dashboard)

Designed for recording multiple streams or calls simultaneously across separate Chrome tabs:

- Live summary strip tracking **Running Sessions**, **Total Buffered Size**, and **Storage Target (`Local disk`)**.
- Dedicated session cards displaying platform name, handle/channel (`Instagram Live`, `YouTube Live`, `TikTok Live`, `Discord Web`, etc.), live status badge (`Recording` / `Paused`), elapsed duration, live file size, **Pause / Resume**, and **Stop and save**.
- One-click **Open Downloads** shortcut in the top bar.

<p align="left">
  <img src="./docs/images/03_live_manager.png" alt="Live Studio Manager Multi-Session Dashboard" width="900" />
</p>

---

### 5. Local Preview, Highlight Bookmarks & Trim Studio

Automatically opens when a live stream ends (`Open preview player on stop` or manager preview) or when you drop any local video into the Drop Zone:

- **Instant Local Playback:** Review your captured stream immediately with frame-accurate seeking and `Open source tab` / `Show in folder` / `Save copy as` controls.
- **Highlight Bookmarks:** Every timestamp marked via **`Mark`** during the live broadcast appears as a clickable pill; clicking any bookmark seeks the player directly to that moment and populates the **Trim Start** input.
- **100% Local Segment Trimming:** Define **Start (s)** and **End (s)** numerically or via **`Use current`**, then click **Trim and save clip** to re-record the selected slice locally inside your browser without uploading a single byte.
- **Fix WebM Seekbar:** Repairs missing `Duration` header fields in `MediaRecorder`-produced `.webm` files using a pure-JS EBML parser so timelines jump cleanly in desktop players.
- **Recent Saved Media Strip:** Displays your latest saved captures and ZIP bundles right beneath the player.

<p align="left">
  <img src="./docs/images/04_preview_trim_studio.png" alt="Local Preview, Highlight Bookmarks & Trim Studio" width="900" />
</p>

---

### 6. WebRTC Session Dual/PiP Studio Preview

Dedicated session capture workspace for calls and stage broadcasts, combining remote feeds and self-camera tracks into clean `1280×720` side-by-side or picture-in-picture deliverables saved under `Downloads/StreamStudio_Sessions/`:

<p align="left">
  <img src="./assets/screenshot_2_1280x800.png" alt="WebRTC Dual Track Preview Studio" width="900" />
</p>

---

### 7. First-Run Onboarding & 24-Platform Directory

Displayed cleanly once on first install (and accessible anytime via **Tour** in the Side Panel or **Quick tour** in **Sites**), walking new users through pinning the extension, understanding `Record Live` vs `Tab Capture`, dragging/minimizing the bar, and launching any of the **24 supported platforms**:

<p align="left">
  <img src="./docs/images/05_welcome_tour.png" alt="Welcome Quick Tour & 24-Platform Directory" width="900" />
</p>

---

## Supported Platforms (24 Dedicated + Universal Mode)

| Category | Dedicated Platforms (`24`) | Supported Features |
|---|---|---|
| **Video & Gaming Live** | **YouTube**, **Twitch**, **Kick**, **Trovo**, **Rumble**, **SOOP** *(AfreecaTV)*, **CHZZK**, **Bigo Live**, **Aparat**, **Steam** | `Record Live` (direct + auto Canvas upgrade), `Tab Capture`, Shorts/VOD & Community Post HD extraction, Live Chat `.srt` logger, Highlight `Mark`, Snap HD frame |
| **Social & Visual Feeds** | **X (Twitter)**, **Instagram**, **TikTok**, **Threads**, **Reddit**, **Pinterest** | Highest-bitrate MP4 selection, original-quality photo downloads, carousel/gallery Multi-Slide Picker + ZIP export, Photo Mode slideshow audio/image extraction, embedded RedGIFs HD capture, Clean URL |
| **Calls & Messaging Web** | **WhatsApp Web**, **Discord Web**, **Telegram Web**, **Rubika Web**, **Bale Web**, **Eitaa Web** | `MAIN`-world WebRTC hook (`document_start`), live switchable Dual / PiP / Remote / Self compositor, remote+mic audio mixing, channel/chat media & video downloading |
| **Universal Web Mode** | **Any `http(s)://` Webpage** | On-demand injection from Popup, Side Panel, or right-click Context Menu (`Attach Universal Studio`) adding live stream capture, tab capture, Snap frame, and page media scanning to any HTML5 video site |

---

## Command Palette (`Ctrl+K`) & Quick Utilities

Inside the Popup or Side Panel, press **`Ctrl+K`** (or click **`Cmd`**) to jump anywhere without hunting through menus:

- Switch immediately between `Studio`, `Active`, `Library`, `Sites`, and `Settings` tabs
- Toggle **Privacy Safe Blur**
- Open **Live Studio Manager**, **Side Panel**, or **Welcome Quick Tour**
- Export Media Library catalog (`.zip` with `JSON` + `CSV`)
- Trigger **Attach Universal Studio** on the current tab

Additionally, Stream Studio Pro registers a non-intrusive browser right-click context menu item to trigger media capture on active pages or frames on demand.

---

## Settings, Filename Templates & Optional Modules

Customize every detail inside the **Settings** tab (persisted synced/locally via `chrome.storage.local`):

### Capture & Output Options
- **Video Format:** `MP4 (H.264)`, `MKV (Matroska)`, `WebM (VP8)`, `WebM (VP9)`, or `Auto (browser default)`
- **Default Layout:** `Side-by-side`, `Picture-in-picture`, `Remote feed only`, `Self camera only`, or `Full browser tab`
- **Audio Mix:** `Remote and microphone`, `Remote audio only`, or `Microphone only`
- **Saving Method:**
  - `Single file with disconnect backup` *(recommended — guards long live streams against unexpected tab closes)*
  - `Auto-split into timed parts` *(clean interval segmentation: `5`, `15`, `20`, `30`, or `45` minutes)*
  - `Open preview player on stop` *(opens Preview & Trim Studio immediately when capture completes)*

### Folder Organization & Filename Template Engine
- **Sessions Subfolder:** Defaults to `StreamStudio_Sessions` inside Chrome Downloads
- **Streams & Media Subfolder:** Defaults to `StreamStudio_Media` inside Chrome Downloads
- **Separate folder per channel:** Automatically organizes captures cleanly by creator/channel subfolder
- **Custom Filename Template Tokens:**

| Token | Example Output | Meaning |
|---|---|---|
| `{platform}` | `TW`, `YT`, `IG`, `TT` | Platform short code |
| `{username}` | `cristiano`, `shroud` | Sanitized channel or author handle |
| `{type}` | `Live_Video`, `Post`, `Short` | Media or capture type |
| `{slide}` | `01`, `02` | Index inside carousel/multi-item exports |
| `{kind}` | `video`, `image`, `audio` | File media category |
| `{date}` | `2026-12-03` | Local capture date (`YYYY-MM-DD`) |
| `{id}` | `849201` | Sanitized post/stream/session identifier |

### Appearance & Optional Helpers
- **Floating Bar Skin:** `Studio Flat` / `Ghost Stealth` / `Minimal Dot`
- **Studio Accent Color:** `Emerald (#34d399)` / `Sky Cyan (#38bdf8)` / `Studio Gold (#e5a93b)` / `Monochrome White (#ffffff)`
- **Compact Layout Density:** Tighter vertical padding for narrow viewports
- **Privacy Safe Blur:** Obscures sensitive stream titles and thumbnails in Library until hovered
- **Start Floating Bar Minimized:** Keeps the on-page widget tucked as a compact dot until clicked
- **Optional Toggle Switches:** Independently toggle `Live chat logger (.srt subtitles)`, `Streamer online alerts`, and `Snap HD frame & Clean URL tools`

---

## Chrome Permissions Transparency

| Permission | Why It Is Needed |
|---|---|
| `downloads` | Save captured streams, trimmed clips, ZIP archives, and `.srt` chat transcripts directly into your local `Downloads` folder and open saved items via `Show in folder` |
| `storage` & `unlimitedStorage` | Persist user preferences, watchlist channels, floating bar positions per domain, local Media Library log (`<= 250` items), and temporary crash-safe recording buffers |
| `activeTab` & `tabs` | Detect the active platform, coordinate multi-tab recording telemetry with Live Studio Manager, and switch focus cleanly |
| `scripting` | Attach **Universal Studio** on demand when you manually trigger capture on a non-listed `http(s)://` site |
| `sidePanel` | Render the dockable Chrome Side Panel view alongside open web pages |
| `alarms` & `notifications` | Run optional periodic background checks (`Watchlist Alerts`) for live Twitch, Kick, YouTube, Trovo, and CHZZK creators and display native desktop alerts |
| `contextMenus` | Provide quick right-click context actions inside browser tabs |

---

## Architecture & Build Verification

### Directory Structure

```text
.
├── assets/                     # Chrome Web Store 440x280 promo & 1280x800 hero visuals
├── docs/images/                # Full high-res documentation screenshots
├── extension/                  # Complete loadable Chrome MV3 package (manifest + built bundles)
│   ├── _locales/               # Localized store metadata (en, es, ko, pt_BR, tr)
│   ├── background/             # Compiled service worker bundle
│   ├── content/                # Compiled MAIN & ISOLATED world content scripts + stylesheets
│   ├── icons/                  # Vector SVG + crisp RGBA 16/48/128 PNG extension icons
│   ├── manager/                # Live Studio Manager & Local Preview/Trim Studio HTML/CSS/JS
│   ├── popup/                  # Toolbar popup HTML/CSS/JS
│   ├── sidepanel/              # Persistent Chrome Side Panel HTML/CSS/JS
│   └── welcome/                # Onboarding quick-tour & 24-platform directory
├── scripts/
│   ├── build.mjs               # esbuild bundler for all 15 extension entrypoints
│   └── check_syntax.mjs        # Node --check verification for all built bundles
├── src/                        # Modular ES source code (57 source modules)
│   ├── background/             # Download pipeline, history vault, alarms, context menus
│   ├── manager/                # Multi-session manager + Local Trim & Seekbar Studio logic
│   ├── platforms/              # Adapter registry, MAIN-world API tap & dedicated adapters
│   ├── popup/ & sidepanel/     # Popup & Side Panel state controllers
│   ├── session/                # WebRTC interceptor & multi-layout canvas/audio compositor
│   ├── shared/                 # Live recorder engine, chat logger, ZIP writer, EBML patcher, UI utils
│   ├── social/ & tiktok/       # Rich feed extractors, slide pickers, and Photo Mode logic
│   └── universal/              # On-demand Universal Studio overlay
└── tests/                      # Built-in Node.js test runner suite (40 unit tests)
```

### Build & Test Commands

Requires **Node.js 20+** and **npm**:

```bash
npm install
npm run verify
```

`npm run verify` executes all three verification stages cleanly:
1. **`npm run build`** (`scripts/build.mjs`) — compiles all 15 extension entry points via `esbuild`.
2. **`npm run check`** (`scripts/check_syntax.mjs`) — runs `node --check` syntax validation across every built JS artifact inside [`extension/`](./extension).
3. **`npm test`** (`node --test tests/*.test.mjs`) — executes **40 unit tests** verifying filename templating, ZIP STORE archive binary structure, EBML `Duration` WebM seekbar repair, `.srt` chat cue formatting, tracking query stripping, bitrate/resolution candidate ranking, and platform adapter matching.

---

## Load Unpacked in Chrome

1. Clone this repository or download the latest release archive.
2. *(Optional if modifying `src/`)* Run `npm install && npm run verify` to rebuild [`extension/`](./extension).
3. Open `chrome://extensions` in Google Chrome or any Chromium-based browser.
4. Enable **Developer mode** in the top-right corner.
5. Click **Load unpacked** and select the [`extension/`](./extension) directory.
6. Pin **Stream Studio Pro** from the browser toolbar puzzle menu and refresh any open stream tabs once.

---

## Privacy Commitment

- **100% On-Device Processing:** Recording, video/audio muxing, segment slicing, EBML WebM repair, ZIP bundling, and subtitle logging run strictly inside your local browser instance.
- **No Remote Servers:** This extension communicates **only** directly with the webpages you open (or explicitly watchlisted channel status endpoints when Watchlist Alerts are enabled). No user media, URLs, cookies, or usage analytics are collected or transmitted to third parties.
