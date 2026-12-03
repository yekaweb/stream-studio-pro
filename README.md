# Stream Studio Pro

<p align="left">
  <img src="./assets/promo_small_440x280.png" alt="Stream Studio Pro Promotional Banner" width="440" />
</p>

**Stream Studio Pro** (`v2.5.0`) is a **100% local, privacy-first Chrome Extension (Manifest V3)** for recording live broadcasts, capturing WebRTC video sessions, trimming clips in the browser, and downloading HD videos, multi-slide posts, and ZIP archives directly into your local `Downloads` folder — with **zero external servers, zero analytics, and zero cloud uploads**.

---

## Key Highlights

- **24 Dedicated Platforms + Universal Mode:** Specialized adapters for streaming, gaming, social, creator, and messaging platforms, plus an attachable **Universal Studio** for any standard HTML5 video or live stream webpage.
- **Direct In-Page Live Capture + Automatic Canvas Engine:** Starts with direct `<video>.captureStream()` and automatically upgrades seamlessly inside the page to a 30fps Canvas + Audio capture pipeline when an MSE player returns 0 bytes — avoiding unexpected browser screen-share prompts, with an explicit **Tab Capture** mode alongside it.
- **Guaranteed Auto-Save on Stream End:** Automatically finalizes and saves recordings when a live broadcast ends, playback stalls/freezes, the video player is replaced, or you navigate/close the tab (`beforeunload` + `pagehide`).
- **Live Chat Subtitle Logger (`.srt`):** Optionally captures synchronized live chat messages during broadcasts across Twitch, Kick, YouTube Live, Trovo, SOOP, CHZZK, Rumble, Bigo Live, TikTok, and Instagram, saving a `.srt` subtitle file right next to your video.
- **Persistent Chrome Side Panel & Command Palette (`Ctrl+K`):** Dock controls permanently beside your browsing tab, drag & drop local videos to trim, inspect clean links, search your Media Library, and export metadata/slides as standard `.zip` archives.

---

## Visual Tour by Section

### 1. Extension Popup & Quick Studio Controls
Compact `380px` true-black-flat (`#000000 / #111111 / #34d399`) interface showing active tab detection, capture profile summary (`Format`, `Layout`, `Audio`, `Save Mode`), **Drop & Analyze Zone** for links/local clips, **Safe Blur** privacy mode toggle, **Command Palette (`Cmd` / `Ctrl+K`)**, and 1-click **Side Panel** docking.

<p align="left">
  <img src="./docs/images/01_popup_studio.png" alt="Stream Studio Pro Popup Interface" width="380" />
</p>

---

### 2. Persistent Chrome Side Panel, Library & Watchlist
Full-height persistent side panel synchronized with active browser tabs:
- **Studio:** Instant page controls + Drop Zone to clean tracking parameters or load a local MP4/WebM straight into Trim Studio.
- **Active:** Live timer, size metrics, Pause/Resume, and Stop & Save for every running recording tab.
- **Library:** Local archive of up to 250 downloaded/recorded items with search filter, `Show folder`, and **Export ZIP** (`JSON` + `CSV`).
- **Sites & Live Watchlist Alerts:** Browse all 24 dedicated platforms and manage optional background desktop alerts (`chrome.alarms`) for **Twitch, Kick, YouTube, Trovo, and CHZZK** channels.
- **Settings:** Customize video containers (`MP4`, `MKV`, `WebM VP8/VP9`), custom filename templates (`{platform}_{username}_{type}_{date}_{id}`), bar skins (`Studio Flat`, `Ghost Stealth`, `Minimal Dot`), studio accent themes, compact density, and per-feature On/Off toggles.

<p align="left">
  <img src="./docs/images/02_sidepanel_studio.png" alt="Stream Studio Pro Side Panel" width="420" />
</p>

---

