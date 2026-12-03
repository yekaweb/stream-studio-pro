/* Built by Stream Studio Pro esbuild pipeline (do not edit bundle directly; edit src/) */
(() => {
  // src/shared/format.js
  var FORMAT_CANDIDATES = {
    mp4: {
      ext: "mp4",
      label: "MP4 (H.264)",
      mimes: [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4;codecs=avc1,mp4a",
        "video/mp4;codecs=avc1,opus",
        "video/mp4;codecs=h264,aac",
        "video/mp4"
      ],
      videoOnlyMimes: [
        "video/mp4;codecs=avc1.42E01E",
        "video/mp4;codecs=avc1",
        "video/mp4"
      ]
    },
    mkv: {
      ext: "mkv",
      label: "MKV (Matroska)",
      mimes: [
        "video/x-matroska;codecs=avc1,opus",
        "video/x-matroska;codecs=vp8,opus",
        "video/x-matroska;codecs=vp9,opus",
        "video/x-matroska"
      ],
      videoOnlyMimes: [
        "video/x-matroska;codecs=avc1",
        "video/x-matroska;codecs=vp8",
        "video/x-matroska"
      ]
    },
    webm_vp8: {
      ext: "webm",
      label: "WebM (VP8)",
      mimes: [
        "video/webm;codecs=vp8,opus",
        "video/webm"
      ],
      videoOnlyMimes: [
        "video/webm;codecs=vp8",
        "video/webm"
      ]
    },
    webm_vp9: {
      ext: "webm",
      label: "WebM (VP9)",
      mimes: [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm"
      ],
      videoOnlyMimes: [
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm"
      ]
    }
  };
  function isMimeSupported(mime, checker = null) {
    if (typeof checker === "function") return Boolean(checker(mime));
    try {
      return typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime);
    } catch (err) {
      return false;
    }
  }
  function resolveRecordingFormat(preferred = "auto", checker = null, { hasAudio = true } = {}) {
    const order = preferred && FORMAT_CANDIDATES[preferred] ? [preferred, "webm_vp8", "mkv", "mp4", "webm_vp9"] : ["mp4", "webm_vp8", "mkv", "webm_vp9"];
    for (const key of order) {
      const def = FORMAT_CANDIDATES[key];
      const list = hasAudio ? def.mimes : def.videoOnlyMimes || def.mimes;
      const matched = list.find((m) => isMimeSupported(m, checker));
      if (matched) {
        return {
          key,
          mimeType: matched,
          ext: def.ext,
          label: def.label,
          fellBack: Boolean(preferred && preferred !== "auto" && key !== preferred)
        };
      }
    }
    return { key: "webm_vp8", mimeType: "video/webm", ext: "webm", label: "WebM", fellBack: false };
  }
  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor(s % 3600 / 60);
    const r = s % 60;
    return [h, m, r].map((n) => String(n).padStart(2, "0")).join(":");
  }
  function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  // src/shared/sanitize.js
  function escapeHtml(str) {
    return String(str ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function sanitizeFilename(str, fallback = "Session", maxLen = 48) {
    const cleaned = String(str ?? "").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/\.{2,}/g, "_").replace(/\s+/g, "_").replace(/_+/g, "_").replace(/^[._]+|[._]+$/g, "").slice(0, maxLen);
    return cleaned || fallback;
  }
  function sanitizeFolderPath(folder, fallback = "StreamStudio_Sessions") {
    const raw = String(folder ?? "").replace(/\\/g, "/");
    const segments = raw.split("/").map((seg) => seg.trim()).filter((seg) => seg.length > 0 && seg !== "." && seg !== "..").map((seg) => seg.replace(/[^a-zA-Z0-9_\-]/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "")).filter((seg) => seg.length > 0).slice(0, 4);
    return segments.length > 0 ? segments.join("/") : fallback;
  }
  function isSafeHttpUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
    try {
      const parsed = new URL(rawUrl);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch (err) {
      return false;
    }
  }

  // src/shared/video_studio.js
  function patchWebmSeekableDuration(arrayBuffer, durationMs) {
    if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 64) {
      return { patched: false, buffer: arrayBuffer };
    }
    const ms = Number(durationMs);
    if (!Number.isFinite(ms) || ms <= 0) {
      return { patched: false, buffer: arrayBuffer };
    }
    const copy = arrayBuffer.slice(0);
    const bytes = new Uint8Array(copy);
    if (bytes[0] !== 26 || bytes[1] !== 69 || bytes[2] !== 223 || bytes[3] !== 163) {
      return { patched: false, buffer: arrayBuffer };
    }
    const scanLimit = Math.min(bytes.length - 12, 4096);
    let timecodeScale = 1e6;
    for (let i = 4; i < scanLimit; i++) {
      if (bytes[i] === 42 && bytes[i + 1] === 215 && bytes[i + 2] === 177) {
        const szByte = bytes[i + 3];
        const len = szByte & 127;
        if (szByte & 128 && len >= 1 && len <= 4 && i + 4 + len <= bytes.length) {
          let val = 0;
          for (let b = 0; b < len; b++) val = val * 256 + bytes[i + 4 + b];
          if (val > 0) timecodeScale = val;
        }
      }
      if (bytes[i] === 68 && bytes[i + 1] === 137) {
        const sizeByte = bytes[i + 2];
        const scaledDuration = ms * 1e6 / timecodeScale;
        const view = new DataView(copy);
        if (sizeByte === 136 && i + 11 <= bytes.length) {
          view.setFloat64(i + 3, scaledDuration, false);
          return { patched: true, buffer: copy };
        }
        if (sizeByte === 132 && i + 7 <= bytes.length) {
          view.setFloat32(i + 3, scaledDuration, false);
          return { patched: true, buffer: copy };
        }
      }
    }
    return { patched: false, buffer: arrayBuffer };
  }
  async function trimVideoSegmentLocally({ sourceUrl, startSec = 0, endSec = 0, preferredFormat = "mp4", onProgress = null }) {
    if (!sourceUrl || typeof document === "undefined") {
      throw new Error("Missing video source for local trim");
    }
    const video = document.createElement("video");
    video.src = sourceUrl;
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    await new Promise((resolve, reject) => {
      video.addEventListener("loadedmetadata", resolve, { once: true });
      video.addEventListener("error", () => reject(new Error("Could not decode local video")), { once: true });
    });
    const totalDur = Number(video.duration) || 0;
    const start = Math.max(0, Math.min(startSec, Math.max(0, totalDur - 0.2)));
    const end = endSec > start ? Math.min(totalDur || endSec, endSec) : totalDur;
    const clipDuration = Math.max(0.2, end - start);
    video.currentTime = start;
    await new Promise((resolve) => {
      video.addEventListener("seeked", resolve, { once: true });
    });
    const streamFn = video.captureStream || video.mozCaptureStream;
    if (typeof streamFn !== "function") {
      throw new Error("Browser captureStream unavailable");
    }
    const stream = streamFn.call(video);
    const resolved = resolveRecordingFormat(preferredFormat, (m) => MediaRecorder.isTypeSupported(m), {
      hasAudio: stream.getAudioTracks().length > 0
    });
    const recorder = new MediaRecorder(stream, {
      ...resolved.mimeType ? { mimeType: resolved.mimeType } : {},
      videoBitsPerSecond: 6e6
    });
    const chunks = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    const finished = new Promise((resolve) => {
      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: recorder.mimeType || resolved.mimeType || "video/webm" }));
      };
    });
    recorder.start(500);
    await video.play();
    await new Promise((resolve) => {
      const tick = () => {
        const cur = video.currentTime || 0;
        const pct = Math.min(100, Math.max(0, Math.round((cur - start) / clipDuration * 100)));
        if (typeof onProgress === "function") onProgress(pct);
        if (cur >= end || video.ended) {
          video.pause();
          resolve();
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    if (recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((t) => t.stop());
    const blob = await finished;
    return { blob, mimeType: blob.type, ext: resolved.ext || "mp4", durationSec: clipDuration };
  }

  // src/shared/theme_prefs.js
  var ACCENT_MAP = {
    emerald: "#34d399",
    sky: "#38bdf8",
    amber: "#e5a93b",
    white: "#ffffff"
  };
  function resolveAccentColor(key) {
    return ACCENT_MAP[String(key || "emerald").toLowerCase()] || ACCENT_MAP.emerald;
  }
  function applyAppearancePrefs(settings = {}) {
    if (typeof document === "undefined") return;
    const accent = resolveAccentColor(settings.studioAccent);
    document.documentElement.style.setProperty("--accent", accent);
    document.body?.classList.toggle("ssp-density-compact", settings.studioDensity === "compact");
    document.body?.classList.toggle("ssp-safe-blur", Boolean(settings.safeBlurMode));
  }
  var cachedWindowId = typeof chrome !== "undefined" && chrome.windows?.WINDOW_ID_CURRENT || -2;
  if (typeof chrome !== "undefined" && chrome.windows?.getCurrent) {
    chrome.windows.getCurrent((w) => {
      if (!chrome.runtime?.lastError && w?.id) cachedWindowId = w.id;
    });
  }

  // src/shared/logger.js
  var LOG_RING = [];
  var MAX_RING = 120;
  function record(level, scope, message, detail) {
    const entry = {
      ts: Date.now(),
      level,
      scope,
      message: String(message || ""),
      detail: detail instanceof Error ? detail.message : detail
    };
    LOG_RING.push(entry);
    if (LOG_RING.length > MAX_RING) LOG_RING.shift();
    return entry;
  }
  function createLogger(scope) {
    return {
      debug(message, detail) {
        record("debug", scope, message, detail);
      },
      info(message, detail) {
        record("info", scope, message, detail);
      },
      warn(message, detail) {
        record("warn", scope, message, detail);
        if (typeof console !== "undefined" && typeof console.warn === "function") {
          console.warn(`[StreamStudio:${scope}] ${message}`, detail ?? "");
        }
      },
      error(message, detail) {
        record("error", scope, message, detail);
        if (typeof console !== "undefined" && typeof console.error === "function") {
          console.error(`[StreamStudio:${scope}] ${message}`, detail ?? "");
        }
      }
    };
  }

  // src/manager/live_preview.js
  var log = createLogger("preview");
  (async function initPreview() {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("sessionId");
    const localSrcParam = params.get("localSrc");
    const localNameParam = params.get("localName");
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      chrome.storage.local.get(["userSettings"], (res) => applyAppearancePrefs(res?.userSettings || {}));
    }
    const videoPlayer = document.getElementById("liveVideoPlayer");
    const loadingOverlay = document.getElementById("videoLoadingOverlay");
    const modelNameEl = document.getElementById("modelName");
    const siteSubtitleEl = document.getElementById("siteSubtitle");
    const filePathText = document.getElementById("filePathText");
    const valDuration = document.getElementById("valDuration");
    const valSize = document.getElementById("valSize");
    const valFormat = document.getElementById("valFormat");
    const valDate = document.getElementById("valDate");
    const btnShowInFolder = document.getElementById("btnShowInFolder");
    const btnDownloadAgain = document.getElementById("btnDownloadAgain");
    const btnBackToLive = document.getElementById("btnBackToLive");
    const trimStartInput = document.getElementById("trimStartInput");
    const trimEndInput = document.getElementById("trimEndInput");
    const btnSetTrimIn = document.getElementById("btnSetTrimIn");
    const btnSetTrimOut = document.getElementById("btnSetTrimOut");
    const btnTrimClip = document.getElementById("btnTrimClip");
    const btnFixSeek = document.getElementById("btnFixSeek");
    const studioStatus = document.getElementById("studioStatus");
    let activeDownloadId = null;
    let activeBlobUrl = null;
    let activeBlobObj = null;
    let activeMetadata = null;
    function revokeBlob() {
      if (activeBlobUrl) {
        URL.revokeObjectURL(activeBlobUrl);
        activeBlobUrl = null;
      }
    }
    window.addEventListener("pagehide", revokeBlob);
    function hideOverlay() {
      loadingOverlay.style.opacity = "0";
      setTimeout(() => {
        loadingOverlay.style.display = "none";
      }, 220);
    }
    function showDiskFallback(meta) {
      loadingOverlay.style.opacity = "1";
      loadingOverlay.style.display = "flex";
      const sizeText = meta?.fileSizeFormatted ? ` (${escapeHtml(meta.fileSizeFormatted)})` : "";
      loadingOverlay.innerHTML = `
      <p class="overlay-title">Saved to your Downloads folder${sizeText}</p>
      <p class="overlay-sub">Open the saved file below to play large recordings in this viewer, or click Show in folder above.</p>
      <label class="btn-primary" style="margin-top:6px;">
        Open saved file
        <input type="file" id="sspLocalPlay" accept="video/*,.mp4,.mkv,.webm" style="display:none;" />
      </label>
    `;
      document.getElementById("sspLocalPlay")?.addEventListener("change", (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        revokeBlob();
        activeBlobObj = f;
        activeBlobUrl = URL.createObjectURL(f);
        videoPlayer.src = activeBlobUrl;
        videoPlayer.load();
        videoPlayer.addEventListener("loadedmetadata", () => {
          if (trimEndInput && Number.isFinite(videoPlayer.duration)) {
            trimEndInput.value = String(Math.round(videoPlayer.duration * 10) / 10);
          }
        }, { once: true });
        videoPlayer.play().catch((err) => log.debug("Autoplay prevented on local file", err));
        hideOverlay();
      });
    }
    function renderMeta(meta) {
      modelNameEl.innerText = meta.modelName ? `${meta.modelName}${meta.partNumber > 1 ? ` (Part ${meta.partNumber})` : ""}` : "Recorded session";
      siteSubtitleEl.innerText = `Captured locally via ${meta.siteName || "Stream Studio Pro"}`;
      valDuration.innerText = meta.durationFormatted || "00:00:00";
      valSize.innerText = meta.fileSizeFormatted || "0.0 MB";
      valFormat.innerText = meta.formatLabel || ((meta.mimeType || "").includes("mp4") ? "MP4 (H.264)" : (meta.mimeType || "").includes("matroska") ? "MKV (Matroska)" : "WebM");
      valDate.innerText = new Date(meta.timestamp || Date.now()).toLocaleString("en-US");
      filePathText.innerText = `Downloads/${meta.targetFolder || "StreamStudio_Sessions"}/${meta.fileName}`;
      if (isSafeHttpUrl(meta.pageUrl)) {
        btnBackToLive.href = meta.pageUrl;
      } else {
        btnBackToLive.style.display = "none";
      }
      const bmCard = document.getElementById("bookmarksCard");
      const bmList = document.getElementById("bookmarksList");
      if (bmCard && bmList && Array.isArray(meta.bookmarks) && meta.bookmarks.length > 0) {
        bmCard.style.display = "block";
        bmList.innerHTML = "";
        for (const bm of meta.bookmarks) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "bm-pill num";
          b.innerText = `${formatDuration(bm.sec || 0)} · ${bm.label || "Highlight"}`;
          b.addEventListener("click", () => {
            const targetSec = Math.max(0, Number(bm.sec) || 0);
            videoPlayer.currentTime = targetSec;
            if (trimStartInput) trimStartInput.value = String(Math.max(0, targetSec - 5));
          });
          bmList.appendChild(b);
        }
      }
    }
    function findFile(meta) {
      chrome.downloads.search({ query: [meta.fileName], limit: 5, orderBy: ["-startTime"] }, (items) => {
        if (items?.[0]) {
          activeDownloadId = items[0].id;
          if (items[0].filename) filePathText.innerText = items[0].filename;
        }
      });
    }
    btnShowInFolder?.addEventListener("click", () => {
      if (typeof chrome === "undefined" || !chrome.downloads) return;
      if (activeDownloadId) {
        chrome.downloads.show(activeDownloadId);
      } else if (activeMetadata?.fileName) {
        chrome.downloads.search({ query: [activeMetadata.fileName], limit: 1 }, (items) => {
          if (items?.[0]) chrome.downloads.show(items[0].id);
          else chrome.downloads.showDefaultFolder();
        });
      } else {
        chrome.downloads.showDefaultFolder();
      }
    });
    btnDownloadAgain?.addEventListener("click", () => {
      if (typeof chrome === "undefined" || !chrome.downloads) return;
      if (activeBlobUrl && activeMetadata) {
        const folder = sanitizeFolderPath(activeMetadata.targetFolder, "StreamStudio_Sessions");
        const file = sanitizeFilename(activeMetadata.fileName, "recording.mp4", 120);
        chrome.downloads.download({ url: activeBlobUrl, filename: `${folder}/${file}`, saveAs: true });
      } else if (activeDownloadId) {
        chrome.downloads.show(activeDownloadId);
      }
    });
    function bindStudioControls() {
      btnSetTrimIn?.addEventListener("click", () => {
        if (trimStartInput) trimStartInput.value = String(Math.round((videoPlayer.currentTime || 0) * 10) / 10);
      });
      btnSetTrimOut?.addEventListener("click", () => {
        const val = videoPlayer.currentTime || videoPlayer.duration || 0;
        if (trimEndInput) trimEndInput.value = String(Math.round(val * 10) / 10);
      });
      btnFixSeek?.addEventListener("click", async () => {
        if (!activeBlobObj) {
          if (studioStatus) studioStatus.innerText = "Load a saved WebM file first using Open saved file.";
          return;
        }
        btnFixSeek.disabled = true;
        try {
          const headLen = Math.min(8192, activeBlobObj.size);
          const headBuf = await activeBlobObj.slice(0, headLen).arrayBuffer();
          const durMs = (Number(videoPlayer.duration) || Number(activeMetadata?.duration) || 0) * 1e3;
          const result = patchWebmSeekableDuration(headBuf, durMs);
          if (!result.patched) {
            if (studioStatus) studioStatus.innerText = "No unsealed WebM Duration header detected (file may already be MP4/seekable).";
            return;
          }
          const fixedBlob = new Blob([result.buffer, activeBlobObj.slice(headLen)], { type: activeBlobObj.type || "video/webm" });
          const fixedUrl = URL.createObjectURL(fixedBlob);
          const folder = sanitizeFolderPath(activeMetadata?.targetFolder, "StreamStudio_Sessions");
          const stem = sanitizeFilename((activeMetadata?.fileName || "recording").replace(/\.[^.]+$/, ""), "recording", 90);
          const outName = `${stem}_seekfixed.webm`;
          chrome.downloads.download({ url: fixedUrl, filename: `${folder}/${outName}`, saveAs: false });
          setTimeout(() => URL.revokeObjectURL(fixedUrl), 3e4);
          if (studioStatus) studioStatus.innerText = `Saved ${outName}`;
        } catch (err) {
          if (studioStatus) studioStatus.innerText = err?.message || "Header repair failed";
        } finally {
          btnFixSeek.disabled = false;
        }
      });
      btnTrimClip?.addEventListener("click", async () => {
        if (!activeBlobUrl) {
          if (studioStatus) studioStatus.innerText = "Load a saved video first to trim locally.";
          return;
        }
        const startSec = Math.max(0, Number(trimStartInput?.value) || 0);
        const endSec = Math.max(0, Number(trimEndInput?.value) || 0);
        btnTrimClip.disabled = true;
        if (studioStatus) studioStatus.innerText = "Rendering local trim (0%)...";
        try {
          const res = await trimVideoSegmentLocally({
            sourceUrl: activeBlobUrl,
            startSec,
            endSec,
            preferredFormat: "mp4",
            onProgress: (pct) => {
              if (studioStatus) studioStatus.innerText = `Rendering local trim (${pct}%)...`;
            }
          });
          const outUrl = URL.createObjectURL(res.blob);
          const folder = sanitizeFolderPath(activeMetadata?.targetFolder, "StreamStudio_Sessions");
          const stem = sanitizeFilename((activeMetadata?.fileName || "clip").replace(/\.[^.]+$/, ""), "clip", 90);
          const outName = `${stem}_trim.${res.ext}`;
          chrome.downloads.download({ url: outUrl, filename: `${folder}/${outName}`, saveAs: false });
          setTimeout(() => URL.revokeObjectURL(outUrl), 3e4);
          if (studioStatus) studioStatus.innerText = `Saved ${outName}`;
        } catch (err) {
          if (studioStatus) studioStatus.innerText = err?.message || "Local trim failed";
        } finally {
          btnTrimClip.disabled = false;
        }
      });
    }
    bindStudioControls();
    if (localSrcParam && localSrcParam.startsWith("blob:")) {
      activeBlobUrl = localSrcParam;
      try {
        const r = await fetch(localSrcParam);
        if (r.ok) activeBlobObj = await r.blob();
      } catch (err) {
        log.debug("Local blob read skipped", err);
      }
      const meta = {
        modelName: localNameParam || "Local Video Trim",
        siteName: "Local File Drop",
        durationFormatted: "Ready",
        fileSizeFormatted: "Local",
        formatLabel: "Local Video",
        fileName: sanitizeFilename(localNameParam || "local_video.mp4", "local_video.mp4", 120),
        targetFolder: "StreamStudio_Sessions",
        timestamp: Date.now()
      };
      activeMetadata = meta;
      renderMeta(meta);
      videoPlayer.src = localSrcParam;
      videoPlayer.load();
      videoPlayer.addEventListener("loadedmetadata", () => {
        if (trimEndInput && Number.isFinite(videoPlayer.duration)) {
          trimEndInput.value = String(Math.round(videoPlayer.duration * 10) / 10);
        }
        if (valDuration && Number.isFinite(videoPlayer.duration)) {
          valDuration.innerText = formatDuration(Math.round(videoPlayer.duration));
        }
        hideOverlay();
      }, { once: true });
      return;
    }
    if (!sessionId || typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      showDiskFallback(null);
      return;
    }
    try {
      const [store, metaRes] = await Promise.all([
        new Promise((r) => chrome.storage.local.get([`live_meta_${sessionId}`, "latest_live_meta"], r)),
        new Promise((r) => chrome.runtime.sendMessage({ type: "GET_LIVE_SESSION_META", sessionId }, (res) => r(chrome.runtime.lastError ? null : res)))
      ]);
      const meta = metaRes?.metadata || store?.[`live_meta_${sessionId}`] || store?.latest_live_meta || null;
      const totalChunks = metaRes?.chunkCount || 0;
      if (!meta) {
        showDiskFallback(null);
        return;
      }
      activeMetadata = meta;
      renderMeta(meta);
      findFile(meta);
      const mime = meta.mimeType || "video/webm";
      const playableMime = mime.toLowerCase().includes("matroska") ? "video/webm" : mime;
      if (totalChunks > 0) {
        const maxChunks = Math.min(totalChunks, 32);
        const arrays = [];
        for (let i = 0; i < maxChunks; i++) {
          const chunk = await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: "GET_LIVE_SESSION_CHUNK", sessionId, index: i }, (res) => resolve(chrome.runtime.lastError ? null : res));
          });
          if (!chunk?.chunk) break;
          arrays.push(base64ToUint8Array(chunk.chunk));
        }
        if (arrays.length > 0) {
          const blob = new Blob(arrays, { type: playableMime });
          activeBlobObj = blob;
          activeBlobUrl = URL.createObjectURL(blob);
          videoPlayer.src = activeBlobUrl;
          videoPlayer.load();
          videoPlayer.addEventListener("loadedmetadata", () => {
            if (trimEndInput && Number.isFinite(videoPlayer.duration) && videoPlayer.duration > 0) {
              trimEndInput.value = String(Math.round(videoPlayer.duration * 10) / 10);
            } else if (trimEndInput && meta.duration) {
              trimEndInput.value = String(meta.duration);
            }
            hideOverlay();
          }, { once: true });
          videoPlayer.addEventListener("loadeddata", hideOverlay, { once: true });
          videoPlayer.addEventListener("canplay", hideOverlay, { once: true });
          videoPlayer.addEventListener("error", () => showDiskFallback(meta), { once: true });
          return;
        }
      }
      showDiskFallback(meta);
    } catch (err) {
      log.warn("Preview load fell back to disk", err);
      showDiskFallback(activeMetadata);
    }
  })();
})();
