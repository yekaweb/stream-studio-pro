# Stream Studio Pro: Chrome Web Store Submission Guide

Use the files and copy in `D:\desivdo\store_build\` when publishing **Stream Studio Pro** in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

---

## 1. Upload Package & Assets
- **Extension ZIP**: `D:\desivdo\store_build\StreamStudioPro_v2.0.0_ChromeWebStore.zip`
- **Store Icon (`128x128`)**: `D:\desivdo\store_build\extension\icons\icon128.png`
- **Small Promo Tile (`440x280`)**: `D:\desivdo\store_build\assets\promo_small_440x280.png`
- **Screenshots (`1280x800`)**:
  1. `D:\desivdo\store_build\assets\screenshot_1_1280x800.png`
  2. `D:\desivdo\store_build\assets\screenshot_2_1280x800.png`
- **Privacy Policy HTML** (host on GitHub Pages or your own domain and paste its URL in the Dashboard): `D:\desivdo\store_build\privacy-policy.html`

---

## 2. Store Listing Copy

### Name
```
Stream Studio Pro
```

### Short Summary (132 characters max)
```
Local Chrome studio to record web video streams & sessions with live layout switching, MP4/MKV/WebM export, auto-split & preview.
```

### Detailed Description
```
Stream Studio Pro records live web video streams and two-way browser video sessions directly on your computer. All video compositing, audio mixing, encoding, and file saving run locally in Chrome with no account and no cloud upload.

WHAT IT DOES
- Native container export: Save recordings as MP4 (H.264), MKV (Matroska), WebM (VP8), or WebM (VP9) using Chrome's built-in MediaRecorder.
- Live layout switching: Change between Side-by-Side Dual (1280x720), Picture-in-Picture, Remote Only, and Self Camera while recording without stopping the file.
- Dual audio mixer: Record remote audio and your microphone together with echo cancellation, or switch to Remote Only or Mic Only mid-session.
- Three saving modes:
  1. Single File + Disconnect Backup: Writes one continuous file and auto-saves if the tab closes or the call drops.
  2. Auto-Split Long Sessions: Cuts long sessions into numbered parts every 5, 15, 20, 30, or 45 minutes with no gap.
  3. Instant Preview Studio: Saves to disk and opens a local playback tab immediately when you stop.
- Studio Manager dashboard: Track every active recording tab from one window, pause or stop remotely, and reveal finished files in your OS file explorer.
- Custom Downloads subfolders: Sort live streams, sessions, and clips into separate subfolders inside your local Downloads directory.

PRIVACY
No remote servers, no tracking, and no account required. Every recording stays in your local Downloads folder.

Please follow applicable copyright and participant consent rules when recording online sessions.
```

### Category & Language
- **Category**: `Productivity` (or `Tools`)
- **Language**: `English`

---

## 3. Privacy Practices Tab

### Single Purpose Description
```
Stream Studio Pro is a local browser recording tool for capturing live HTML5 video streams and two-way web video sessions, selecting export formats (MP4, MKV, WebM), and managing saved files in the user's local Downloads folder.
```

### Permission Justifications
- **`downloads`**: Saves user-initiated recordings into custom subfolders inside the local Downloads directory and reveals finished files via `chrome.downloads.show()`.
- **`storage` and `unlimitedStorage`**: Stores local recording preferences (export format, layout, auto-split interval, subfolder names) and temporary local buffers for the built-in Preview Studio player.
- **`tabs` and `activeTab`**: Reads the active tab status for the extension popup and forwards Pause, Resume, and Stop actions from the Studio Manager tab to the recording tab.
- **Host Permissions**: Injects the local recording toolbar and reads browser MediaStream tracks only when the user starts a recording on a supported web video page.

### Data Usage Disclosures
- Select: **"I do not collect or use user data"** and check all three compliance certifications.
- Remote code: **"No, I am not using Remote code"**.