### 3. On-Page Floating Action Bar, Picker Modal & Live HUD
Injected controls blend cleanly over supported web apps and video feeds:
- **Draggable & Collapsible Floating Bar:** Reposition anywhere on screen (position & collapse state remembered per hostname) with selectable skins (`Flat`, `Stealth`, `Dot`).
- **Active Recording (`REC`) Bar:** Real-time duration clock, byte counter, **4-bar Live Audio VU Meter**, **`Mark` Highlight Bookmarks** button, **`Pause/Resume`**, and **`Stop & Save`**.
- **Video Utility Pills (Toggleable):** **Snap** captures raw `videoWidth x videoHeight` HD `.png` frames without site UI overlays; **Clean URL** strips tracking parameters (`?s=`, `?si=`, `?pp=`, `utm_*`) while preserving functional parameters like YouTube `?v=` and `&t=`.
- **Pre-Flight Resolution Pill:** Hovering over a card's `Save HD` button previews its detected media resolution.
- **Multi-Slide Picker & Zero-Dep ZIP Export:** Select individual photos/videos from carousels, posts, threads, or galleries and download individually or bundle all slides into a local `.zip` archive.

<p align="left">
  <img src="./assets/screenshot_1_1280x800.png" alt="On-Page Live Capture & Media Controls" width="900" />
</p>

---

### 4. Live Studio Manager (Multi-Session Dashboard)
Monitor and manage concurrent stream captures across multiple browser tabs from a single dashboard — inspect elapsed recording durations, accumulated sizes, pause/resume individual tabs, or stop and save cleanly.

<p align="left">
  <img src="./docs/images/03_live_manager.png" alt="Live Studio Manager Multi-Tab Dashboard" width="900" />
</p>

---

### 5. Local Preview, Highlight Bookmarks & Trim Studio
Opens after recording finishes (or when dropping a local `.mp4` / `.mkv` / `.webm` file into the Studio Drop Zone):
- **Highlight Bookmarks:** Jump directly to timestamps marked via `Mark` during live recording and auto-fill the Trim Start point.
- **100% Local Segment Trim:** Set `Start (s)` and `End (s)` (or click `Use current`) to render and download a trimmed clip locally without uploading anything.
- **WebM Seekbar Header Repair:** Pure-JS EBML `Duration` inspector/injector repairs seekbars on `MediaRecorder` WebM files for instant scrubbing in VLC, Telegram, and desktop players.

<p align="left">
  <img src="./docs/images/04_preview_trim_studio.png" alt="Local Preview & Trim Studio" width="900" />
</p>

---

### 6. First-Run Quick Tour & 24-Platform Directory
Displays a 3-step onboarding walkthrough on first installation (`Pin & Refresh`, `Record Live vs Tab Capture`, `Drag, Minimize & Export ZIP`) alongside an interactive quick-launch directory of all 24 dedicated platforms.

<p align="left">
  <img src="./docs/images/05_welcome_tour.png" alt="Welcome Quick Tour and Platform Directory" width="900" />
</p>

---

## Supported Platforms

| Category | Dedicated Platforms | Primary Capabilities |
|---|---|---|
| **Video & Gaming Live** | YouTube, Twitch, Kick, Trovo, Rumble, SOOP, CHZZK, Bigo Live, Aparat, Steam | Live stream recording (`Record Live` + `Tab Capture`), live chat `.srt` capture, Shorts/VOD/clip & Community Post HD download, Snap frame |
| **Social & Visual Feeds** | X (Twitter), Instagram, TikTok, Threads, Reddit, Pinterest | HD MP4 selection, original-resolution images, carousel Picker + ZIP bundle, Photo Mode slideshows, embedded RedGIFs resolution, clean URL copy |
| **Calls & Messaging Web** | WhatsApp Web, Discord Web, Telegram Web, Rubika Web, Bale Web, Eitaa Web | WebRTC call/session compositing (`Side-by-Side`, `PiP`, `Remote`, `Self`), channel attachment & media saving, stream capture |
| **Universal Web Mode** | Any `http(s)://` webpage | Attach floating live stream recorder, tab capture, frame snapper, and page media scanner on demand via Popup/Side Panel/Context Menu |

---

## Optional Modules & Customization

All optional capture/UI helpers can be enabled or disabled independently inside **Settings**:
- **Live chat logger (`.srt` subtitles)** — On / Off
- **Streamer online alerts** (`Twitch`, `Kick`, `YouTube`, `Trovo`, `CHZZK`) — On / Off
- **Snap HD frame & Clean URL tools** — On / Off
- **Privacy Safe Blur** — Instantly blurs library titles and media thumbnails until hovered
- **Floating Bar Skin & Minimal Mode** — `Studio Flat`, `Ghost Stealth`, or `Minimal Dot`
- **Accent Theme & Density** — `Emerald`, `Sky Cyan`, `Studio Gold`, `Monochrome White` + `Compact density`
- **Custom Filename Template** — Supports `{platform}`, `{username}`, `{type}`, `{slide}`, `{kind}`, `{date}`, `{id}`

---

## Architecture & Repository Layout

```text
.
├── assets/                 # Chrome Web Store promotional banners & hero screenshots
├── docs/images/            # Section-by-section UI documentation screenshots
├── extension/              # Loadable Chrome MV3 extension directory (manifest.json + built bundles)
│   ├── _locales/           # Localized store metadata (en, es, ko, pt_BR, tr)
│   ├── background/         # Service worker bundle
│   ├── content/            # MAIN/ISOLATED world content script bundles + stylesheets
│   ├── manager/            # Live Studio Manager & Local Trim Preview pages
│   ├── popup/              # Toolbar popup HTML/CSS/JS
│   ├── sidepanel/          # Persistent Chrome Side Panel HTML/CSS/JS
│   └── welcome/            # First-run onboarding guide
├── scripts/
│   ├── build.mjs           # esbuild bundler for all 15 extension entry points
│   └── check_syntax.mjs    # Node --check verification across all built extension JS bundles
├── src/                    # Modular ES source code (57 source modules)
│   ├── background/         # Download routing, context menus, alarms, history logging
│   ├── manager/            # Manager dashboard & local preview studio logic
│   ├── platforms/          # Adapter registry, MAIN-world API tap & adapters
│   ├── popup/ & sidepanel/ # Popup & Side Panel entry points
│   ├── session/            # WebRTC call & layout compositor engine
│   ├── shared/             # Live recorder, chat logger, ZIP builder, EBML studio, watchlist, UI utils
│   ├── social/ & tiktok/   # Dedicated rich feed extractors, vaults & multi-slide Picker modal
│   └── universal/          # On-demand Universal Studio overlay
└── tests/                  # Node built-in test runner suites (40 unit tests)
```

---

## Build, Verify & Load Locally

### Prerequisites
- Node.js 20+ (`npm`)
- Google Chrome or any Chromium-based browser (Manifest V3 with Side Panel support)

### Build & Run Verification Suite
```bash
npm install
npm run verify
```
`npm run verify` runs:
1. `npm run build` (`scripts/build.mjs` — bundles all 15 extension entrypoints cleanly via `esbuild`)
2. `npm run check` (`scripts/check_syntax.mjs` — syntax-validates every built `.js` file)
3. `npm test` (`node --test tests/*.test.mjs` — executes all 40 unit tests covering filename templates, adapters, ZIP generation, EBML WebM patching, SRT chat logs, tracking parameter removal, and video candidate ranking)

### Load in Chrome
1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select the [`extension/`](./extension) directory.
4. Pin **Stream Studio Pro** and refresh any open tabs once.

---

## Privacy Policy Summary
- All recording, transcoding, segment trimming, ZIP packaging, and subtitle capture happen **100% locally in your browser**.
- No browsing history, media URLs, tokens, or recorded streams are ever transmitted to external servers.
