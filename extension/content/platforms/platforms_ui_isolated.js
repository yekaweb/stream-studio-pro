/* Built by Stream Studio Pro esbuild pipeline (do not edit bundle directly; edit src/) */
(() => {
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

  // src/shared/bridge.js
  var log = createLogger("bridge");
  function generateNonce() {
    const bytes = new Uint8Array(16);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  function getOrCreatePageNonce(attrName = "data-ssp-nonce") {
    const root = document.documentElement;
    if (!root) return generateNonce();
    const existing = root.getAttribute(attrName);
    if (existing && existing.length >= 16) return existing;
    const fresh = generateNonce();
    root.setAttribute(attrName, fresh);
    return fresh;
  }
  function createWindowBridge(channel, side, attrName = "data-ssp-nonce") {
    const nonce = getOrCreatePageNonce(attrName);
    const origin = window.location && window.location.origin && window.location.origin !== "null" ? window.location.origin : "*";
    function post(type, payload = {}) {
      try {
        window.postMessage({ channel, from: side, nonce, type, payload }, origin);
      } catch (err) {
        log.warn(`postMessage failed on ${channel}`, err);
      }
    }
    function onMessage(handler) {
      const listener = (ev) => {
        if (ev.source !== window) return;
        if (origin !== "*" && ev.origin !== origin) return;
        const msg = ev.data;
        if (!msg || msg.channel !== channel || msg.from === side) return;
        if (msg.nonce !== nonce) return;
        handler(msg.type, msg.payload || {});
      };
      window.addEventListener("message", listener);
      return () => window.removeEventListener("message", listener);
    }
    return { post, onMessage, nonce };
  }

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
  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return "0.0 MB";
    const mb = n / (1024 * 1024);
    if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
    if (mb < 0.1) return `${(n / 1024).toFixed(0)} KB`;
    return `${mb.toFixed(1)} MB`;
  }
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || "");
        resolve(res.split(",")[1] || "");
      };
      reader.onerror = () => reject(reader.error || new Error("FileReader failed"));
      reader.readAsDataURL(blob);
    });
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

  // src/shared/filename_builder.js
  function formatTimestampForFilename(ts) {
    const num = Number(ts);
    if (!Number.isFinite(num) || num <= 0) return "";
    const ms = num < 1e12 ? num * 1e3 : num;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime()) || d.getFullYear() < 2010 || d.getFullYear() > 2100) return "";
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}_${hh}${mi}`;
  }
  var CONTENT_TYPE_LABELS = {
    post: "Post",
    photo: "Post",
    video: "Video",
    reel: "Reel",
    carousel: "Carousel",
    slideshow: "Slideshow",
    story: "Story",
    highlight: "Highlight",
    live: "Live",
    clip: "Clip"
  };
  function applyFilenameTemplate(template, tokens = {}) {
    const raw = String(template || "").trim();
    if (!raw) return "";
    let rendered = raw.replace(/\{platform\}/gi, tokens.platform || "MEDIA").replace(/\{username\}/gi, tokens.username || "creator").replace(/\{type\}/gi, tokens.type || "Post").replace(/\{slide\}/gi, tokens.slide || "Single").replace(/\{kind\}/gi, tokens.kind || "Video").replace(/\{date\}/gi, tokens.date || "").replace(/\{id\}/gi, tokens.id || "");
    rendered = rendered.replace(/__+/g, "_").replace(/^_+|_+$/g, "").replace(/\.\{ext\}/gi, "");
    const cleanBase = sanitizeFilename(rendered, "media_file", 160);
    const ext = sanitizeFilename(tokens.ext || "mp4", "mp4", 8).toLowerCase();
    return cleanBase.endsWith(`.${ext}`) ? cleanBase : `${cleanBase}.${ext}`;
  }
  function buildDescriptiveFilename({
    platform = "IG",
    username = "creator",
    contentType = "post",
    slideIndex = 0,
    totalSlides = 1,
    mediaKind = "video",
    postedAt = 0,
    code = "",
    ext = "",
    template = ""
  } = {}) {
    const platTag = sanitizeFilename(platform, "MEDIA", 10).toUpperCase();
    const userPart = sanitizeFilename(String(username || "creator").replace(/^@+/, ""), "creator", 28);
    const rawType = String(contentType || "post").toLowerCase();
    const typeLabel = CONTENT_TYPE_LABELS[rawType] || sanitizeFilename(rawType, "Post", 16);
    const total = Math.max(1, Number(totalSlides) || 1);
    const idx = Math.max(0, Number(slideIndex) || 0);
    const padWidth = total >= 100 ? 3 : 2;
    let slideLabel = "";
    if (rawType !== "live") {
      if (total > 1) {
        const curStr = String(idx + 1).padStart(padWidth, "0");
        const totStr = String(total).padStart(padWidth, "0");
        slideLabel = `Slide${curStr}of${totStr}`;
      } else {
        slideLabel = "Single";
      }
    }
    const kindNorm = String(mediaKind || "video").toLowerCase();
    const kindLabel = kindNorm === "image" || kindNorm === "photo" ? "Photo" : kindNorm === "audio" ? "Audio" : "Video";
    const datePart = formatTimestampForFilename(postedAt) || `Saved_${formatTimestampForFilename(Date.now())}`;
    const rawCode = String(code || "").trim();
    const shortCode = rawCode.length > 14 ? rawCode.slice(-12) : rawCode;
    const codePart = shortCode ? sanitizeFilename(shortCode, "", 16) : "";
    const resolvedExt = sanitizeFilename(
      ext || (kindLabel === "Photo" ? "jpg" : kindLabel === "Audio" ? "mp3" : "mp4"),
      "mp4",
      8
    ).toLowerCase();
    if (template && String(template).trim()) {
      const templated = applyFilenameTemplate(template, {
        platform: platTag,
        username: userPart,
        type: typeLabel,
        slide: slideLabel || "Live",
        kind: kindLabel,
        date: datePart,
        id: codePart || "0",
        ext: resolvedExt
      });
      if (templated) return templated;
    }
    const parts = [platTag, userPart, typeLabel, slideLabel, kindLabel, datePart, codePart].filter(Boolean);
    return `${parts.join("_")}.${resolvedExt}`;
  }
  function buildMediaTargetFolder({ baseFolder = "StreamStudio_Media", platformFolder = "", username = "", subfolderByUser = true } = {}) {
    const segments = [sanitizeFolderPath(baseFolder, "StreamStudio_Media")];
    if (platformFolder) {
      const p = sanitizeFilename(platformFolder, "", 24);
      if (p) segments.push(p);
    }
    if (subfolderByUser && username) {
      const u = sanitizeFilename(String(username).replace(/^@+/, ""), "", 32);
      if (u) segments.push(u);
    }
    return sanitizeFolderPath(segments.join("/"), "StreamStudio_Media");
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

  // src/shared/chat_logger.js
  var log2 = createLogger("chat-logger");
  var CHAT_SELECTORS = [
    ".chat-scrollable-area__message-container .chat-line__message",
    // Twitch
    '[data-test-selector="chat-line-message"]',
    '[class*="chat-entry"]',
    // Kick
    "#chatroom .chat-message-item",
    '[class*="live_chatting_message"]',
    // CHZZK
    '[class*="chatting-list"] li',
    // SOOP / Afreeca
    ".chat-list .chat-item",
    // Trovo / Bigo / Aparat
    '[data-e2e="chat-message"]',
    // TikTok
    ".rumble-chat--message",
    "yt-live-chat-text-message-renderer"
    // YouTube Live Chat
  ];
  function formatSrtTimestamp(ms) {
    const safeMs = Math.max(0, Math.floor(Number(ms) || 0));
    const hrs = Math.floor(safeMs / 36e5);
    const mins = Math.floor(safeMs % 36e5 / 6e4);
    const secs = Math.floor(safeMs % 6e4 / 1e3);
    const millis = safeMs % 1e3;
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(millis).padStart(3, "0")}`;
  }
  function buildChatSrt(messages = []) {
    if (!Array.isArray(messages) || messages.length === 0) return "";
    const blocks = [];
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      const startMs = Math.max(0, Number(m.offsetMs) || 0);
      const nextMs = messages[i + 1] ? Number(messages[i + 1].offsetMs) : startMs + 4500;
      const endMs = Math.max(startMs + 1500, Math.min(startMs + 6e3, nextMs));
      const author = String(m.author || "Viewer").trim();
      const text = String(m.text || "").trim();
      if (!text) continue;
      blocks.push(`${blocks.length + 1}
${formatSrtTimestamp(startMs)} --> ${formatSrtTimestamp(endMs)}
${author}: ${text}`);
    }
    return blocks.join("\n\n");
  }
  function extractAuthorAndText(node) {
    if (!node || typeof node.querySelector !== "function") return null;
    const authorEl = node.querySelector('.chat-author__display-name, [class*="username"], [class*="author"], [data-e2e="chat-message-owner"], #author-name, strong');
    const textEl = node.querySelector('.text-fragment, [class*="message-text"], [class*="chat-body"], [data-e2e="chat-message-content"], #message, span:last-child');
    const author = (authorEl?.textContent || "").trim() || "Viewer";
    let text = (textEl?.textContent || node.textContent || "").trim();
    if (authorEl && text.startsWith(author)) {
      text = text.slice(author.length).replace(/^[:\s]+/, "").trim();
    }
    if (!text || text.length > 300) return null;
    return { author: author.slice(0, 48), text };
  }
  function createLiveChatLogger() {
    let observer = null;
    let startedAt = 0;
    let running = false;
    let messages = [];
    const seenKeys = /* @__PURE__ */ new Set();
    function captureNode(node) {
      if (!running || !node || node.nodeType !== 1) return;
      const targets = [];
      for (const sel of CHAT_SELECTORS) {
        if (node.matches?.(sel)) targets.push(node);
        const nested = node.querySelectorAll?.(sel);
        if (nested?.length) {
          for (const el of nested) targets.push(el);
        }
      }
      for (const el of targets) {
        const parsed = extractAuthorAndText(el);
        if (!parsed) continue;
        const bucket = Math.floor((Date.now() - startedAt) / 2e3);
        const dedupeKey = `${parsed.author}|${parsed.text}|${bucket}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);
        if (seenKeys.size > 4e3) seenKeys.clear();
        messages.push({
          offsetMs: Math.max(0, Date.now() - startedAt),
          author: parsed.author,
          text: parsed.text
        });
      }
    }
    return {
      start(startTimeMs = Date.now()) {
        this.stop();
        if (typeof MutationObserver === "undefined" || typeof document === "undefined") return;
        startedAt = startTimeMs;
        messages = [];
        seenKeys.clear();
        running = true;
        try {
          observer = new MutationObserver((mutations) => {
            for (const m of mutations) {
              for (const added of m.addedNodes) captureNode(added);
            }
          });
          observer.observe(document.body, { childList: true, subtree: true });
          const chatDoc = document.querySelector("iframe#chatframe")?.contentDocument;
          if (chatDoc?.body) {
            observer.observe(chatDoc.body, { childList: true, subtree: true });
          }
        } catch (err) {
          log2.debug("Chat observer attach skipped", err);
        }
      },
      stop() {
        running = false;
        if (observer) {
          observer.disconnect();
          observer = null;
        }
        const snapshot = messages.slice();
        messages = [];
        return snapshot;
      },
      getCount() {
        return messages.length;
      }
    };
  }

  // src/shared/frame_snapper.js
  var TRACKING_KEYS = /* @__PURE__ */ new Set([
    "s",
    "t",
    "si",
    "pp",
    "ref",
    "ref_src",
    "ref_url",
    "feature",
    "mibextid",
    "rdt",
    "share_id",
    "source",
    "igsh",
    "igshid",
    "fbclid",
    "gclid",
    "mc_cid",
    "mc_eid",
    "_r",
    "_t",
    "sender_device",
    "sender_web_id"
  ]);
  function stripTrackingParams(rawUrl) {
    try {
      const u = new URL(String(rawUrl || ""));
      if (!/^https?:$/i.test(u.protocol)) return String(rawUrl || "");
      const isYouTube = /(?:^|\.)(?:youtube\.com|youtu\.be)$/i.test(u.hostname);
      const toDelete = [];
      u.searchParams.forEach((_, key) => {
        const low = key.toLowerCase();
        if (isYouTube && low === "t") return;
        if (low.startsWith("utm_") || TRACKING_KEYS.has(low)) {
          toDelete.push(key);
        }
      });
      for (const key of toDelete) u.searchParams.delete(key);
      return u.toString();
    } catch (err) {
      return String(rawUrl || "");
    }
  }
  async function snapVideoFrame({ videoEl, platform = "MEDIA", username = "creator", folder = "StreamStudio_Media", sendBg = null }) {
    if (!videoEl || !(videoEl.videoWidth > 0 && videoEl.videoHeight > 0)) {
      return { ok: false, error: "No decoded video frame available yet." };
    }
    const canvas = document.createElement("canvas");
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { ok: false, error: "Canvas 2D unavailable." };
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    let blob = null;
    try {
      blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    } catch (err) {
      return { ok: false, error: "Cross-origin video protected frame pixels; try Tab Capture." };
    }
    if (!blob) return { ok: false, error: "Frame capture failed (protected CORS video)." };
    const cleanUser = sanitizeFilename(username || "frame", "frame", 24);
    const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:T]/g, "-").slice(0, 19);
    const filename = `${sanitizeFilename(platform, "SNAP", 8).toUpperCase()}_${cleanUser}_Snap_${canvas.width}x${canvas.height}_${stamp}.png`;
    if (typeof sendBg === "function") {
      await sendBg({ type: "REGISTER_PENDING_DOWNLOAD_FOLDER", fileName: filename, folder });
    }
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 3e4);
    if (typeof sendBg === "function") {
      sendBg({
        type: "RECORD_MEDIA_HISTORY",
        entry: {
          filename,
          folder,
          platform,
          username: cleanUser,
          kind: "photo",
          bytes: blob.size,
          sourceUrl: window.location.href
        }
      });
    }
    return { ok: true, filename, folder, width: canvas.width, height: canvas.height, previewUrl: canvas.toDataURL("image/jpeg", 0.6) };
  }

  // src/shared/live_recorder.js
  var log3 = createLogger("live-recorder");
  var mediaElementAudioCache = /* @__PURE__ */ new WeakMap();
  function rankVideoCandidates(candidates = []) {
    return candidates.slice().sort((a, b) => {
      const aOnScreen = a.visibleArea > 0 ? 1 : 0;
      const bOnScreen = b.visibleArea > 0 ? 1 : 0;
      if (aOnScreen !== bOnScreen) return bOnScreen - aOnScreen;
      if (a.playing !== b.playing) return b.playing ? 1 : -1;
      return b.visibleArea - a.visibleArea;
    });
  }
  function createDirectCanvasStream(videoEl, preferredAudioTracks = []) {
    const rawW = Number(videoEl?.videoWidth) || Number(videoEl?.clientWidth) || 720;
    const rawH = Number(videoEl?.videoHeight) || Number(videoEl?.clientHeight) || 1280;
    const scale = Math.min(1, 1280 / Math.max(rawW, rawH));
    const w = Math.max(2, Math.floor(rawW * scale / 2) * 2);
    const h = Math.max(2, Math.floor(rawH * scale / 2) * 2);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    try {
      ctx.drawImage(videoEl, 0, 0, w, h);
      ctx.getImageData(0, 0, 1, 1);
    } catch (err) {
      log3.debug("Direct canvas pixel read blocked (CORS)", err);
      return null;
    }
    let active = true;
    const drawTimer = setInterval(() => {
      if (!active || !videoEl || videoEl.paused || videoEl.ended || videoEl.readyState < 2) return;
      try {
        ctx.drawImage(videoEl, 0, 0, w, h);
      } catch (err) {
        active = false;
        log3.debug("Canvas frame draw stopped", err);
      }
    }, 33);
    const outStream = canvas.captureStream(30);
    const audioTracks = Array.isArray(preferredAudioTracks) ? preferredAudioTracks.filter((t) => t && t.readyState === "live") : [];
    if (audioTracks.length > 0) {
      audioTracks.forEach((t) => outStream.addTrack(t));
    } else if (typeof AudioContext !== "undefined" || typeof webkitAudioContext !== "undefined") {
      try {
        let cached = mediaElementAudioCache.get(videoEl);
        if (!cached) {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          const audioCtx = new Ctx();
          const src = audioCtx.createMediaElementSource(videoEl);
          const dest = audioCtx.createMediaStreamDestination();
          src.connect(audioCtx.destination);
          src.connect(dest);
          cached = { audioCtx, dest };
          mediaElementAudioCache.set(videoEl, cached);
        }
        cached.dest.stream.getAudioTracks().forEach((t) => outStream.addTrack(t));
      } catch (err) {
        log3.debug("Canvas WebAudio capture fallback skipped", err);
      }
    }
    return {
      stream: outStream,
      cleanup: () => {
        active = false;
        clearInterval(drawTimer);
      }
    };
  }
  function createLiveStreamRecorder({
    platformCode = "WEB",
    platformName = "Live Stream",
    platformFolder = "Web",
    getPrefs,
    getUsername,
    sendBg,
    onToast,
    onStateChange
  }) {
    const rec = {
      state: "IDLE",
      sessionId: null,
      mediaRecorder: null,
      activeStream: null,
      abortController: null,
      chunks: [],
      videoEl: null,
      username: "stream",
      startTime: 0,
      pauseStart: 0,
      pausedTotal: 0,
      elapsedSec: 0,
      mimeType: "video/webm",
      ext: "webm",
      formatLabel: "WebM",
      ticker: null,
      watchdog: null,
      stallWarnTimer: null,
      finalizeTimer: null,
      emptiedTimer: null,
      isFinalizing: false,
      emergencySaved: false,
      lostTicks: 0,
      stalledSeconds: 0,
      frozenPlayerSeconds: 0,
      lastTotalBytes: 0,
      usedTabCapture: false,
      directSource: "element",
      startHref: "",
      canvasCleanup: null,
      bookmarks: [],
      audioLevel: 0,
      audioCtx: null,
      analyser: null,
      analyserData: null
    };
    const chatLogger = createLiveChatLogger();
    function setupAudioAnalyser(stream) {
      if (rec.audioCtx) {
        rec.audioCtx.close().catch((err) => log3.debug("AudioContext close skipped", err));
        rec.audioCtx = null;
        rec.analyser = null;
        rec.analyserData = null;
      }
      if (typeof AudioContext === "undefined" && typeof webkitAudioContext === "undefined") return;
      if (!stream || stream.getAudioTracks().length === 0) return;
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        const ctx = new Ctx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        rec.audioCtx = ctx;
        rec.analyser = analyser;
        rec.analyserData = new Uint8Array(analyser.frequencyBinCount);
      } catch (err) {
        log3.debug("Audio VU setup skipped", err);
      }
    }
    function sampleAudioLevel() {
      if (!rec.analyser || !rec.analyserData) return 0;
      rec.analyser.getByteFrequencyData(rec.analyserData);
      let sum = 0;
      for (let i = 0; i < rec.analyserData.length; i++) sum += rec.analyserData[i];
      return Math.min(1, sum / rec.analyserData.length / 90);
    }
    function getTotalBytes() {
      return rec.chunks.reduce((acc, c) => acc + (c.size || 0), 0);
    }
    function findBestLiveVideo() {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const scored = Array.from(document.querySelectorAll("video")).filter((v) => v.dataset?.desivdoHiddenFeed !== "1").filter((v) => {
        const st = window.getComputedStyle(v);
        return st && st.display !== "none" && st.visibility !== "hidden" && Number(st.opacity || 1) > 0.05;
      }).map((v) => {
        const r = v.getBoundingClientRect();
        const visW = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
        const visH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
        const visibleArea = visW * visH;
        const hasDims = r.width >= 150 && r.height >= 120 || v.videoWidth >= 150 && v.videoHeight >= 120;
        const playing = !v.paused && !v.ended && v.readyState >= 2 && v.videoWidth > 0;
        return { v, visibleArea, hasDims, playing };
      }).filter((item) => item.hasDims || Boolean(item.v.srcObject));
      if (!scored.length) return null;
      return rankVideoCandidates(scored)[0].v;
    }
    function buildFolder(user) {
      const p = getPrefs();
      return buildMediaTargetFolder({
        baseFolder: p.mediaFolder || "StreamStudio_Media",
        platformFolder,
        username: user,
        subfolderByUser: p.subfolderByUser !== false
      });
    }
    function resetToIdle() {
      clearInterval(rec.ticker);
      clearTimeout(rec.watchdog);
      clearTimeout(rec.stallWarnTimer);
      clearTimeout(rec.finalizeTimer);
      clearTimeout(rec.emptiedTimer);
      rec.ticker = null;
      rec.watchdog = null;
      rec.stallWarnTimer = null;
      rec.finalizeTimer = null;
      rec.emptiedTimer = null;
      if (rec.canvasCleanup) {
        rec.canvasCleanup();
        rec.canvasCleanup = null;
      }
      if (rec.abortController) {
        rec.abortController.abort();
        rec.abortController = null;
      }
      if (rec.activeStream) {
        rec.activeStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch (err) {
            log3.debug("Track stop notice", err);
          }
        });
        rec.activeStream = null;
      }
      if (rec.sessionId) sendBg({ type: "UNREGISTER_ACTIVE_LIVE", sessionId: rec.sessionId });
      if (rec.audioCtx) {
        rec.audioCtx.close().catch((err) => log3.debug("AudioContext cleanup notice", err));
        rec.audioCtx = null;
      }
      rec.analyser = null;
      rec.analyserData = null;
      rec.audioLevel = 0;
      rec.bookmarks = [];
      chatLogger.stop();
      rec.state = "IDLE";
      rec.isFinalizing = false;
      rec.emergencySaved = false;
      rec.lostTicks = 0;
      rec.stalledSeconds = 0;
      rec.frozenPlayerSeconds = 0;
      rec.lastTotalBytes = 0;
      rec.directSource = "element";
      rec.startHref = "";
      rec.sessionId = null;
      rec.mediaRecorder = null;
      rec.videoEl = null;
      rec.chunks = [];
      onStateChange?.(getPublicState());
    }
    async function start({ useTabCapture = false } = {}) {
      if (rec.state !== "IDLE") {
        log3.warn(`Blocked start because recorder is currently ${rec.state}`);
        return;
      }
      let stream = null;
      let videoEl = null;
      let directAudioTracks = [];
      let directSource = "element";
      const isTabMode = Boolean(useTabCapture);
      if (!isTabMode) {
        videoEl = findBestLiveVideo();
        if (!videoEl) {
          onToast("No active video player found on screen. Play the live stream first or use Tab Capture.", "warn", "Tab Capture", () => start({ useTabCapture: true }));
          return;
        }
        try {
          const cap = typeof videoEl.captureStream === "function" ? videoEl.captureStream() : typeof videoEl.mozCaptureStream === "function" ? videoEl.mozCaptureStream() : null;
          if (cap) {
            directAudioTracks = cap.getAudioTracks().filter((t) => t.readyState === "live");
            const hasLiveVideo = cap.getVideoTracks().some((t) => t.readyState === "live" && !t.muted);
            if (hasLiveVideo) {
              stream = cap;
              directSource = "element";
            } else {
              cap.getVideoTracks().forEach((t) => t.stop());
            }
          }
        } catch (err) {
          log3.debug("video.captureStream unavailable, trying direct canvas capture", err);
        }
        if (!stream) {
          const canvasCap = createDirectCanvasStream(videoEl, directAudioTracks);
          if (canvasCap?.stream) {
            stream = canvasCap.stream;
            rec.canvasCleanup = canvasCap.cleanup;
            directSource = "canvas";
          }
        }
        if (!stream) {
          directAudioTracks.forEach((t) => t.stop());
          onToast("Site blocked direct pixel capture (CORS). Click Tab Capture to record with browser permission.", "warn", "Tab Capture", () => start({ useTabCapture: true }));
          return;
        }
      } else {
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: 30 },
            audio: true,
            preferCurrentTab: true
          });
          if (!videoEl) videoEl = findBestLiveVideo();
        } catch (err) {
          onToast(`Capture cancelled: ${err?.message || "Permission required"}`, "warn");
          return;
        }
      }
      if (!stream || stream.getTracks().length === 0) {
        onToast("No active video stream tracks available to record.", "warn");
        return;
      }
      const prefs = getPrefs();
      const hasAudio = stream.getAudioTracks().some((t) => t.readyState === "live");
      const fmt = resolveRecordingFormat(prefs.videoFormat || "mp4", null, { hasAudio });
      rec.abortController = new AbortController();
      rec.activeStream = stream;
      rec.videoEl = videoEl;
      rec.usedTabCapture = isTabMode;
      rec.directSource = directSource;
      rec.startHref = window.location.href;
      rec.isFinalizing = false;
      rec.emergencySaved = false;
      rec.username = (getUsername?.() || window.location.hostname.replace(/^www\./, "")).trim();
      rec.sessionId = `ssplive_${platformCode.toLowerCase()}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      rec.mimeType = fmt.mimeType;
      rec.ext = fmt.ext;
      rec.formatLabel = fmt.label;
      rec.chunks = [];
      rec.bookmarks = [];
      rec.audioLevel = 0;
      rec.startTime = Date.now();
      rec.pausedTotal = 0;
      rec.elapsedSec = 0;
      rec.lostTicks = 0;
      rec.state = "RECORDING";
      setupAudioAnalyser(stream);
      if (prefs.enableChatLogger !== false) {
        chatLogger.start(rec.startTime);
      }
      const launch = (useMime, allowRetryDefault = true, targetStream = rec.activeStream) => {
        clearTimeout(rec.watchdog);
        clearTimeout(rec.stallWarnTimer);
        const opts = { videoBitsPerSecond: 35e5 };
        if (useMime && MediaRecorder.isTypeSupported(useMime)) {
          opts.mimeType = useMime;
          rec.mimeType = useMime;
        }
        let mr;
        try {
          mr = new MediaRecorder(targetStream, opts);
        } catch (err) {
          if (allowRetryDefault) {
            log3.warn(`MediaRecorder failed with ${useMime}, retrying browser default`, err);
            rec.mimeType = "video/webm";
            rec.ext = "webm";
            rec.formatLabel = "WebM";
            launch("", false, targetStream);
            return;
          }
          log3.error("MediaRecorder initialization failed", err);
          onToast(`Recorder failed to start: ${err?.message || "Unsupported stream"}`, "error");
          resetToIdle();
          return;
        }
        rec.mediaRecorder = mr;
        mr.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            rec.chunks.push(e.data);
            clearTimeout(rec.watchdog);
            clearTimeout(rec.stallWarnTimer);
            onStateChange?.(getPublicState());
          }
        };
        mr.onerror = (ev) => {
          log3.error("MediaRecorder runtime error", ev?.error || ev);
          onToast("Stream encoder error occurred; saving captured buffer.", "warn");
        };
        mr.onstop = () => {
          if (!mr.__recovering) finalize();
        };
        try {
          mr.start(1e3);
        } catch (startErr) {
          log3.error("MediaRecorder.start failed", startErr);
          onToast("Could not start stream recorder. Try Tab Capture button.", "error");
          resetToIdle();
          return;
        }
        rec.watchdog = setTimeout(() => {
          if (rec.state !== "RECORDING" || rec.chunks.length > 0 || rec.mediaRecorder !== mr) return;
          if (!rec.usedTabCapture && rec.directSource === "element" && rec.videoEl) {
            const fallbackAudio = rec.activeStream ? rec.activeStream.getAudioTracks().filter((t) => t.readyState === "live") : [];
            const canvasCap = createDirectCanvasStream(rec.videoEl, fallbackAudio);
            if (canvasCap?.stream) {
              log3.warn("0-byte element capture detected at 2.2s; upgrading silently to direct Canvas stream");
              mr.__recovering = true;
              try {
                mr.stop();
              } catch (err) {
                log3.debug("Watchdog stop notice", err);
              }
              if (rec.activeStream) {
                rec.activeStream.getVideoTracks().forEach((t) => t.stop());
              }
              rec.activeStream = canvasCap.stream;
              rec.canvasCleanup = canvasCap.cleanup;
              rec.directSource = "canvas";
              setupAudioAnalyser(canvasCap.stream);
              rec.ext = "webm";
              rec.formatLabel = "WebM";
              launch("video/webm", false, canvasCap.stream);
              return;
            }
          }
          log3.warn("0-byte stream detected at 2.2s, switching to browser-default WebM");
          mr.__recovering = true;
          try {
            mr.stop();
          } catch (err) {
            log3.debug("Watchdog stop notice", err);
          }
          rec.ext = "webm";
          rec.formatLabel = "WebM";
          launch("", false, targetStream);
          rec.stallWarnTimer = setTimeout(() => {
            if (rec.state === "RECORDING" && rec.chunks.length === 0 && !rec.usedTabCapture) {
              onToast('Direct stream returned 0 B on this player. Click Stop, then use "Tab Capture".', "warn");
            }
          }, 3500);
        }, 2200);
      };
      launch(rec.mimeType, true, stream);
      const sig = rec.abortController.signal;
      stream.getTracks().forEach((t) => {
        t.addEventListener("ended", () => {
          if (rec.state === "RECORDING" || rec.state === "PAUSED") stop("Stream capture ended");
        }, { once: true, signal: sig });
      });
      if (videoEl) {
        videoEl.addEventListener("ended", () => {
          if ((rec.state === "RECORDING" || rec.state === "PAUSED") && rec.chunks.length > 0) {
            setTimeout(() => stop("Live stream ended"), 250);
          }
        }, { once: true, signal: sig });
        videoEl.addEventListener("emptied", () => {
          if ((rec.state === "RECORDING" || rec.state === "PAUSED") && rec.chunks.length > 0) {
            clearTimeout(rec.emptiedTimer);
            rec.emptiedTimer = setTimeout(() => {
              if ((rec.state === "RECORDING" || rec.state === "PAUSED") && (!videoEl.isConnected || videoEl.readyState === 0)) {
                stop("Live stream ended");
              }
            }, 1200);
          }
        }, { signal: sig });
      }
      sendBg({
        type: "REGISTER_ACTIVE_LIVE",
        sessionId: rec.sessionId,
        modelName: rec.username,
        siteName: platformName,
        startTime: rec.startTime,
        pageUrl: window.location.href
      });
      clearInterval(rec.ticker);
      rec.ticker = setInterval(() => {
        if (rec.state !== "RECORDING") return;
        rec.elapsedSec = Math.max(0, Math.floor((Date.now() - rec.startTime) / 1e3) - rec.pausedTotal);
        rec.audioLevel = sampleAudioLevel();
        const totalBytes = getTotalBytes();
        onStateChange?.(getPublicState());
        sendBg({
          type: "UPDATE_ACTIVE_LIVE_PROGRESS",
          sessionId: rec.sessionId,
          elapsedSeconds: rec.elapsedSec,
          bytesRecorded: totalBytes,
          formattedSize: formatBytes(totalBytes),
          formattedDuration: formatDuration(rec.elapsedSec),
          status: rec.state
        });
        if (!rec.usedTabCapture && rec.startHref && window.location.href !== rec.startHref && rec.chunks.length > 0) {
          stop("Switched stream page");
          return;
        }
        if (rec.videoEl && (rec.videoEl.ended || !document.contains(rec.videoEl) || rec.videoEl.readyState === 0 && rec.videoEl.paused)) {
          rec.lostTicks += 1;
          if (rec.lostTicks >= 2 && (rec.chunks.length > 0 || !rec.usedTabCapture)) {
            stop(rec.chunks.length > 0 ? "Live stream ended" : "");
            return;
          }
        } else {
          rec.lostTicks = 0;
        }
        if (!rec.usedTabCapture && rec.chunks.length > 0) {
          if (totalBytes === rec.lastTotalBytes) rec.stalledSeconds += 1;
          else rec.stalledSeconds = 0;
          rec.lastTotalBytes = totalBytes;
          if (rec.videoEl && (rec.videoEl.paused || rec.videoEl.readyState < 3)) {
            rec.frozenPlayerSeconds += 1;
          } else {
            rec.frozenPlayerSeconds = 0;
          }
          if (rec.frozenPlayerSeconds >= 8 || rec.stalledSeconds >= 12) {
            stop("Live stream ended");
          }
        }
      }, 1e3);
      onStateChange?.(getPublicState());
    }
    function togglePause() {
      if (!rec.mediaRecorder) return;
      if (rec.state === "RECORDING") {
        rec.mediaRecorder.pause();
        rec.state = "PAUSED";
        rec.pauseStart = Date.now();
      } else if (rec.state === "PAUSED") {
        rec.mediaRecorder.resume();
        rec.state = "RECORDING";
        rec.pausedTotal += Math.floor((Date.now() - rec.pauseStart) / 1e3);
      }
      sendBg({ type: "UPDATE_ACTIVE_LIVE_PROGRESS", sessionId: rec.sessionId, status: rec.state });
      onStateChange?.(getPublicState());
    }
    function stop(reason = "") {
      if (rec.state === "IDLE" || rec.state === "SAVING") return;
      rec.state = "SAVING";
      clearInterval(rec.ticker);
      clearTimeout(rec.watchdog);
      clearTimeout(rec.stallWarnTimer);
      if (reason) onToast(`${reason}. Saving recording...`, "info");
      onStateChange?.(getPublicState());
      clearTimeout(rec.finalizeTimer);
      rec.finalizeTimer = setTimeout(() => {
        if (rec.state === "SAVING" && !rec.isFinalizing) {
          log3.warn("MediaRecorder.onstop timeout reached; forcing finalize");
          finalize();
        }
      }, 1200);
      if (rec.mediaRecorder && rec.mediaRecorder.state !== "inactive") {
        try {
          if (typeof rec.mediaRecorder.requestData === "function") {
            rec.mediaRecorder.requestData();
          }
          rec.mediaRecorder.stop();
          return;
        } catch (err) {
          log3.warn("Live stop fallback triggered", err);
        }
      }
      finalize();
    }
    async function finalize() {
      if (rec.isFinalizing || rec.state === "IDLE") return;
      rec.isFinalizing = true;
      clearTimeout(rec.finalizeTimer);
      const sid = rec.sessionId;
      const chunks = rec.chunks.slice();
      const duration = rec.elapsedSec;
      const username = rec.username;
      const mime = rec.mimeType || "video/webm";
      const ext = mime.includes("mp4") ? "mp4" : mime.includes("matroska") ? "mkv" : rec.ext || "webm";
      const formatLabel = rec.formatLabel || "WebM";
      const startedAt = rec.startTime || Date.now();
      const wasDirect = !rec.usedTabCapture;
      const bookmarksSnapshot = rec.bookmarks.slice();
      const chatMessages = chatLogger.stop();
      resetToIdle();
      if (!chunks.length) {
        onToast(
          wasDirect ? 'No frames captured directly. Use the "Tab Capture" button next to Record Live.' : "No recording data captured.",
          "warn"
        );
        return;
      }
      let blob = new Blob(chunks, { type: mime });
      if (mime.includes("webm") && duration > 0 && blob.size > 64) {
        try {
          const headBuf = await blob.slice(0, Math.min(8192, blob.size)).arrayBuffer();
          const patched = patchWebmSeekableDuration(headBuf, duration * 1e3);
          if (patched.patched) {
            blob = new Blob([patched.buffer, blob.slice(Math.min(8192, blob.size))], { type: mime });
          }
        } catch (err) {
          log3.debug("WebM duration header patch skipped", err);
        }
      }
      const prefsSnapshot = getPrefs() || {};
      const folder = buildFolder(username);
      const fileName = buildDescriptiveFilename({
        platform: platformCode,
        username,
        contentType: "live",
        mediaKind: "video",
        postedAt: startedAt,
        ext,
        template: prefsSnapshot.filenameTemplate || ""
      });
      await sendBg({ type: "REGISTER_PENDING_DOWNLOAD_FOLDER", fileName, folder });
      sendBg({
        type: "RECORD_MEDIA_HISTORY",
        entry: {
          id: sid,
          filename: fileName,
          folder,
          platform: platformName,
          username,
          kind: "live",
          bytes: blob.size,
          durationSec: duration,
          sourceUrl: window.location.href,
          timestamp: Date.now()
        }
      });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 6e4);
      const meta = {
        sessionId: sid || `ssplive_${Date.now()}`,
        modelName: username,
        title: `${platformName}: ${username}`,
        siteName: platformName,
        duration,
        durationFormatted: formatDuration(duration),
        mimeType: mime,
        formatLabel,
        fileName,
        fileSize: blob.size,
        fileSizeFormatted: formatBytes(blob.size),
        partNumber: 1,
        targetFolder: folder,
        timestamp: Date.now(),
        pageUrl: window.location.href,
        bookmarks: bookmarksSnapshot,
        chatCount: chatMessages.length
      };
      await sendBg({ type: "CREATE_LIVE_SESSION", sessionId: meta.sessionId, metadata: meta });
      if (prefsSnapshot.enableChatLogger !== false && chatMessages.length > 0) {
        const srtText = buildChatSrt(chatMessages);
        if (srtText) {
          const srtName = `${fileName.replace(/\.[^.]+$/, "")}_chat.srt`;
          await sendBg({ type: "REGISTER_PENDING_DOWNLOAD_FOLDER", fileName: srtName, folder });
          const srtBlob = new Blob([srtText], { type: "text/plain;charset=utf-8" });
          const srtUrl = URL.createObjectURL(srtBlob);
          const aSrt = document.createElement("a");
          aSrt.href = srtUrl;
          aSrt.download = srtName;
          aSrt.style.display = "none";
          document.body.appendChild(aSrt);
          aSrt.click();
          aSrt.remove();
          setTimeout(() => URL.revokeObjectURL(srtUrl), 3e4);
        }
      }
      if (blob.size <= 48 * 1024 * 1024) {
        const sliceSize = 2 * 1024 * 1024;
        for (let i = 0; i < Math.ceil(blob.size / sliceSize); i++) {
          const b64 = await blobToBase64(blob.slice(i * sliceSize, Math.min(blob.size, (i + 1) * sliceSize)));
          await sendBg({ type: "APPEND_LIVE_BASE64_CHUNK", sessionId: meta.sessionId, chunk: b64 });
        }
      }
      onToast(`Recording saved (${formatBytes(blob.size)})`, "success", "Preview & Trim", () => {
        sendBg({ type: "OPEN_LIVE_PREVIEW_TAB", sessionId: meta.sessionId });
      });
    }
    function markBookmark(label = "") {
      if (rec.state !== "RECORDING" && rec.state !== "PAUSED") return null;
      const sec = rec.elapsedSec;
      const entry = { sec, label: String(label || `Highlight @ ${formatDuration(sec)}`).slice(0, 64) };
      rec.bookmarks.push(entry);
      onStateChange?.(getPublicState());
      return entry;
    }
    async function snapActiveFrame() {
      const v = rec.videoEl || findBestLiveVideo();
      const user = rec.username || getUsername?.() || window.location.hostname.replace(/^www\./, "");
      const res = await snapVideoFrame({
        videoEl: v,
        platform: platformCode,
        username: user,
        folder: buildFolder(user),
        sendBg
      });
      if (res.ok) {
        onToast(`HD Frame Saved (${res.width}x${res.height})`, {
          level: "success",
          thumbUrl: res.previewUrl,
          metaText: res.filename,
          actions: [{ label: "Show Folder", onClick: () => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName: res.filename }) }]
        });
      } else {
        onToast(res.error || "Frame snapshot unavailable", "warn");
      }
      return res;
    }
    function handleBeforeUnload() {
      if (rec.emergencySaved) return;
      if ((rec.state === "RECORDING" || rec.state === "PAUSED" || rec.state === "SAVING") && rec.chunks.length > 0) {
        rec.emergencySaved = true;
        try {
          const mime = rec.mimeType || "video/webm";
          const ext = mime.includes("mp4") ? "mp4" : mime.includes("matroska") ? "mkv" : rec.ext || "webm";
          const blob = new Blob(rec.chunks, { type: mime });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = buildDescriptiveFilename({
            platform: platformCode,
            username: rec.username,
            contentType: "live",
            mediaKind: "video",
            postedAt: rec.startTime || Date.now(),
            code: "Emergency",
            ext,
            template: (getPrefs() || {}).filenameTemplate || ""
          });
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch (err) {
          log3.warn("Emergency beforeunload save failed", err);
        }
      }
      if (rec.sessionId) sendBg({ type: "UNREGISTER_ACTIVE_LIVE", sessionId: rec.sessionId });
    }
    function getPublicState() {
      const muted = rec.videoEl ? rec.videoEl.muted || rec.videoEl.volume === 0 : false;
      return {
        state: rec.state,
        sessionId: rec.sessionId,
        elapsedSec: rec.elapsedSec,
        bytesRecorded: getTotalBytes(),
        muted,
        audioLevel: rec.audioLevel,
        bookmarkCount: rec.bookmarks.length,
        chatCount: chatLogger.getCount()
      };
    }
    return { start, togglePause, stop, handleBeforeUnload, getPublicState, markBookmark, snapActiveFrame };
  }

  // src/shared/floating_bar.js
  var log4 = createLogger("floating-bar");
  var MINIMIZE_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="6" y1="12" x2="18" y2="12"/></svg>';
  var EXPAND_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
  var posCache = /* @__PURE__ */ new Map();
  var cachedMinimalDefault = null;
  var cachedBarSkin = "flat";
  var cachedSafeBlur = false;
  function getPosKey() {
    const host = String(window.location.hostname || "web").toLowerCase().replace(/^www\./, "");
    return `ssp_bar_pos:${host}`;
  }
  function getCollapseKey() {
    const host = String(window.location.hostname || "web").toLowerCase().replace(/^www\./, "");
    return `ssp_bar_min:${host}`;
  }
  function applyBarSkin(bar, skin) {
    bar.classList.remove("dig-skin-flat", "dig-skin-stealth", "dig-skin-dot");
    const safe = ["flat", "stealth", "dot"].includes(skin) ? skin : "flat";
    bar.classList.add(`dig-skin-${safe}`);
  }
  function applyContentSafeBlur(enabled) {
    if (typeof document !== "undefined" && document.body) {
      document.body.classList.toggle("ssp-safe-blur", Boolean(enabled));
    }
  }
  function syncRuntimePrefs(s = {}, target = {}) {
    if (s.socialFolder) target.mediaFolder = s.socialFolder;
    if (s.socialSubfolderByUser !== void 0) target.subfolderByUser = s.socialSubfolderByUser !== false;
    if (s.videoFormat) target.videoFormat = s.videoFormat;
    target.filenameTemplate = s.filenameTemplate || "";
    target.enableChatLogger = s.enableChatLogger !== false;
    target.enableWatchlistAlerts = s.enableWatchlistAlerts !== false;
    target.enableSnapAndCleanLink = s.enableSnapAndCleanLink !== false;
    target.safeBlurMode = Boolean(s.safeBlurMode);
    target.barSkin = s.barSkin || "flat";
    cachedBarSkin = target.barSkin;
    cachedSafeBlur = target.safeBlurMode;
    applyContentSafeBlur(target.safeBlurMode);
    const existingBar = typeof document !== "undefined" ? document.getElementById("desivdoIgFloatingBar") : null;
    if (existingBar && !existingBar.querySelector("#digLiveTimer")) {
      applyBarSkin(existingBar, target.barSkin);
    }
    return target;
  }
  function clampPosition(left, bottom, bar) {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const rect = bar.getBoundingClientRect();
    const w = Math.max(80, rect.width || 220);
    const h = Math.max(36, rect.height || 44);
    return {
      left: Math.min(Math.max(8, left), Math.max(8, vw - w - 8)),
      bottom: Math.min(Math.max(8, bottom), Math.max(8, vh - h - 8))
    };
  }
  function applySavedPosition(bar, pos) {
    if (!pos || typeof pos.left !== "number" || typeof pos.bottom !== "number") return;
    const clamped = clampPosition(pos.left, pos.bottom, bar);
    bar.style.setProperty("left", `${Math.round(clamped.left)}px`, "important");
    bar.style.setProperty("bottom", `${Math.round(clamped.bottom)}px`, "important");
    bar.style.setProperty("right", "auto", "important");
    bar.style.setProperty("top", "auto", "important");
  }
  function loadStoredBarState(bar) {
    const posKey = getPosKey();
    const colKey = getCollapseKey();
    if (posCache.has(posKey)) applySavedPosition(bar, posCache.get(posKey));
    if (typeof chrome === "undefined" || !chrome.storage?.local) return;
    chrome.storage.local.get([posKey, colKey, "userSettings"], (res) => {
      if (chrome.runtime?.lastError) return;
      if (res?.[posKey]) {
        posCache.set(posKey, res[posKey]);
        applySavedPosition(bar, res[posKey]);
      }
      const minDefault = Boolean(res?.userSettings?.floatingBarMinimal);
      cachedMinimalDefault = minDefault;
      cachedBarSkin = res?.userSettings?.barSkin || "flat";
      cachedSafeBlur = Boolean(res?.userSettings?.safeBlurMode);
      applyBarSkin(bar, cachedBarSkin);
      applyContentSafeBlur(cachedSafeBlur);
      const isCollapsed = res?.[colKey] !== void 0 ? Boolean(res[colKey]) : minDefault || cachedBarSkin === "dot";
      posCache.set(colKey, isCollapsed);
      bar.classList.toggle("dig-bar-collapsed", isCollapsed);
      updateMinButton(bar, isCollapsed);
    });
  }
  function updateMinButton(bar, isCollapsed) {
    const btn = bar.querySelector(".dig-pill-min");
    if (!btn) return;
    btn.title = isCollapsed ? "Expand controls" : "Minimize bar";
    btn.innerHTML = isCollapsed ? EXPAND_SVG : MINIMIZE_SVG;
  }
  function attachFloatingBarEnhancements(bar, { allowMinimize = true, forceExpanded = false } = {}) {
    if (!bar) return;
    const posKey = getPosKey();
    const colKey = getCollapseKey();
    const initialCollapsed = forceExpanded ? false : posCache.has(colKey) ? Boolean(posCache.get(colKey)) : Boolean(cachedMinimalDefault) || cachedBarSkin === "dot";
    bar.classList.toggle("dig-bar-collapsed", initialCollapsed);
    applyBarSkin(bar, forceExpanded ? "flat" : cachedBarSkin);
    applyContentSafeBlur(cachedSafeBlur);
    const brand = bar.querySelector(".dig-float-brand");
    if (brand) {
      brand.title = "Drag to reposition";
      brand.style.cursor = "grab";
    }
    if (allowMinimize && !bar.querySelector(".dig-pill-min")) {
      const minBtn = document.createElement("button");
      minBtn.type = "button";
      minBtn.className = "dig-pill-btn dig-pill-min";
      minBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const next = !bar.classList.contains("dig-bar-collapsed");
        bar.classList.toggle("dig-bar-collapsed", next);
        posCache.set(colKey, next);
        updateMinButton(bar, next);
        if (typeof chrome !== "undefined" && chrome.storage?.local) {
          chrome.storage.local.set({ [colKey]: next }).catch((err) => log4.debug("Collapse save skipped", err));
        }
        requestAnimationFrame(() => applySavedPosition(bar, posCache.get(posKey)));
      });
      bar.appendChild(minBtn);
    }
    updateMinButton(bar, bar.classList.contains("dig-bar-collapsed"));
    if (!bar.dataset.sspDragBound) {
      bar.dataset.sspDragBound = "1";
      let dragging = false;
      let moved = false;
      let startX = 0;
      let startY = 0;
      let startLeft = 20;
      let startBottom = 20;
      bar.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        if (e.target.closest("button, a, input, select")) return;
        dragging = true;
        moved = false;
        const rect = bar.getBoundingClientRect();
        startX = e.clientX;
        startY = e.clientY;
        startLeft = rect.left;
        startBottom = (window.innerHeight || 800) - rect.bottom;
        bar.classList.add("dig-bar-dragging");
        if (bar.setPointerCapture) bar.setPointerCapture(e.pointerId);
      });
      bar.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true;
        const nextPos = clampPosition(startLeft + dx, startBottom - dy, bar);
        applySavedPosition(bar, nextPos);
        posCache.set(posKey, nextPos);
      });
      const endDrag = () => {
        if (!dragging) return;
        dragging = false;
        bar.classList.remove("dig-bar-dragging");
        if (moved && posCache.has(posKey) && typeof chrome !== "undefined" && chrome.storage?.local) {
          chrome.storage.local.set({ [posKey]: posCache.get(posKey) }).catch((err) => log4.debug("Pos save skipped", err));
        }
      };
      bar.addEventListener("pointerup", endDrag);
      bar.addEventListener("pointercancel", endDrag);
      loadStoredBarState(bar);
    } else {
      applySavedPosition(bar, posCache.get(posKey));
    }
  }
  function attachResolutionHoverBadge(btn, container) {
    if (!btn || !container || btn.dataset.sspResBound) return;
    btn.dataset.sspResBound = "1";
    btn.addEventListener("mouseenter", () => {
      const v = container.querySelector("video");
      if (v && v.videoWidth > 0 && v.videoHeight > 0) {
        btn.title = `Ready: ${v.videoWidth}x${v.videoHeight} Video`;
        btn.dataset.resBadge = `${v.videoHeight}p`;
        return;
      }
      const imgs = Array.from(container.querySelectorAll("img")).filter((im) => im.naturalWidth >= 180);
      if (imgs.length > 0) {
        imgs.sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight);
        const top = imgs[0];
        btn.title = `Ready: ${top.naturalWidth}x${top.naturalHeight} Photo`;
        btn.dataset.resBadge = `${Math.max(top.naturalWidth, top.naturalHeight)}px`;
      }
    });
  }
  function updateLiveVuMeter(recState) {
    const tEl = document.getElementById("digLiveTimer");
    if (tEl) tEl.innerText = formatDuration(recState.elapsedSec);
    const sEl = document.getElementById("digLiveSize");
    if (sEl) sEl.innerText = formatBytes(recState.bytesRecorded);
    const aEl = document.getElementById("digLiveAudio");
    if (aEl) {
      aEl.innerText = recState.muted ? "Muted" : "Audio On";
      aEl.style.color = recState.muted ? "#e5566f" : "#34d399";
    }
    const vu = document.getElementById("digLiveVu");
    if (vu) {
      const lvl = Number(recState.audioLevel) || 0;
      const bars = vu.querySelectorAll("i");
      bars.forEach((b, idx) => {
        const h = Math.max(3, Math.round(3 + lvl * (idx + 1) * 3.5));
        b.style.height = `${Math.min(14, h)}px`;
        b.classList.toggle("silent", recState.muted || lvl < 0.02);
      });
    }
    const mEl = document.getElementById("digLiveMarkBtn");
    if (mEl && recState.bookmarkCount > 0) {
      mEl.innerText = `Mark (${recState.bookmarkCount})`;
    }
  }
  function mountActiveRecBar(bar, liveRecorder, { enableSnap = true, onToast = null } = {}) {
    const recState = liveRecorder.getPublicState();
    const isPaused = recState.state === "PAUSED";
    bar.innerHTML = `
    <span class="dig-live-dot ${isPaused ? "paused" : ""}"></span>
    <span style="color:${isPaused ? "#e5a93b" : "#f38896"};font-size:11px;font-weight:700;">${isPaused ? "PAUSED" : "REC"}</span>
    <span class="dig-live-timer" id="digLiveTimer">${formatDuration(recState.elapsedSec)}</span>
    <span class="dig-live-size" id="digLiveSize">${formatBytes(recState.bytesRecorded)}</span>
    <span class="dig-live-vu" id="digLiveVu" title="Audio signal meter"><i></i><i></i><i></i><i></i></span>
    <span class="dig-live-audio" id="digLiveAudio">${recState.muted ? "Muted" : "Audio On"}</span>
  `;
    const bMark = document.createElement("button");
    bMark.type = "button";
    bMark.id = "digLiveMarkBtn";
    bMark.className = "dig-pill-btn";
    bMark.title = "Bookmark highlight timestamp for quick trimming";
    bMark.textContent = recState.bookmarkCount > 0 ? `Mark (${recState.bookmarkCount})` : "Mark";
    bMark.addEventListener("click", (e) => {
      e.stopPropagation();
      const bm = liveRecorder.markBookmark();
      if (bm && onToast) onToast(`Highlight marked at ${formatDuration(bm.sec)}`, "success");
    });
    bar.appendChild(bMark);
    if (enableSnap) {
      const bSnap = document.createElement("button");
      bSnap.type = "button";
      bSnap.className = "dig-pill-btn";
      bSnap.title = "Save HD PNG frame snapshot";
      bSnap.textContent = "Snap";
      bSnap.addEventListener("click", (e) => {
        e.stopPropagation();
        liveRecorder.snapActiveFrame();
      });
      bar.appendChild(bSnap);
    }
    const bP = document.createElement("button");
    bP.type = "button";
    bP.className = "dig-pill-btn";
    bP.textContent = isPaused ? "Resume" : "Pause";
    bP.addEventListener("click", (e) => {
      e.stopPropagation();
      liveRecorder.togglePause();
    });
    bar.appendChild(bP);
    const bS = document.createElement("button");
    bS.type = "button";
    bS.className = "dig-pill-btn dig-pill-carousel";
    bS.textContent = "Stop & Save";
    bS.addEventListener("click", (e) => {
      e.stopPropagation();
      liveRecorder.stop("");
    });
    bar.appendChild(bS);
    updateLiveVuMeter(recState);
  }
  function pickBestPiPVideo() {
    if (document.pictureInPictureElement && document.pictureInPictureElement.tagName === "VIDEO") {
      return document.pictureInPictureElement;
    }
    const vh = window.innerHeight || 800;
    const videos = Array.from(document.querySelectorAll("video")).filter((v) => v.readyState >= 1 || v.videoWidth > 0);
    if (!videos.length) return null;
    videos.sort((a, b) => {
      const aPlay = a.paused ? 0 : 1;
      const bPlay = b.paused ? 0 : 1;
      if (bPlay !== aPlay) return bPlay - aPlay;
      const ar = a.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      const aVis = Math.max(0, Math.min(ar.bottom, vh) - Math.max(ar.top, 0)) * Math.max(0, ar.width);
      const bVis = Math.max(0, Math.min(br.bottom, vh) - Math.max(br.top, 0)) * Math.max(0, br.width);
      if (bVis !== aVis) return bVis - aVis;
      return br.width * br.height - ar.width * ar.height;
    });
    return videos[0];
  }
  function attachPiPKeepPlayingGuard(video, onLeave) {
    const cleanup = () => {
      video.removeEventListener("leavepictureinpicture", cleanup);
      onLeave?.();
    };
    video.addEventListener("leavepictureinpicture", cleanup);
  }
  async function toggleVideoPiP(onToast = null, btnEl = null) {
    if (!document.pictureInPictureEnabled) {
      if (onToast) onToast("Picture-in-Picture is disabled in this browser.", "warn");
      return false;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        if (btnEl) btnEl.classList.remove("dig-pill-carousel");
        return false;
      }
      const video = pickBestPiPVideo();
      if (!video) {
        if (onToast) onToast("No playing video found on this page yet.", "warn");
        return false;
      }
      video.disablePictureInPicture = false;
      video.removeAttribute("disablepictureinpicture");
      video.muted = false;
      if (!(video.volume > 0)) video.volume = 1;
      if (video.paused) {
        await video.play().catch((err) => log4.debug("PiP pre-play skipped", err));
      }
      await video.requestPictureInPicture();
      if (btnEl) btnEl.classList.add("dig-pill-carousel");
      attachPiPKeepPlayingGuard(video, () => {
        if (btnEl && document.contains(btnEl)) btnEl.classList.remove("dig-pill-carousel");
      });
      if (onToast) onToast("Picture-in-Picture active — keeps playing across scroll & other tabs", "success");
      return true;
    } catch (err) {
      log4.warn("PiP toggle failed", err);
      if (onToast) onToast(`Could not open PiP: ${err?.message || "Play the video briefly first"}`, "warn");
      return false;
    }
  }
  function appendVideoUtilityButtons(bar, liveRecorder, { enableSnap = true, onToast = null } = {}) {
    if (document.querySelector("video") && document.pictureInPictureEnabled !== false) {
      const bPip = document.createElement("button");
      bPip.type = "button";
      bPip.className = `dig-pill-btn${document.pictureInPictureElement ? " dig-pill-carousel" : ""}`;
      bPip.title = "Picture-in-Picture: watch in a floating window while scrolling or switching tabs";
      bPip.textContent = "PiP";
      bPip.addEventListener("click", (e) => {
        e.stopPropagation();
        void toggleVideoPiP(onToast, bPip);
      });
      bar.appendChild(bPip);
    }
    if (!enableSnap) return;
    if (document.querySelector("video")) {
      const bSnap = document.createElement("button");
      bSnap.type = "button";
      bSnap.className = "dig-pill-btn";
      bSnap.title = "Save pure HD video frame without site overlay";
      bSnap.textContent = "Snap";
      bSnap.addEventListener("click", (e) => {
        e.stopPropagation();
        liveRecorder.snapActiveFrame();
      });
      bar.appendChild(bSnap);
    }
    const bClean = document.createElement("button");
    bClean.type = "button";
    bClean.className = "dig-pill-btn";
    bClean.title = "Copy clean URL without tracking parameters";
    bClean.textContent = "Clean URL";
    bClean.addEventListener("click", async (e) => {
      e.stopPropagation();
      const cleaned = stripTrackingParams(window.location.href);
      try {
        await navigator.clipboard.writeText(cleaned);
        if (onToast) onToast("Copied clean URL without tracking parameters", "success");
      } catch (err) {
        if (onToast) onToast(cleaned, "info");
      }
    });
    bar.appendChild(bClean);
  }
  function initCardHoverOverlay({
    selector,
    isEnabled = () => true,
    getCardMeta,
    onAction,
    downloadSvg = "",
    stackSvg = ""
  }) {
    if (typeof document === "undefined" || !selector || document.body?.dataset?.sspHoverOverlayBound) return;
    if (document.body) document.body.dataset.sspHoverOverlayBound = "1";
    let overlay = null;
    let activeCard = null;
    let activeMeta = null;
    let hideTimer = null;
    function ensureOverlay() {
      if (!overlay || !document.body.contains(overlay)) {
        overlay = document.createElement("div");
        overlay.id = "sspCardHoverBar";
        overlay.className = "dig-post-bar";
        overlay.addEventListener("pointerenter", () => clearTimeout(hideTimer));
        overlay.addEventListener("pointerleave", () => scheduleHide());
        document.body.appendChild(overlay);
      }
      return overlay;
    }
    function hideOverlay() {
      clearTimeout(hideTimer);
      activeCard = null;
      activeMeta = null;
      if (overlay) {
        overlay.classList.remove("visible");
      }
    }
    function scheduleHide() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (overlay && overlay.matches(":hover")) return;
        hideOverlay();
      }, 320);
    }
    function getMediaBounds(card) {
      const cr = card.getBoundingClientRect();
      const candidates = Array.from(card.querySelectorAll('video, img, [style*="background-image"]')).filter((el) => {
        const er = el.getBoundingClientRect();
        return er.width >= 120 && er.height >= 100;
      });
      if (candidates.length === 0) return cr;
      candidates.sort((a, b) => {
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        return br.width * br.height - ar.width * ar.height;
      });
      const mr = candidates[0].getBoundingClientRect();
      return {
        top: Math.max(cr.top, mr.top),
        left: Math.max(cr.left, mr.left),
        right: Math.min(cr.right, mr.right),
        bottom: Math.min(cr.bottom, mr.bottom),
        width: Math.min(cr.width, mr.width),
        height: Math.min(cr.height, mr.height)
      };
    }
    function positionOverlay() {
      if (!overlay || !activeCard || !document.contains(activeCard)) {
        hideOverlay();
        return;
      }
      const r = activeCard.getBoundingClientRect();
      if (r.width < 140 || r.height < 120 || r.bottom < 0 || r.top > (window.innerHeight || 800)) {
        hideOverlay();
        return;
      }
      const isMiddleLeft = activeMeta?.placement === "middle-left";
      const isBottomLeft = activeMeta?.placement === "bottom-left";
      const isBottomCenter = activeMeta?.placement === "bottom-center";
      const useMediaBox = isMiddleLeft || isBottomLeft || isBottomCenter;
      const box = useMediaBox ? getMediaBounds(activeCard) : r;
      if (isBottomCenter) {
        overlay.style.setProperty("max-width", `${Math.max(150, Math.round(box.width - 24))}px`, "important");
        overlay.style.setProperty("justify-content", "center", "important");
      } else if (useMediaBox) {
        overlay.style.setProperty("max-width", `${Math.max(150, Math.round(box.width - 54))}px`, "important");
        overlay.style.removeProperty("justify-content");
      } else {
        overlay.style.removeProperty("max-width");
        overlay.style.removeProperty("justify-content");
      }
      const barH = overlay.offsetHeight || 32;
      const barW = overlay.offsetWidth || 160;
      const vcBar = document.getElementById("sspVideoControlBar");
      const hasActiveScrubber = Boolean(vcBar && vcBar.classList.contains("visible") && activeCard?.querySelector?.("video"));
      const customBottom = Number.isFinite(activeMeta?.bottomOffset) ? activeMeta.bottomOffset : 14;
      const bottomOffset = hasActiveScrubber ? Math.max(customBottom, (vcBar.offsetHeight || 58) + 60) : customBottom;
      const rawTop = isMiddleLeft ? box.top + (box.height - barH) / 2 : isBottomLeft || isBottomCenter ? box.bottom - barH - bottomOffset : box.top + 10;
      const rawLeft = isBottomCenter ? box.left + (box.width - barW) / 2 : box.left + 10;
      const top = Math.max(8, Math.min((window.innerHeight || 800) - barH - 8, rawTop));
      const left = Math.max(8, Math.min((window.innerWidth || 1280) - barW - 8, rawLeft));
      overlay.style.setProperty("top", `${Math.round(top)}px`, "important");
      overlay.style.setProperty("left", `${Math.round(left)}px`, "important");
      overlay.style.setProperty("right", "auto", "important");
      overlay.style.setProperty("bottom", "auto", "important");
    }
    function showForCard(card, meta) {
      clearTimeout(hideTimer);
      const bar = ensureOverlay();
      const sameCard = activeCard === card && activeMeta?.itemId === meta.itemId && Boolean(activeMeta?.isMulti) === Boolean(meta.isMulti) && (activeMeta?.secondaryLabel || "") === (meta.secondaryLabel || "");
      activeCard = card;
      activeMeta = meta;
      if (!sameCard) {
        bar.innerHTML = "";
        const bSingle = document.createElement("button");
        bSingle.type = "button";
        bSingle.className = "dig-pill-btn";
        bSingle.innerHTML = `${downloadSvg}<span>${meta.singleLabel || "Save HD"}</span>`;
        if (meta.singleTitle) bSingle.title = meta.singleTitle;
        bSingle.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          onAction(card, meta.itemId, "single", bSingle);
        });
        if (typeof meta.onSingleHover === "function") {
          bSingle.addEventListener("mouseenter", () => {
            if (!bSingle.disabled) {
              void Promise.resolve(meta.onSingleHover(bSingle, card, meta.itemId)).finally(() => {
                requestAnimationFrame(positionOverlay);
              });
            }
          });
        } else if (!meta.skipHoverBadge) {
          attachResolutionHoverBadge(bSingle, card);
        }
        bar.appendChild(bSingle);
        if (meta.secondaryLabel) {
          const bSec = document.createElement("button");
          bSec.type = "button";
          bSec.className = "dig-pill-btn dig-pill-carousel";
          bSec.innerHTML = `${downloadSvg}<span>${meta.secondaryLabel}</span>`;
          if (meta.secondaryTitle) bSec.title = meta.secondaryTitle;
          bSec.addEventListener("click", (e) => {
            e.stopPropagation();
            e.preventDefault();
            onAction(card, meta.itemId, meta.secondaryMode || "thumb", bSec);
          });
          attachResolutionHoverBadge(bSec, card);
          bar.appendChild(bSec);
        }
        if (meta.isMulti) {
          const bAll = document.createElement("button");
          bAll.type = "button";
          bAll.className = "dig-pill-btn dig-pill-carousel";
          bAll.innerHTML = `${stackSvg}<span>${meta.multiLabel || "All Slides"}</span>`;
          bAll.addEventListener("click", (e) => {
            e.stopPropagation();
            e.preventDefault();
            onAction(card, meta.itemId, "picker", bAll);
          });
          bar.appendChild(bAll);
        }
      }
      bar.classList.add("visible");
      positionOverlay();
    }
    function isPointInsideRect(x, y, rect, pad = 2) {
      return x >= rect.left - pad && x <= rect.right + pad && y >= rect.top - pad && y <= rect.bottom + pad;
    }
    document.addEventListener("pointerover", (e) => {
      if (!isEnabled()) return;
      const t = e.target;
      if (!t || typeof t.closest !== "function") return;
      if (t.closest("#sspCardHoverBar") || t.closest("#desivdoIgPickerBackdrop") || t.closest("#desivdoIgFloatingBar")) return;
      const card = t.closest(selector);
      if (!card) return;
      const meta = getCardMeta(card);
      if (!meta) return;
      showForCard(card, meta);
    }, true);
    let lastMoveCheck = 0;
    document.addEventListener("pointermove", (e) => {
      if (!isEnabled()) return;
      const now = Date.now();
      if (now - lastMoveCheck < 90) return;
      lastMoveCheck = now;
      if (activeCard && document.contains(activeCard)) {
        const r = activeCard.getBoundingClientRect();
        if (isPointInsideRect(e.clientX, e.clientY, r)) {
          clearTimeout(hideTimer);
          if (overlay && !overlay.classList.contains("visible")) {
            overlay.classList.add("visible");
            positionOverlay();
          }
          return;
        }
        if (overlay && overlay.matches(":hover")) return;
      }
      const t = e.target;
      if (!t || typeof t.closest !== "function") return;
      if (t.closest("#sspCardHoverBar") || t.closest("#desivdoIgPickerBackdrop") || t.closest("#desivdoIgFloatingBar")) return;
      const card = t.closest(selector);
      if (!card) return;
      const meta = getCardMeta(card);
      if (meta) showForCard(card, meta);
    }, true);
    document.addEventListener("pointerout", (e) => {
      if (!activeCard) return;
      const rel = e.relatedTarget;
      if (rel && (rel.closest?.("#sspCardHoverBar") || activeCard.contains(rel))) return;
      if (typeof e.clientX === "number" && typeof e.clientY === "number" && document.contains(activeCard)) {
        const r = activeCard.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && isPointInsideRect(e.clientX, e.clientY, r, -2)) {
          return;
        }
      }
      if (e.target === activeCard || activeCard.contains(e.target)) {
        scheduleHide();
      }
    }, true);
    window.addEventListener("scroll", () => {
      if (activeCard) positionOverlay();
    }, { passive: true, capture: true });
    return {
      refreshActiveCard() {
        if (!activeCard || !document.contains(activeCard)) return;
        const meta = getCardMeta(activeCard);
        if (meta) showForCard(activeCard, meta);
      }
    };
  }

  // src/shared/toast_ui.js
  var toastTimer = null;
  function showRichToast(message, levelOrOpts = "info", actionText = "", actionCb = null) {
    if (typeof document === "undefined") return;
    let t = document.getElementById("desivdoIgToast");
    if (!t) {
      t = document.createElement("div");
      t.id = "desivdoIgToast";
      document.body.appendChild(t);
    }
    const opts = levelOrOpts && typeof levelOrOpts === "object" ? levelOrOpts : { level: levelOrOpts || "info", actions: actionText && typeof actionCb === "function" ? [{ label: actionText, onClick: actionCb }] : [] };
    const level = opts.level || "info";
    t.className = level === "success" ? "success" : "";
    t.innerHTML = "";
    if (opts.thumbUrl) {
      const img = document.createElement("img");
      img.className = "dig-toast-thumb";
      img.src = opts.thumbUrl;
      img.alt = "";
      t.appendChild(img);
    }
    const body = document.createElement("div");
    body.className = "dig-toast-body";
    body.innerHTML = `<span class="dig-toast-msg">${escapeHtml(message)}</span>${opts.metaText ? `<span class="dig-toast-meta">${escapeHtml(opts.metaText)}</span>` : ""}`;
    t.appendChild(body);
    const actions = Array.isArray(opts.actions) ? opts.actions : [];
    for (const act of actions) {
      if (!act?.label || typeof act.onClick !== "function") continue;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "dig-toast-btn";
      b.innerText = act.label;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        act.onClick();
      });
      t.appendChild(b);
    }
    t.style.display = "flex";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (t) t.style.display = "none";
    }, actions.length > 0 ? 7e3 : 4200);
  }

  // src/shared/command_palette.js
  var PALETTE_CSS = `
#sspCmdPaletteBackdrop {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  background: rgba(0, 0, 0, 0.72);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 72px;
  font-family: "Inter", system-ui, -apple-system, sans-serif;
  direction: ltr;
}
#sspCmdPalette {
  width: min(480px, calc(100vw - 28px));
  background: #111111;
  border: 1px solid #2c2c2c;
  border-radius: 16px;
  overflow: hidden;
  color: #ffffff;
}
#sspCmdInput {
  width: 100%;
  padding: 14px 16px;
  background: #0a0a0a;
  border: none;
  border-bottom: 1px solid #222222;
  color: #ffffff;
  font-family: inherit;
  font-size: 14px;
  outline: none;
}
#sspCmdList {
  max-height: 310px;
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.ssp-cmd-item {
  width: 100%;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 10px;
  padding: 9px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: #ffffff;
  font-family: inherit;
  cursor: pointer;
}
.ssp-cmd-item:hover, .ssp-cmd-item.active {
  background: #222222;
}
.ssp-cmd-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.ssp-cmd-main strong {
  font-size: 13px;
  font-weight: 600;
}
.ssp-cmd-main span {
  font-size: 11px;
  color: #949494;
}
.ssp-cmd-kbd {
  font-size: 10.5px;
  color: var(--accent, #34d399);
  background: #1a1a1a;
  padding: 2px 7px;
  border-radius: 6px;
  flex-shrink: 0;
}
`;
  function openCommandPalette(getCommands) {
    const existing = document.getElementById("sspCmdPaletteBackdrop");
    if (existing) {
      existing.remove();
      return;
    }
    if (!document.getElementById("sspCmdPaletteStyle")) {
      const st = document.createElement("style");
      st.id = "sspCmdPaletteStyle";
      st.textContent = PALETTE_CSS;
      document.head.appendChild(st);
    }
    const backdrop = document.createElement("div");
    backdrop.id = "sspCmdPaletteBackdrop";
    backdrop.innerHTML = `
    <div id="sspCmdPalette" role="dialog" aria-label="Command palette">
      <input type="text" id="sspCmdInput" placeholder="Type a command or platform (Ctrl+K)..." autocomplete="off" />
      <div id="sspCmdList"></div>
    </div>
  `;
    document.body.appendChild(backdrop);
    const input = backdrop.querySelector("#sspCmdInput");
    const listEl = backdrop.querySelector("#sspCmdList");
    const allCommands = typeof getCommands === "function" ? getCommands() || [] : [];
    let filtered = allCommands.slice();
    let selectedIdx = 0;
    const close = () => {
      window.removeEventListener("keydown", onKeyDown, true);
      backdrop.remove();
    };
    function runSelected(cmd) {
      if (!cmd) return;
      close();
      if (typeof cmd.run === "function") cmd.run();
    }
    function render() {
      const q = String(input.value || "").trim().toLowerCase();
      filtered = allCommands.filter((c) => !q || `${c.title} ${c.subtitle || ""}`.toLowerCase().includes(q));
      if (selectedIdx >= filtered.length) selectedIdx = Math.max(0, filtered.length - 1);
      listEl.innerHTML = "";
      if (!filtered.length) {
        listEl.innerHTML = '<div style="padding:14px;text-align:center;color:#949494;font-size:12px;">No matching commands</div>';
        return;
      }
      filtered.forEach((cmd, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `ssp-cmd-item ${idx === selectedIdx ? "active" : ""}`;
        btn.innerHTML = `
        <span class="ssp-cmd-main">
          <strong>${escapeHtml(cmd.title)}</strong>
          ${cmd.subtitle ? `<span>${escapeHtml(cmd.subtitle)}</span>` : ""}
        </span>
        ${cmd.shortcut ? `<span class="ssp-cmd-kbd">${escapeHtml(cmd.shortcut)}</span>` : ""}
      `;
        btn.addEventListener("click", () => runSelected(cmd));
        listEl.appendChild(btn);
      });
    }
    function onKeyDown(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        selectedIdx = Math.min(filtered.length - 1, selectedIdx + 1);
        render();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        selectedIdx = Math.max(0, selectedIdx - 1);
        render();
      } else if (e.key === "Enter" && filtered[selectedIdx]) {
        e.preventDefault();
        runSelected(filtered[selectedIdx]);
      }
    }
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });
    input.addEventListener("input", () => {
      selectedIdx = 0;
      render();
    });
    window.addEventListener("keydown", onKeyDown, true);
    render();
    input.focus();
  }
  function bindCommandPaletteShortcut(getCommands) {
    if (typeof window === "undefined" || window.__sspCmdShortcutBound) return;
    window.__sspCmdShortcutBound = true;
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey || e.altKey) && e.key.toLowerCase() === "k") {
        const tag = String(e.target?.tagName || "").toLowerCase();
        if ((tag === "input" || tag === "textarea" || e.target?.isContentEditable) && !e.shiftKey && !e.altKey) {
          return;
        }
        e.preventDefault();
        openCommandPalette(getCommands);
      }
    });
  }

  // src/shared/zip_builder.js
  var CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
      }
      table[i] = c >>> 0;
    }
    return table;
  })();
  function crc32(bytes) {
    let c = 4294967295;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ c >>> 8;
    }
    return (c ^ 4294967295) >>> 0;
  }
  function utf8Bytes(str) {
    return new TextEncoder().encode(String(str || ""));
  }
  function buildZipUint8Array(entries = []) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    const now = /* @__PURE__ */ new Date();
    const dosTime = (now.getHours() & 31) << 11 | (now.getMinutes() & 63) << 5 | now.getSeconds() >> 1 & 31;
    const dosDate = (Math.max(1980, now.getFullYear()) - 1980 & 127) << 9 | (now.getMonth() + 1 & 15) << 5 | now.getDate() & 31;
    const usedNames = /* @__PURE__ */ new Set();
    let fileCount = 0;
    for (const entry of entries) {
      if (!entry || !entry.name || !(entry.data instanceof Uint8Array)) continue;
      let safeName = String(entry.name).replace(/^\/+/, "").replace(/\.\./g, "_");
      if (usedNames.has(safeName)) {
        const dot = safeName.lastIndexOf(".");
        const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
        const ext = dot > 0 ? safeName.slice(dot) : "";
        safeName = `${stem}_${fileCount + 1}${ext}`;
      }
      usedNames.add(safeName);
      const nameBytes = utf8Bytes(safeName);
      const data = entry.data;
      const sum = crc32(data);
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 67324752, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 2048, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, sum, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);
      localParts.push(localHeader, data);
      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 33639248, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 2048, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, sum, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);
      centralParts.push(centralHeader);
      offset += localHeader.length + data.length;
      fileCount++;
    }
    let centralSize = 0;
    for (const part of centralParts) centralSize += part.length;
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 101010256, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, fileCount, true);
    ev.setUint16(10, fileCount, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);
    const totalLen = offset + centralSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let cursor = 0;
    for (const p of localParts) {
      out.set(p, cursor);
      cursor += p.length;
    }
    for (const p of centralParts) {
      out.set(p, cursor);
      cursor += p.length;
    }
    out.set(eocd, cursor);
    return out;
  }
  function buildZipBlob(entries = []) {
    return new Blob([buildZipUint8Array(entries)], { type: "application/zip" });
  }

  // src/social/picker_modal.js
  var DOWNLOAD_SVG = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>';
  var CLOSE_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  var CHECK_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  function openPickerModal({
    title,
    subtitle,
    username,
    typeTag,
    code,
    postedAt = 0,
    items: initialItems = [],
    folderPreview,
    onDownloadItem,
    onToast,
    onShowFile,
    isLoading: initialLoading = false,
    loadingText: initialLoadingText = "Searching all available qualities...",
    defaultSelectRecommended = false
  }) {
    document.getElementById("desivdoIgPickerBackdrop")?.remove();
    let items = Array.isArray(initialItems) ? initialItems.slice() : [];
    let isLoading = Boolean(initialLoading);
    let loadingText = initialLoadingText;
    let emptyText = 'No downloadable qualities found for this video. Try "Record Stream" to capture it cleanly.';
    const computeInitialSelection = () => {
      if (!items.length) return /* @__PURE__ */ new Set();
      if (defaultSelectRecommended) {
        const recIdx = items.findIndex((it) => it?.recommended);
        return /* @__PURE__ */ new Set([recIdx >= 0 ? recIdx : 0]);
      }
      return new Set(items.map((_, i) => i));
    };
    let selectedSet = computeInitialSelection();
    const backdrop = document.createElement("div");
    backdrop.id = "desivdoIgPickerBackdrop";
    backdrop.innerHTML = `
    <div class="dig-modal">
      <div class="dig-modal-header">
        <div class="dig-modal-title-wrap">
          <div class="dig-float-brand">${DOWNLOAD_SVG}</div>
          <div>
            <h3 class="dig-modal-title">${escapeHtml(title)}</h3>
            <div class="dig-modal-sub" id="digModalSub">${escapeHtml(subtitle)}</div>
          </div>
        </div>
        <button type="button" class="dig-modal-close" id="digPickerCloseBtn" title="Close">${CLOSE_SVG}</button>
      </div>
      <div class="dig-modal-toolbar">
        <div class="dig-toolbar-group">
          <button type="button" class="dig-tool-btn" id="digSelectAllBtn">Select All</button>
          <button type="button" class="dig-tool-btn" id="digSelectNoneBtn">Clear</button>
          <button type="button" class="dig-tool-btn" id="digSelectPhotosBtn">Photos Only</button>
          <button type="button" class="dig-tool-btn" id="digSelectVideosBtn">Videos Only</button>
        </div>
        <span class="dig-folder-tag">Downloads/${escapeHtml(folderPreview)}</span>
      </div>
      <div class="dig-modal-grid" id="digPickerGrid"></div>
      <div class="dig-modal-footer">
        <span class="dig-footer-status" id="digFooterStatus">${selectedSet.size} of ${items.length} selected</span>
        <div class="dig-toolbar-group">
          <button type="button" class="dig-tool-btn" id="digBatchZipBtn">Save ZIP (${selectedSet.size})</button>
          <button type="button" class="dig-btn-download-batch" id="digBatchDlBtn">Save Selected (${selectedSet.size})</button>
        </div>
      </div>
    </div>
  `;
    document.body.appendChild(backdrop);
    const grid = backdrop.querySelector("#digPickerGrid");
    const subEl = backdrop.querySelector("#digModalSub");
    const statusEl = backdrop.querySelector("#digFooterStatus");
    const batchBtn = backdrop.querySelector("#digBatchDlBtn");
    const zipBtn = backdrop.querySelector("#digBatchZipBtn");
    function updateFooter() {
      const c = selectedSet.size;
      if (statusEl) statusEl.innerText = isLoading && items.length === 0 ? "Scanning qualities..." : `${c} of ${items.length} selected`;
      if (batchBtn) {
        batchBtn.disabled = c === 0;
        batchBtn.innerText = `Save Selected (${c})`;
      }
      if (zipBtn) {
        zipBtn.disabled = c === 0;
        zipBtn.innerText = `Save ZIP (${c})`;
      }
    }
    function renderGrid() {
      grid.innerHTML = "";
      if (isLoading) {
        const loader = document.createElement("div");
        loader.className = "dig-modal-loading";
        loader.innerHTML = `<span class="dig-spinner" aria-hidden="true"></span><span>${escapeHtml(loadingText)}</span>`;
        grid.appendChild(loader);
      }
      if (!isLoading && items.length === 0) {
        const empty = document.createElement("div");
        empty.className = "dig-modal-empty";
        empty.innerText = emptyText;
        grid.appendChild(empty);
        updateFooter();
        return;
      }
      items.forEach((item, idx) => {
        const isSel = selectedSet.has(idx);
        const card = document.createElement("div");
        card.className = `dig-slide-card ${isSel ? "selected" : ""}`;
        card.innerHTML = `
        <img class="dig-slide-thumb" src="${escapeHtml(item.thumb || item.url)}" alt="Slide ${idx + 1}" loading="lazy" />
        <div class="dig-slide-top">
          <span class="dig-slide-check">${isSel ? CHECK_SVG : ""}</span>
          <div class="dig-slide-badges">
            ${item.recommended ? '<span class="dig-slide-rec">Best</span>' : ""}
            <span class="dig-slide-type ${escapeHtml(item.kind)}">${item.kind === "audio" || item.ext === "m4a" || item.ext === "mp3" || item.ext === "wav" ? "AUDIO" : item.kind === "video" ? "VIDEO" : "PHOTO"}</span>
          </div>
        </div>
        <div class="dig-slide-bottom">
          <span class="dig-slide-num">${item.label ? escapeHtml(item.label) : `Slide #${idx + 1}`}</span>
          <button type="button" class="dig-slide-single-dl" title="Save this item">${DOWNLOAD_SVG}</button>
        </div>
      `;
        card.addEventListener("click", (e) => {
          if (e.target.closest(".dig-slide-single-dl")) return;
          if (selectedSet.has(idx)) selectedSet.delete(idx);
          else selectedSet.add(idx);
          card.classList.toggle("selected", selectedSet.has(idx));
          const chk = card.querySelector(".dig-slide-check");
          if (chk) chk.innerHTML = selectedSet.has(idx) ? CHECK_SVG : "";
          updateFooter();
        });
        card.querySelector(".dig-slide-single-dl")?.addEventListener("click", async (e) => {
          e.stopPropagation();
          const b = e.currentTarget;
          b.innerText = "...";
          const dl = await onDownloadItem(item, { username, typeTag, code, postedAt: item.takenAt || postedAt, totalCount: items.length });
          b.innerHTML = dl.ok ? CHECK_SVG : "!";
          if (dl.ok) onToast(`Slide #${idx + 1} saved to ${dl.folder}`, "success");
        });
        grid.appendChild(card);
      });
      updateFooter();
    }
    renderGrid();
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.remove();
    });
    backdrop.querySelector("#digPickerCloseBtn")?.addEventListener("click", () => backdrop.remove());
    backdrop.querySelector("#digSelectAllBtn")?.addEventListener("click", () => {
      items.forEach((_, i) => selectedSet.add(i));
      renderGrid();
    });
    backdrop.querySelector("#digSelectNoneBtn")?.addEventListener("click", () => {
      selectedSet.clear();
      renderGrid();
    });
    backdrop.querySelector("#digSelectPhotosBtn")?.addEventListener("click", () => {
      selectedSet.clear();
      items.forEach((it, i) => {
        if (it.kind === "image") selectedSet.add(i);
      });
      renderGrid();
    });
    backdrop.querySelector("#digSelectVideosBtn")?.addEventListener("click", () => {
      selectedSet.clear();
      items.forEach((it, i) => {
        if (it.kind === "video") selectedSet.add(i);
      });
      renderGrid();
    });
    batchBtn?.addEventListener("click", async () => {
      const chosen = Array.from(selectedSet).sort((a, b) => a - b);
      if (!chosen.length) return;
      batchBtn.disabled = true;
      let done = 0;
      let lastFile = "";
      for (const idx of chosen) {
        done += 1;
        batchBtn.innerText = `Saving ${done} of ${chosen.length}...`;
        if (statusEl) statusEl.innerText = `Saving slide #${idx + 1} (${done}/${chosen.length})...`;
        const dl = await onDownloadItem(items[idx], { username, typeTag, code, postedAt: items[idx].takenAt || postedAt, totalCount: items.length });
        if (dl.ok) lastFile = dl.filename;
        await new Promise((r) => setTimeout(r, 260));
      }
      backdrop.remove();
      onToast(`Saved ${done} files to Downloads/${folderPreview}`, "success", "Show Folder", () => onShowFile(lastFile));
    });
    zipBtn?.addEventListener("click", async () => {
      const chosen = Array.from(selectedSet).sort((a2, b) => a2 - b);
      if (!chosen.length) return;
      zipBtn.disabled = true;
      if (batchBtn) batchBtn.disabled = true;
      const entries = [];
      let fetchedCount = 0;
      for (const idx of chosen) {
        fetchedCount += 1;
        zipBtn.innerText = `Packing ${fetchedCount}/${chosen.length}...`;
        const item = items[idx];
        const extMatch = String(item.url || "").match(/\.(mp4|webm|m4a|png|webp|gif|jpeg|jpg)(?:[?#]|$)/i);
        const ext = item.ext || (extMatch ? extMatch[1].toLowerCase().replace("jpeg", "jpg") : item.kind === "video" ? "mp4" : "jpg");
        const entryName = `${sanitizeFilename(username || "media", "media", 24)}_${String(idx + 1).padStart(2, "0")}.${ext}`;
        let added = false;
        try {
          const resp = await fetch(item.url, { credentials: "omit" });
          if (resp.ok) {
            const ct = (resp.headers.get("content-type") || "").toLowerCase();
            if (!ct.includes("xml") && !ct.includes("html")) {
              const buf = await resp.arrayBuffer();
              if (buf.byteLength >= 64) {
                entries.push({ name: entryName, data: new Uint8Array(buf) });
                added = true;
              }
            }
          }
        } catch (_) {
        }
        if (!added && typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
          try {
            const bgRes = await new Promise((resolve) => {
              chrome.runtime.sendMessage({ type: "FETCH_MEDIA_BYTES_FOR_ZIP", url: item.url }, (r) => {
                if (chrome.runtime.lastError) {
                  resolve(null);
                  return;
                }
                resolve(r);
              });
            });
            if (bgRes?.success && bgRes.base64) {
              const bin = atob(bgRes.base64);
              const bytes = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
              entries.push({ name: entryName, data: bytes });
              added = true;
            }
          } catch (_) {
          }
        }
        if (!added && statusEl) {
          statusEl.innerText = `Skipped inaccessible slide #${idx + 1}`;
        }
      }
      if (!entries.length) {
        zipBtn.disabled = false;
        updateFooter();
        onToast("Could not pack selected slides into ZIP; try Save Selected instead.", "info");
        return;
      }
      const zipName = `${sanitizeFilename(username || "media", "media", 24)}_${entries.length}items_${Date.now()}.zip`;
      const zipBlob = buildZipBlob(entries);
      const zipUrl = URL.createObjectURL(zipBlob);
      if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ type: "REGISTER_PENDING_DOWNLOAD_FOLDER", fileName: zipName, folder: folderPreview });
      }
      const a = document.createElement("a");
      a.href = zipUrl;
      a.download = zipName;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(zipUrl), 3e4);
      backdrop.remove();
      onToast(`Packed ${entries.length} files into ${zipName}`, "success", "Show Folder", () => onShowFile(zipName));
    });
    return {
      updateItems(nextItems, opts = {}) {
        if (!document.contains(backdrop)) return;
        items = Array.isArray(nextItems) ? nextItems.slice() : [];
        if (typeof opts.isLoading === "boolean") isLoading = opts.isLoading;
        if (typeof opts.loadingText === "string") loadingText = opts.loadingText;
        if (typeof opts.emptyText === "string") emptyText = opts.emptyText;
        if (opts.subtitle && subEl) subEl.innerText = opts.subtitle;
        if (opts.username) username = opts.username;
        if (opts.code) code = opts.code;
        if (opts.typeTag) typeTag = opts.typeTag;
        selectedSet = computeInitialSelection();
        renderGrid();
      },
      setLoading(loading, text) {
        if (!document.contains(backdrop)) return;
        isLoading = Boolean(loading);
        if (typeof text === "string") loadingText = text;
        renderGrid();
      },
      close() {
        backdrop.remove();
      }
    };
  }

  // src/platforms/adapters/x.js
  function parseTwitterDate(createdAt) {
    if (!createdAt) return 0;
    const ms = Date.parse(createdAt);
    return Number.isFinite(ms) ? Math.floor(ms / 1e3) : 0;
  }
  function upgradeTwitterImageUrl(rawUrl) {
    if (!rawUrl || !rawUrl.startsWith("http")) return "";
    try {
      const u = new URL(rawUrl);
      if (u.hostname.includes("twimg.com") && u.pathname.includes("/media/")) {
        u.searchParams.set("name", "orig");
        return u.toString();
      }
    } catch (err) {
      return rawUrl;
    }
    return rawUrl;
  }
  function pickBestTwitterMp4(variants) {
    if (!Array.isArray(variants)) return "";
    const mp4s = variants.filter((v) => v && (v.content_type === "video/mp4" || String(v.url || "").includes(".mp4")) && typeof v.url === "string").sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
    return mp4s[0]?.url || "";
  }
  function extractXRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 22 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractXRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const legacy = obj.legacy && typeof obj.legacy === "object" ? obj.legacy : obj;
    if (obj.legacy && typeof obj.legacy === "object") seen.add(obj.legacy);
    const mediaList = legacy?.extended_entities?.media || legacy?.entities?.media;
    const tweetId = String(legacy?.id_str || obj.rest_id || "").trim();
    if (tweetId && /^\d{8,}$/.test(tweetId) && Array.isArray(mediaList) && mediaList.length > 0) {
      const userLegacy = obj.core?.user_results?.result?.legacy || obj.core?.user_results?.result?.core || {};
      const username = String(userLegacy.screen_name || obj.screen_name || "x_user").trim();
      const takenAt = parseTwitterDate(legacy.created_at);
      const items = mediaList.map((m, idx) => {
        if (m.type === "video" || m.type === "animated_gif") {
          const url = pickBestTwitterMp4(m.video_info?.variants);
          if (!url) return null;
          return {
            index: idx,
            pk: String(m.id_str || `${tweetId}_${idx + 1}`),
            kind: "video",
            url,
            thumb: m.media_url_https || "",
            takenAt
          };
        }
        const imgUrl = upgradeTwitterImageUrl(m.media_url_https || m.media_url || "");
        if (!imgUrl) return null;
        return {
          index: idx,
          pk: String(m.id_str || `${tweetId}_${idx + 1}`),
          kind: "image",
          url: imgUrl,
          thumb: m.media_url_https || imgUrl,
          takenAt
        };
      }).filter(Boolean);
      if (items.length > 0) {
        out.push({
          id: tweetId,
          username,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractXRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var xAdapter = {
    id: "x",
    code: "X",
    name: "X (Twitter)",
    folderName: "X_Twitter",
    hosts: ["x.com", "twitter.com"],
    apiPatterns: ["/graphql/", "/i/api/", "TweetDetail", "HomeTimeline", "UserTweets", "SearchTimeline"],
    keywords: ["extended_entities", "video_info", "media_url_https"],
    cardSelector: 'article[data-testid="tweet"]',
    extractRecordsFromJson: extractXRecordsFromJson,
    parseRoute(pathname) {
      const live = pathname.match(/^\/i\/broadcasts\/([A-Za-z0-9_-]+)/);
      if (live) return { kind: "live", username: "x_broadcast", itemId: live[1] };
      const status = pathname.match(/^\/([^/]+)\/status\/(\d+)/);
      if (status) return { kind: "post", username: status[1], itemId: status[2] };
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard(card) {
      for (const a of card.querySelectorAll('a[href*="/status/"]')) {
        const m = (a.getAttribute("href") || "").match(/\/status\/(\d+)/);
        if (m?.[1]) return m[1];
      }
      return "";
    },
    extractUserFromCard(card) {
      for (const a of card.querySelectorAll('a[href*="/status/"]')) {
        const m = (a.getAttribute("href") || "").match(/^\/([^/]+)\/status\//);
        if (m?.[1]) return m[1];
      }
      return "x_user";
    },
    extractDomFallback(card, itemId, username) {
      const items = [];
      const imgs = Array.from(card.querySelectorAll('img[src*="pbs.twimg.com/media/"]'));
      imgs.forEach((img, idx) => {
        items.push({ index: idx, pk: `${itemId || Date.now()}_${idx + 1}`, kind: "image", url: upgradeTwitterImageUrl(img.src), thumb: img.src, takenAt: 0 });
      });
      if (items.length > 0) {
        return { id: itemId || String(Date.now()), username, postType: items.length > 1 ? "carousel" : "post", takenAt: 0, items };
      }
      return null;
    }
  };

  // src/social/media_extractor.js
  function pickBestVideoUrl(node) {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node.video_versions) && node.video_versions.length > 0) {
      const sorted = node.video_versions.filter((v) => v && typeof v.url === "string" && v.url.startsWith("http")).sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));
      if (sorted[0]) {
        return { url: sorted[0].url, width: sorted[0].width || 0, height: sorted[0].height || 0 };
      }
    }
    if (typeof node.video_url === "string" && node.video_url.startsWith("http")) {
      return {
        url: node.video_url,
        width: node.dimensions?.width || node.original_width || 0,
        height: node.dimensions?.height || node.original_height || 0
      };
    }
    return null;
  }
  function pickBestImageUrl(node) {
    if (!node || typeof node !== "object") return null;
    const candidates = node.image_versions2?.candidates;
    if (Array.isArray(candidates) && candidates.length > 0) {
      const valid = candidates.filter((c) => c && typeof c.url === "string" && c.url.startsWith("http"));
      if (valid.length > 0) {
        const sorted = valid.slice().sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));
        return {
          url: sorted[0].url,
          thumb: sorted[sorted.length - 1]?.url || sorted[0].url,
          width: sorted[0].width || 0,
          height: sorted[0].height || 0
        };
      }
    }
    if (Array.isArray(node.display_resources) && node.display_resources.length > 0) {
      const valid = node.display_resources.filter((r) => r && typeof r.src === "string" && r.src.startsWith("http"));
      if (valid.length > 0) {
        const sorted = valid.slice().sort((a, b) => (b.config_width || 0) - (a.config_width || 0));
        return {
          url: sorted[0].src,
          thumb: sorted[sorted.length - 1]?.src || sorted[0].src,
          width: sorted[0].config_width || 0,
          height: sorted[0].config_height || 0
        };
      }
    }
    if (typeof node.display_url === "string" && node.display_url.startsWith("http")) {
      return {
        url: node.display_url,
        thumb: node.thumbnail_src || node.display_url,
        width: node.dimensions?.width || node.original_width || 0,
        height: node.dimensions?.height || node.original_height || 0
      };
    }
    return null;
  }
  function extractSingleItem(node, idx = 0) {
    if (!node || typeof node !== "object") return null;
    const vid = pickBestVideoUrl(node);
    const img = pickBestImageUrl(node);
    const isVideo = Boolean(vid) || node.media_type === 2 || node.is_video === true;
    if (isVideo && vid) {
      return {
        index: idx,
        pk: String(node.pk || node.id || idx).split("_")[0],
        kind: "video",
        url: vid.url,
        thumb: img?.thumb || img?.url || "",
        width: vid.width || img?.width || 0,
        height: vid.height || img?.height || 0,
        takenAt: node.taken_at || node.taken_at_timestamp || 0
      };
    }
    if (img) {
      return {
        index: idx,
        pk: String(node.pk || node.id || idx).split("_")[0],
        kind: "image",
        url: img.url,
        thumb: img.thumb || img.url,
        width: img.width || 0,
        height: img.height || 0,
        takenAt: node.taken_at || node.taken_at_timestamp || 0
      };
    }
    return null;
  }
  function normalizePostNode(node) {
    if (!node || typeof node !== "object") return null;
    const shortcode = typeof node.code === "string" && node.code.length >= 5 ? node.code : typeof node.shortcode === "string" && node.shortcode.length >= 5 ? node.shortcode : "";
    const rawPk = node.pk || node.id || "";
    const pk = rawPk ? String(rawPk).split("_")[0] : "";
    if (!shortcode && !pk) return null;
    const username = (node.user?.username || node.owner?.username || "").trim();
    const userId = String(node.user?.pk || node.user?.id || node.owner?.id || "").split("_")[0];
    let items = [];
    if (Array.isArray(node.carousel_media) && node.carousel_media.length > 0) {
      items = node.carousel_media.map((s, idx) => extractSingleItem(s, idx)).filter(Boolean);
    } else if (Array.isArray(node.edge_sidecar_to_children?.edges) && node.edge_sidecar_to_children.edges.length > 0) {
      items = node.edge_sidecar_to_children.edges.map((e, idx) => extractSingleItem(e?.node, idx)).filter(Boolean);
    } else {
      const single = extractSingleItem(node, 0);
      if (single) items = [single];
    }
    if (items.length === 0) return null;
    let postType = "photo";
    if (items.length > 1 || node.media_type === 8) postType = "carousel";
    else if (node.product_type === "clips" || node.clips_metadata || items[0].kind === "video") {
      postType = node.product_type === "clips" ? "reel" : "video";
    }
    const isIncompleteVideo = (postType === "reel" || postType === "video" || node.media_type === 2 || node.is_video === true) && items[0]?.kind !== "video";
    const isIncompleteCarousel = (postType === "carousel" || node.media_type === 8 || Number(node.carousel_media_count) > 1) && items.length <= 1;
    const needsFullFetch = isIncompleteVideo || isIncompleteCarousel;
    const caption = (node.caption?.text || node.edge_media_to_caption?.edges?.[0]?.node?.text || "").slice(0, 140);
    return {
      shortcode,
      pk,
      username: username || "creator",
      userId,
      postType,
      needsFullFetch,
      caption,
      takenAt: node.taken_at || node.taken_at_timestamp || Date.now() / 1e3,
      items
    };
  }

  // src/platforms/adapters/threads.js
  function extractThreadsRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 22 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractThreadsRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const hasMedia = Array.isArray(obj.carousel_media) || Array.isArray(obj.video_versions) || Array.isArray(obj.image_versions2?.candidates);
    if (hasMedia && typeof obj.code === "string" && obj.code.length >= 4) {
      const rec = normalizePostNode(obj);
      if (rec) {
        out.push({
          id: rec.shortcode || rec.pk,
          username: rec.username,
          postType: rec.items.length > 1 ? "carousel" : rec.items[0].kind === "video" ? "video" : "post",
          takenAt: rec.takenAt || 0,
          items: rec.items
        });
        return out;
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractThreadsRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var threadsAdapter = {
    id: "threads",
    code: "TH",
    name: "Threads",
    folderName: "Threads",
    hosts: ["threads.net", "threads.com"],
    apiPatterns: ["/api/graphql", "/graphql", "/ajax/"],
    keywords: ["image_versions2", "video_versions", "carousel_media"],
    cardSelector: 'div[data-pressable-container="true"], article',
    extractRecordsFromJson: extractThreadsRecordsFromJson,
    parseRoute(pathname) {
      const post = pathname.match(/^\/@([^/]+)\/post\/([A-Za-z0-9_-]+)/);
      if (post) return { kind: "post", username: post[1], itemId: post[2] };
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard(card) {
      for (const a of card.querySelectorAll('a[href*="/post/"]')) {
        const m = (a.getAttribute("href") || "").match(/\/post\/([A-Za-z0-9_-]+)/);
        if (m?.[1]) return m[1];
      }
      return "";
    },
    extractUserFromCard(card) {
      for (const a of card.querySelectorAll('a[href^="/@"]')) {
        const m = (a.getAttribute("href") || "").match(/^\/@([^/?#]+)/);
        if (m?.[1]) return m[1];
      }
      return "threads_user";
    },
    extractDomFallback(card, itemId, username) {
      const items = [];
      const videos = Array.from(card.querySelectorAll("video")).filter((v) => v.currentSrc || v.src);
      videos.forEach((v) => {
        const src = v.currentSrc || v.src;
        if (src.startsWith("http")) items.push({ index: items.length, pk: `${itemId}_v${items.length}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
      });
      const imgs = Array.from(card.querySelectorAll("img")).filter((img) => {
        const r = img.getBoundingClientRect();
        return r.width >= 180 && r.height >= 150 && (img.currentSrc || img.src || "").startsWith("http");
      });
      imgs.forEach((img) => {
        items.push({ index: items.length, pk: `${itemId}_i${items.length}`, kind: "image", url: img.currentSrc || img.src, thumb: img.src, takenAt: 0 });
      });
      return items.length ? { id: itemId || String(Date.now()), username, postType: items.length > 1 ? "carousel" : items[0].kind, takenAt: 0, items } : null;
    }
  };

  // src/platforms/adapters/reddit.js
  function unescapeRedditUrl(u) {
    return String(u || "").replace(/&amp;/g, "&");
  }
  function extractRedgifsSlug(rawUrl) {
    const s = unescapeRedditUrl(rawUrl);
    const m = s.match(/redgifs\.com\/(?:watch|ifr|i)\/([A-Za-z0-9_-]+)/i);
    return m?.[1] ? m[1].toLowerCase() : "";
  }
  function querySelectorAllDeep(root, selector) {
    const results = [];
    if (!root) return results;
    const walk = (node) => {
      if (!node || typeof node.querySelectorAll !== "function") return;
      results.push(...Array.from(node.querySelectorAll(selector)));
      for (const el of node.querySelectorAll("*")) {
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(root);
    return results;
  }
  function extractPackagedMediaMp4(packagedJsonStr) {
    if (!packagedJsonStr || typeof packagedJsonStr !== "string") return "";
    try {
      const data = JSON.parse(packagedJsonStr);
      const perms = data?.playbackMp4s?.permutations;
      if (Array.isArray(perms) && perms.length > 0) {
        const ranked = perms.map((p) => ({
          area: (Number(p?.source?.dimensions?.width) || 0) * (Number(p?.source?.dimensions?.height) || 0),
          url: unescapeRedditUrl(p?.source?.url || "")
        })).filter((x) => x.url.startsWith("http")).sort((a, b) => b.area - a.area);
        if (ranked[0]) return ranked[0].url;
      }
    } catch (err) {
      return "";
    }
    return "";
  }
  function extractRedditRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 18 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractRedditRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const post = obj.kind === "t3" && obj.data ? obj.data : obj;
    if (obj.kind === "t3" && obj.data) seen.add(obj.data);
    const id = String(post.id || "").trim();
    if (id && post.subreddit && (post.is_gallery || post.media || post.secure_media || post.url_overridden_by_dest || post.preview || Array.isArray(post.crosspost_parent_list))) {
      const username = String(post.author || post.subreddit || "reddit_user").trim();
      const takenAt = Number(post.created_utc || 0) || 0;
      const xpost = Array.isArray(post.crosspost_parent_list) ? post.crosspost_parent_list[0] : null;
      const items = [];
      const redgifsSlug = extractRedgifsSlug(post.url_overridden_by_dest) || extractRedgifsSlug(post.url) || extractRedgifsSlug(xpost?.url_overridden_by_dest) || extractRedgifsSlug(post.media?.oembed?.html) || extractRedgifsSlug(post.secure_media?.oembed?.html) || "";
      const gallerySrc = post.is_gallery ? post : xpost?.is_gallery ? xpost : null;
      if (gallerySrc && Array.isArray(gallerySrc.gallery_data?.items) && gallerySrc.media_metadata) {
        gallerySrc.gallery_data.items.forEach((gItem, idx) => {
          const meta = gallerySrc.media_metadata[gItem.media_id];
          const s = meta?.s;
          const url = unescapeRedditUrl(s?.u || s?.mp4 || s?.gif || "");
          if (url && url.startsWith("http")) {
            const isVid = Boolean(s?.mp4) && !s?.u;
            items.push({
              index: idx,
              pk: gItem.media_id,
              kind: isVid ? "video" : "image",
              url,
              thumb: unescapeRedditUrl(meta?.p?.[0]?.u || url),
              takenAt
            });
          }
        });
      }
      const rVid = post.secure_media?.reddit_video || post.media?.reddit_video || xpost?.secure_media?.reddit_video || xpost?.media?.reddit_video;
      if (items.length === 0 && rVid?.fallback_url) {
        items.push({
          index: 0,
          pk: id,
          kind: "video",
          url: unescapeRedditUrl(rVid.fallback_url),
          thumb: unescapeRedditUrl(post.thumbnail || ""),
          takenAt
        });
      }
      const vidPreview = post.preview?.reddit_video_preview || xpost?.preview?.reddit_video_preview;
      if (items.length === 0 && vidPreview?.fallback_url) {
        const fUrl = unescapeRedditUrl(vidPreview.fallback_url);
        if (fUrl.startsWith("http")) {
          items.push({
            index: 0,
            pk: id,
            kind: "video",
            url: fUrl,
            thumb: unescapeRedditUrl(post.preview?.images?.[0]?.source?.url || ""),
            takenAt
          });
        }
      }
      if (items.length === 0 && redgifsSlug) {
        out.push({
          id,
          username,
          postType: "video",
          takenAt,
          redgifsSlug,
          items: []
        });
        return out;
      }
      const previewImg0 = post.preview?.images?.[0] || xpost?.preview?.images?.[0];
      const variantMp4 = unescapeRedditUrl(previewImg0?.variants?.mp4?.source?.url || "");
      if (items.length === 0 && variantMp4.startsWith("http")) {
        items.push({
          index: 0,
          pk: id,
          kind: "video",
          url: variantMp4,
          thumb: unescapeRedditUrl(previewImg0?.source?.url || ""),
          takenAt
        });
      }
      if (items.length === 0) {
        const direct = unescapeRedditUrl(post.url_overridden_by_dest || post.url || "");
        if (/\.(jpg|jpeg|png|webp|gif|mp4)(\?|$)/i.test(direct) && direct.startsWith("http")) {
          const isVid = /\.mp4(\?|$)/i.test(direct);
          items.push({ index: 0, pk: id, kind: isVid ? "video" : "image", url: direct, thumb: direct, takenAt });
        }
      }
      if (items.length === 0 && previewImg0?.source?.url) {
        const pUrl = unescapeRedditUrl(previewImg0.source.url);
        if (pUrl.startsWith("http")) {
          items.push({ index: 0, pk: id, kind: "image", url: pUrl, thumb: pUrl, takenAt });
        }
      }
      if (items.length > 0) {
        out.push({
          id,
          username,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt,
          redgifsSlug,
          items
        });
        return out;
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractRedditRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var redditAdapter = {
    id: "reddit",
    code: "RD",
    name: "Reddit",
    folderName: "Reddit",
    hosts: ["reddit.com"],
    apiPatterns: [".json", "/svc/shreddit/", "/api/", "graphql"],
    keywords: ["reddit_video", "reddit_video_preview", "gallery_data", "media_metadata", "url_overridden_by_dest"],
    cardSelector: 'shreddit-post, [data-testid="post-container"]',
    extractRecordsFromJson: extractRedditRecordsFromJson,
    getButtonHost(card) {
      return card.querySelector('[slot="post-media-container"], shreddit-media-lightbox-listener') || card;
    },
    parseRoute(pathname) {
      const m = pathname.match(/^\/r\/([^/]+)\/comments\/([a-z0-9]+)/i);
      if (m) return { kind: "post", username: m[1], itemId: m[2] };
      return { kind: "feed", username: "", itemId: "" };
    },
    async resolveOnDemand(itemId) {
      if (!itemId) return null;
      try {
        const cleanId = String(itemId).replace(/^t3_/i, "");
        const resp = await fetch(`https://www.reddit.com/comments/${encodeURIComponent(cleanId)}.json?raw_json=1`, {
          method: "GET",
          credentials: "include"
        });
        if (!resp.ok) return null;
        const json = await resp.json();
        const recs = extractRedditRecordsFromJson(json);
        return recs[0] || null;
      } catch (err) {
        return null;
      }
    },
    extractIdFromCard(card) {
      const rawId = card.getAttribute?.("id") || card.getAttribute?.("post-id") || "";
      const m = rawId.match(/t3_([a-z0-9]+)/i);
      if (m?.[1]) return m[1];
      const permalink = card.getAttribute?.("permalink") || "";
      const mPerm = permalink.match(/\/comments\/([a-z0-9]+)/i);
      if (mPerm?.[1]) return mPerm[1];
      const link = card.querySelector('a[href*="/comments/"]');
      const m2 = (link?.getAttribute("href") || "").match(/\/comments\/([a-z0-9]+)/i);
      return m2?.[1] || "";
    },
    extractUserFromCard(card) {
      return card.getAttribute?.("author") || card.getAttribute?.("subreddit-name") || "reddit_user";
    },
    extractDomFallback(card, itemId, username) {
      const scope = card || document;
      const rawTs = card?.getAttribute?.("created-timestamp") || "";
      const takenAt = rawTs ? Math.floor(Date.parse(rawTs) / 1e3) || 0 : 0;
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      let redgifsSlug = extractRedgifsSlug(card?.getAttribute?.("content-href") || "");
      if (!redgifsSlug) {
        const embeds = querySelectorAllDeep(scope, 'iframe[src*="redgifs.com"], a[href*="redgifs.com"], shreddit-embed[html*="redgifs.com"]');
        for (const el of embeds) {
          const candidate = el.getAttribute("src") || el.getAttribute("href") || el.getAttribute("html") || "";
          redgifsSlug = extractRedgifsSlug(candidate);
          if (redgifsSlug) break;
        }
      }
      if (redgifsSlug) {
        return { id: itemId || redgifsSlug, username: username || "reddit_user", postType: "video", takenAt, redgifsSlug, items: [] };
      }
      const players = querySelectorAllDeep(scope, "shreddit-player, shreddit-player-2");
      for (const pl of players) {
        const mp4 = extractPackagedMediaMp4(pl.getAttribute("packaged-media-json") || "");
        if (mp4 && !seen.has(mp4)) {
          seen.add(mp4);
          items.push({ index: items.length, pk: `${itemId}_p${items.length + 1}`, kind: "video", url: mp4, thumb: pl.getAttribute("poster") || "", takenAt });
        }
        const pSrc = unescapeRedditUrl(pl.getAttribute("src") || "");
        if (pSrc.startsWith("http") && /\.(mp4|webm)(\?|$)/i.test(pSrc) && !seen.has(pSrc)) {
          seen.add(pSrc);
          items.push({ index: items.length, pk: `${itemId}_s${items.length + 1}`, kind: "video", url: pSrc, thumb: pl.getAttribute("poster") || "", takenAt });
        }
      }
      if (items.length === 0) {
        const videos = querySelectorAllDeep(scope, "video");
        for (const v of videos) {
          const src = unescapeRedditUrl(v.currentSrc || v.src || v.querySelector("source")?.src || "");
          if (src.startsWith("https://") && !src.includes(".m3u8") && !seen.has(src)) {
            seen.add(src);
            items.push({ index: items.length, pk: `${itemId}_v${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt });
          }
        }
      }
      if (items.length === 0 && card?.getAttribute) {
        const href = unescapeRedditUrl(card.getAttribute("content-href") || "");
        if (href.startsWith("http") && /\.(jpg|jpeg|png|webp|gif|mp4)(\?|$)/i.test(href)) {
          const isVid = /\.mp4(\?|$)/i.test(href);
          items.push({ index: 0, pk: itemId || String(Date.now()), kind: isVid ? "video" : "image", url: href, thumb: href, takenAt });
        }
      }
      if (items.length === 0) {
        const imgs = querySelectorAllDeep(scope, 'img[src*="i.redd.it"], img[src*="preview.redd.it"], img[src*="external-preview.redd.it"]').filter((img) => {
          const r = img.getBoundingClientRect();
          return r.width >= 140 && r.height >= 140;
        });
        for (const img of imgs) {
          const url = unescapeRedditUrl(img.currentSrc || img.src || "");
          if (url.startsWith("http") && !seen.has(url)) {
            seen.add(url);
            items.push({ index: items.length, pk: `${itemId}_i${items.length + 1}`, kind: "image", url, thumb: url, takenAt });
          }
        }
      }
      if (items.length > 0) {
        return {
          id: itemId || String(Date.now()),
          username: username || "reddit_user",
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt,
          items
        };
      }
      return null;
    }
  };

  // src/platforms/adapters/pinterest.js
  var log5 = createLogger("pinterest");
  function upgradePinImage(url) {
    if (!url || !url.startsWith("http")) return "";
    if (url.includes("i.pinimg.com/")) {
      return url.replace(/i\.pinimg\.com\/(?:\d+x(?:_[A-Za-z0-9]+)?|\d+x\d+(?:_[A-Za-z0-9]+)?)\//, "i.pinimg.com/originals/");
    }
    return url;
  }
  function extractPinterestRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 20 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractPinterestRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const id = String(obj.id || obj.pin_id || "").trim();
    if (id && /^[A-Za-z0-9_-]{8,}$/.test(id) && (obj.images || obj.videos || obj.story_pin_data || obj.carousel_data)) {
      const username = String(obj.pinner?.username || obj.native_creator?.username || "pinterest_user").trim();
      const takenAt = obj.created_at ? Math.floor(Date.parse(obj.created_at) / 1e3) || 0 : 0;
      const items = [];
      const cSlots = Array.isArray(obj.carousel_data?.carousel_slots) ? obj.carousel_data.carousel_slots : Array.isArray(obj.carousel_data?.rich_carousel_slots) ? obj.carousel_data.rich_carousel_slots : [];
      if (cSlots.length > 0) {
        cSlots.forEach((slot, idx) => {
          const sVList = slot?.videos?.video_list;
          if (sVList) {
            const mp4 = Object.values(sVList).filter((v) => v?.url && String(v.url).includes(".mp4")).sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
            if (mp4?.url) {
              items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: "video", url: mp4.url, thumb: mp4.thumbnail || "", isExactOriginal: true, takenAt });
              return;
            }
          }
          const imgs = slot?.images;
          if (imgs) {
            const exactObj = imgs.orig || imgs.originals || null;
            const bestObj = exactObj || imgs["1200x"] || imgs["736x"] || imgs["564x"] || imgs["474x"] || imgs["236x"] || null;
            const bestUrl = exactObj?.url || bestObj?.url || "";
            const thumbUrl = imgs["474x"]?.url || imgs["236x"]?.url || imgs["736x"]?.url || bestUrl;
            if (bestUrl) {
              items.push({
                index: idx,
                pk: `${id}_${idx + 1}`,
                kind: "image",
                url: exactObj?.url || upgradePinImage(bestUrl),
                thumb: thumbUrl,
                width: Number(bestObj?.width) || 0,
                height: Number(bestObj?.height) || 0,
                isExactOriginal: Boolean(exactObj?.url),
                takenAt
              });
            }
          }
        });
      }
      if (items.length === 0 && Array.isArray(obj.story_pin_data?.pages) && obj.story_pin_data.pages.length > 0) {
        obj.story_pin_data.pages.forEach((page, idx) => {
          const pageVList = page.video?.video_list;
          if (pageVList) {
            const mp4 = Object.values(pageVList).filter((v) => v?.url && String(v.url).includes(".mp4")).sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
            if (mp4?.url) {
              items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: "video", url: mp4.url, thumb: mp4.thumbnail || "", takenAt });
              return;
            }
          }
          const blocks = Array.isArray(page.blocks) ? page.blocks : [];
          for (const blk of blocks) {
            const vList = blk.video?.video_list;
            if (vList) {
              const mp4 = Object.values(vList).filter((v) => v?.url && String(v.url).includes(".mp4")).sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
              if (mp4?.url) {
                items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: "video", url: mp4.url, thumb: mp4.thumbnail || "", takenAt });
                return;
              }
            }
            const blkImgs = blk.image?.images || page.image?.images;
            const exactBlk = blkImgs?.originals?.url || blkImgs?.orig?.url || "";
            const fallbackBlk = exactBlk || blkImgs?.["1200x"]?.url || blkImgs?.["736x"]?.url || blkImgs?.["564x"]?.url || blkImgs?.["474x"]?.url || "";
            if (fallbackBlk) {
              items.push({
                index: idx,
                pk: `${id}_${idx + 1}`,
                kind: "image",
                url: exactBlk || upgradePinImage(fallbackBlk),
                thumb: blkImgs?.["474x"]?.url || blkImgs?.["236x"]?.url || fallbackBlk,
                isExactOriginal: Boolean(exactBlk),
                takenAt
              });
              return;
            }
          }
        });
      }
      if (items.length === 0 && obj.videos?.video_list) {
        const mp4 = Object.values(obj.videos.video_list).filter((v) => v?.url && String(v.url).includes(".mp4")).sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
        if (mp4?.url) {
          items.push({ index: 0, pk: id, kind: "video", url: mp4.url, thumb: mp4.thumbnail || obj.images?.orig?.url || "", takenAt });
        }
      }
      if (items.length === 0 && obj.images && !obj.videos?.video_list) {
        const exactOrigObj = obj.images.orig || null;
        const bestObj = exactOrigObj || obj.images["1200x"] || obj.images["736x"] || obj.images["564x"] || obj.images["474x"] || obj.images["236x"] || null;
        const exactOrig = exactOrigObj?.url || "";
        const bestUrl = exactOrig || bestObj?.url || "";
        const thumbUrl = obj.images["474x"]?.url || obj.images["236x"]?.url || obj.images["736x"]?.url || bestUrl;
        if (bestUrl) {
          items.push({
            index: 0,
            pk: id,
            kind: "image",
            url: exactOrig || upgradePinImage(bestUrl),
            thumb: thumbUrl,
            width: Number(bestObj?.width) || 0,
            height: Number(bestObj?.height) || 0,
            isExactOriginal: Boolean(exactOrig),
            takenAt
          });
        }
      }
      if (items.length > 0) {
        out.push({
          id,
          username,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractPinterestRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var pinterestAdapter = {
    id: "pinterest",
    code: "PIN",
    name: "Pinterest",
    folderName: "Pinterest",
    hosts: ["pinterest.com"],
    apiPatterns: ["/resource/", "/api/", "PinResource", "UserPinsResource", "HomefeedResource"],
    keywords: ["i.pinimg.com", "video_list", "story_pin_data"],
    cardSelector: '[data-test-id="pin"], [data-test-id="closeup-body-image-container"], [data-test-id="story-pin-closeup-page"], [data-test-id="pin-visual-wrapper"], [data-test-id="closeup-container"]',
    extractRecordsFromJson: extractPinterestRecordsFromJson,
    parseRoute(pathname) {
      const m = pathname.match(/^\/pin\/([A-Za-z0-9_-]+)/);
      if (m) return { kind: "post", username: "pinterest", itemId: m[1] };
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard(card) {
      const pageMatch = window.location.pathname.match(/^\/pin\/([A-Za-z0-9_-]+)/);
      if (pageMatch?.[1] && card?.matches?.('[data-test-id="closeup-container"], [data-test-id="story-pin-closeup-page"], [data-test-id="closeup-body-image-container"], [data-test-id="pin-visual-wrapper"]')) {
        return pageMatch[1];
      }
      const idAttr = card.getAttribute?.("data-test-pin-id") || "";
      if (idAttr) return idAttr;
      const a = card.querySelector('a[href*="/pin/"]');
      const m = (a?.getAttribute("href") || "").match(/\/pin\/([A-Za-z0-9_-]+)/);
      if (m?.[1]) return m[1];
      return pageMatch?.[1] || "";
    },
    extractUserFromCard() {
      return "pinterest";
    },
    extractDomFallback(card, itemId, username) {
      const scope = card === document ? document.querySelector('[data-test-id="closeup-container"], [data-test-id="story-pin-closeup-page"], [data-test-id="closeup-body-image-container"], main') || document : card;
      const vid = scope.querySelector("video");
      const vidSrc = vid?.currentSrc || vid?.src || "";
      if (vidSrc && vidSrc.startsWith("http") && vidSrc.includes(".mp4")) {
        return {
          id: itemId || String(Date.now()),
          username,
          postType: "video",
          takenAt: 0,
          items: [{ index: 0, pk: itemId || String(Date.now()), kind: "video", url: vidSrc, thumb: vid?.poster || "", isExactOriginal: true, takenAt: 0 }]
        };
      }
      if (vid && card === document) return null;
      const closeupScope = scope.closest?.('[data-test-id="closeup-container"]') || (window.location.pathname.startsWith("/pin/") ? document.querySelector('[data-test-id="closeup-container"]') : null) || scope;
      const carouselImgs = Array.from(closeupScope.querySelectorAll('[role="tablist"] img[src*="i.pinimg.com"], [data-test-id*="carousel" i] img[src*="i.pinimg.com"], [data-test-id="story-pin-closeup-page"] img[src*="i.pinimg.com"]'));
      if (carouselImgs.length > 1) {
        const seenKeys = /* @__PURE__ */ new Set();
        const slideItems = [];
        for (const im of carouselImgs) {
          if (!im.src || im.src.includes("75x75_RS") || im.src.includes("30x30_RS")) continue;
          const orig2 = upgradePinImage(im.src);
          const key = orig2.replace(/^https?:\/\/i\.pinimg\.com\/[^/]+\//, "");
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          slideItems.push({
            index: slideItems.length,
            pk: `${itemId || "pin"}_${slideItems.length + 1}`,
            kind: "image",
            url: orig2,
            thumb: im.src,
            isExactOriginal: im.src.includes("/originals/"),
            takenAt: 0
          });
        }
        if (slideItems.length > 1) {
          return {
            id: itemId || String(Date.now()),
            username,
            postType: "carousel",
            takenAt: 0,
            items: slideItems
          };
        }
      }
      const img = scope.querySelector('img[src*="i.pinimg.com"]');
      if (!img?.src) return null;
      const orig = upgradePinImage(img.src);
      return {
        id: itemId || String(Date.now()),
        username,
        postType: "post",
        takenAt: 0,
        items: [{ index: 0, pk: itemId || String(Date.now()), kind: "image", url: orig, thumb: img.src, isExactOriginal: img.src.includes("/originals/"), takenAt: 0 }]
      };
    },
    async resolveOnDemand(itemId) {
      const pinId = String(itemId || "").trim();
      if (!pinId || !/^[A-Za-z0-9_-]{8,}$/.test(pinId)) return null;
      try {
        const dataParam = JSON.stringify({ options: { id: pinId, field_set_key: "detailed" }, context: {} });
        const apiUrl = `https://www.pinterest.com/resource/PinResource/get/?source_url=${encodeURIComponent(`/pin/${pinId}/`)}&data=${encodeURIComponent(dataParam)}`;
        const res = await fetch(apiUrl, {
          credentials: "include",
          headers: { "X-Requested-With": "XMLHttpRequest", "X-Pinterest-AppState": "active" }
        });
        if (res.ok) {
          const json = await res.json();
          const records = extractPinterestRecordsFromJson(json);
          const match = records.find((r) => r.id === pinId) || records[0];
          if (match?.items?.length) return match;
        }
      } catch (err) {
        log5.debug("PinResource fetch fallback", err);
      }
      try {
        const res = await fetch(`https://www.pinterest.com/pin/${pinId}/`, { credentials: "include" });
        if (!res.ok) return null;
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, "text/html");
        for (const sc of doc.querySelectorAll('script[type="application/json"], script#__PWS_DATA__')) {
          const txt = sc.textContent?.trim();
          if (!txt || !txt.includes("i.pinimg.com") && !txt.includes("v1.pinimg.com")) continue;
          try {
            const records = extractPinterestRecordsFromJson(JSON.parse(txt));
            const match = records.find((r) => r.id === pinId) || records[0];
            if (match?.items?.length) return match;
          } catch (err) {
            log5.debug("Pin HTML JSON parse skipped", err);
          }
        }
        const mp4Match = html.match(/https:\/\/v\d*\.pinimg\.com\/videos\/[^"'\s\\<>]+\.mp4/);
        if (mp4Match) {
          return {
            id: pinId,
            username: "pinterest",
            postType: "video",
            takenAt: 0,
            items: [{ index: 0, pk: pinId, kind: "video", url: mp4Match[0], thumb: "", isExactOriginal: true, takenAt: 0 }]
          };
        }
        const origMatch = html.match(/https:\/\/i\.pinimg\.com\/originals\/[^"'\s\\<>]+/);
        if (origMatch) {
          return {
            id: pinId,
            username: "pinterest",
            postType: "post",
            takenAt: 0,
            items: [{ index: 0, pk: pinId, kind: "image", url: origMatch[0], thumb: origMatch[0], isExactOriginal: true, takenAt: 0 }]
          };
        }
      } catch (err) {
        log5.debug("Pin HTML fallback failed", err);
      }
      return null;
    }
  };

  // src/platforms/adapters/twitch_kick.js
  var twitchAdapter = {
    id: "twitch",
    code: "TW",
    name: "Twitch",
    folderName: "Twitch",
    hosts: ["twitch.tv"],
    apiPatterns: ["gql.twitch.tv"],
    keywords: ["videoQualities", "playbackAccessToken"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      const segs = pathname.split("/").filter(Boolean);
      if (segs.length === 0 || ["directory", "downloads", "settings", "subscriptions"].includes(segs[0].toLowerCase())) {
        return { kind: "feed", username: "", itemId: "" };
      }
      if (segs[0] === "videos" && segs[1]) {
        return { kind: "live", username: `vod_${segs[1]}`, itemId: segs[1] };
      }
      if (segs[1] === "clip" && segs[2]) {
        return { kind: "live", username: segs[0], itemId: segs[2] };
      }
      return { kind: "live", username: segs[0], itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => "twitch_channel",
    extractDomFallback: () => null
  };
  var kickAdapter = {
    id: "kick",
    code: "KK",
    name: "Kick",
    folderName: "Kick",
    hosts: ["kick.com"],
    apiPatterns: ["/api/v2/channels/", "/api/v1/"],
    keywords: ["playback_url", "livestream"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      const segs = pathname.split("/").filter(Boolean);
      if (segs.length === 0 || ["browse", "categories", "following", "transactions"].includes(segs[0].toLowerCase())) {
        return { kind: "feed", username: "", itemId: "" };
      }
      return { kind: "live", username: segs[0], itemId: segs[2] || "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => "kick_channel",
    extractDomFallback: () => null
  };

  // src/platforms/adapters/aparat.js
  function extractAparatRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 14 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractAparatRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const attrs = obj.attributes && typeof obj.attributes === "object" ? obj.attributes : obj;
    if (obj.attributes && typeof obj.attributes === "object") seen.add(obj.attributes);
    const uid = String(attrs.uid || obj.uid || "").trim();
    const links = attrs.file_link_all || obj.file_link_all;
    if (uid && Array.isArray(links) && links.length > 0) {
      const sorted = links.map((entry) => ({
        quality: parseInt(String(entry?.profile || "").replace(/[^\d]/g, ""), 10) || 0,
        url: Array.isArray(entry?.urls) ? entry.urls.find((u) => typeof u === "string" && u.startsWith("http")) : ""
      })).filter((x) => Boolean(x.url)).sort((a, b) => b.quality - a.quality);
      if (sorted[0]) {
        const username = String(attrs.username || attrs.sender_name || "aparat_channel").trim();
        const takenAt = attrs.sdate_timediff ? Math.floor(Date.now() / 1e3) - Number(attrs.sdate_timediff) : 0;
        out.push({
          id: uid,
          username,
          postType: "video",
          takenAt: takenAt > 0 ? takenAt : 0,
          items: [{
            index: 0,
            pk: uid,
            kind: "video",
            url: sorted[0].url,
            thumb: attrs.big_poster || attrs.small_poster || "",
            takenAt: takenAt > 0 ? takenAt : 0
          }]
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractAparatRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var aparatAdapter = {
    id: "aparat",
    code: "AP",
    name: "Aparat",
    folderName: "Aparat",
    hosts: ["aparat.com"],
    apiPatterns: ["/api/fa/v1/video/video/show/", "/api/fa/v1/", "videohash"],
    keywords: ["file_link_all", "big_poster", "file_link"],
    cardSelector: "",
    extractRecordsFromJson: extractAparatRecordsFromJson,
    parseRoute(pathname) {
      const live = pathname.match(/^\/([^/]+)\/live\/?$/i);
      if (live) return { kind: "live", username: live[1], itemId: "" };
      const vid = pathname.match(/^\/v\/([A-Za-z0-9_-]+)/);
      if (vid) return { kind: "post", username: "aparat", itemId: vid[1] };
      return { kind: "feed", username: "", itemId: "" };
    },
    async resolveOnDemand(itemId) {
      if (!itemId) return null;
      try {
        const resp = await fetch(`https://www.aparat.com/api/fa/v1/video/video/show/videohash/${encodeURIComponent(itemId)}`);
        if (!resp.ok) return null;
        const json = await resp.json();
        const recs = extractAparatRecordsFromJson(json);
        return recs[0] || null;
      } catch (err) {
        return null;
      }
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => {
      const el = document.querySelector('.channel-title, a[href^="/"] .name, .single-details a[href^="/"]');
      return (el?.textContent || "").trim() || "aparat_channel";
    },
    extractDomFallback: () => null
  };

  // src/platforms/adapters/telegram.js
  function detectTelegramChatName() {
    const selectors = [
      ".chat-info .peer-title",
      ".ChatInfo .fullName",
      "#MiddleColumn .Header .title",
      "header .peer-title"
    ];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").trim();
      if (txt && txt.length <= 60) return txt;
    }
    return "telegram_chat";
  }
  function collectTelegramMediaFromDom() {
    const items = [];
    const seen = /* @__PURE__ */ new Set();
    for (const v of document.querySelectorAll("video")) {
      const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
      if (!src || seen.has(src)) continue;
      const r = v.getBoundingClientRect();
      if (r.width < 80 && r.height < 80 && v.videoWidth < 80) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `tg_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
    }
    for (const img of document.querySelectorAll('img.full-media, .media-photo img, .Message img[src^="blob:"], .message img[src^="blob:"], .media-viewer-aspecter img')) {
      const src = img.currentSrc || img.src || "";
      if (!src || seen.has(src)) continue;
      const r = img.getBoundingClientRect();
      if (r.width < 120 || r.height < 120) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `tg_i_${items.length + 1}`, kind: "image", url: src, thumb: src, takenAt: 0 });
    }
    return items;
  }
  var telegramAdapter = {
    id: "telegram",
    code: "TG",
    name: "Telegram Web",
    folderName: "Telegram",
    hosts: ["web.telegram.org"],
    apiPatterns: [],
    keywords: [],
    cardSelector: ".media-viewer-whole, .MediaViewer, .message .attachment, .Message .content-inner",
    preferInPageBlobFetch: true,
    extractRecordsFromJson: () => [],
    parseRoute() {
      return { kind: "chat", username: detectTelegramChatName(), itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: detectTelegramChatName,
    extractDomFallback(card, itemId, username) {
      const scope = card || document;
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      const videos = Array.from(scope.querySelectorAll("video")).filter((v) => v.currentSrc || v.src);
      videos.forEach((v) => {
        const src = v.currentSrc || v.src;
        if (src && !seen.has(src)) {
          seen.add(src);
          items.push({ index: items.length, pk: `tg_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
        }
      });
      const imgs = Array.from(scope.querySelectorAll("img")).filter((img) => {
        const r = img.getBoundingClientRect();
        const s = img.currentSrc || img.src || "";
        return r.width >= 120 && r.height >= 120 && (s.startsWith("blob:") || s.startsWith("http"));
      });
      imgs.forEach((img) => {
        const src = img.currentSrc || img.src;
        if (!seen.has(src)) {
          seen.add(src);
          items.push({ index: items.length, pk: `tg_i_${items.length + 1}`, kind: "image", url: src, thumb: src, takenAt: 0 });
        }
      });
      const finalItems = items.length > 0 ? items : collectTelegramMediaFromDom();
      if (!finalItems.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || detectTelegramChatName(),
        postType: finalItems.length > 1 ? "carousel" : finalItems[0].kind === "video" ? "video" : "post",
        takenAt: 0,
        items: finalItems
      };
    }
  };

  // src/platforms/adapters/rubika_bale.js
  function createIranianMessengerAdapter({ id, code, name, folderName, hosts }) {
    function detectChatName() {
      const selectors = ["header h1", "header h2", "header .title", ".chat-header .name", ".peer-title", '[class*="Header"] [class*="Title"]'];
      for (const sel of selectors) {
        const txt = (document.querySelector(sel)?.textContent || "").trim();
        if (txt && txt.length <= 60) return txt;
      }
      return `${id}_channel`;
    }
    return {
      id,
      code,
      name,
      folderName,
      hosts,
      apiPatterns: [],
      keywords: [],
      cardSelector: "",
      preferInPageBlobFetch: true,
      extractRecordsFromJson: () => [],
      parseRoute() {
        return { kind: "chat", username: detectChatName(), itemId: "" };
      },
      extractIdFromCard: () => "",
      extractUserFromCard: detectChatName,
      extractDomFallback(card, itemId, username) {
        const scope = card || document;
        const items = [];
        const seen = /* @__PURE__ */ new Set();
        for (const v of scope.querySelectorAll("video")) {
          const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
          if (!src || seen.has(src)) continue;
          const r = v.getBoundingClientRect();
          if (r.width < 80 && r.height < 80 && v.videoWidth < 80) continue;
          seen.add(src);
          items.push({ index: items.length, pk: `${id}_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
        }
        for (const img of scope.querySelectorAll("img")) {
          const src = img.currentSrc || img.src || "";
          if (!src || seen.has(src) || src.startsWith("data:")) continue;
          const r = img.getBoundingClientRect();
          if (r.width < 140 || r.height < 140) continue;
          seen.add(src);
          items.push({ index: items.length, pk: `${id}_i_${items.length + 1}`, kind: "image", url: src, thumb: src, takenAt: 0 });
        }
        if (!items.length) return null;
        return {
          id: itemId || String(Date.now()),
          username: username || detectChatName(),
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt: 0,
          items
        };
      }
    };
  }
  var rubikaAdapter = createIranianMessengerAdapter({
    id: "rubika",
    code: "RB",
    name: "Rubika Web",
    folderName: "Rubika",
    hosts: ["web.rubika.ir", "rubika.ir"]
  });
  var baleAdapter = createIranianMessengerAdapter({
    id: "bale",
    code: "BL",
    name: "Bale Web",
    folderName: "Bale",
    hosts: ["web.bale.ai", "bale.ai"]
  });
  var eitaaAdapter = createIranianMessengerAdapter({
    id: "eitaa",
    code: "ET",
    name: "Eitaa Web",
    folderName: "Eitaa",
    hosts: ["web.eitaa.com", "eitaa.com"]
  });

  // src/platforms/adapters/dating.js
  function extractTinderRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 16 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractTinderRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const user = obj.user && Array.isArray(obj.user.photos) ? obj.user : Array.isArray(obj.photos) ? obj : null;
    if (obj.user && Array.isArray(obj.user.photos)) seen.add(obj.user);
    if (user && (user._id || user.id) && user.name) {
      const id = String(user._id || user.id).trim();
      const username = String(user.name).trim();
      const items = user.photos.map((p, idx) => {
        const processed = Array.isArray(p?.processedVideos) && p.processedVideos[0]?.url;
        if (processed) {
          return { index: idx, pk: String(p.id || `${id}_${idx + 1}`), kind: "video", url: processed, thumb: p.url || "", takenAt: 0 };
        }
        const bestImg = p?.url || (Array.isArray(p?.processedFiles) ? p.processedFiles[0]?.url : "");
        if (!bestImg || !bestImg.startsWith("http")) return null;
        return { index: idx, pk: String(p.id || `${id}_${idx + 1}`), kind: "image", url: bestImg, thumb: bestImg, takenAt: 0 };
      }).filter(Boolean);
      if (items.length > 0) {
        out.push({
          id,
          username,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt: 0,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractTinderRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  function extractBadooRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 18 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractBadooRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const albums = obj.albums || obj.profile_photos;
    const uid = String(obj.user_id || obj.id || "").trim();
    const name = String(obj.name || "").trim();
    if (uid && name && Array.isArray(albums) && albums.length > 0) {
      const rawPhotos = [];
      for (const entry of albums) {
        if (Array.isArray(entry?.photos)) rawPhotos.push(...entry.photos);
        else if (entry?.large_url || entry?.preview_url) rawPhotos.push(entry);
      }
      const items = rawPhotos.map((p, idx) => {
        const vUrl = p?.video_url || p?.large_video_url || "";
        if (vUrl && vUrl.startsWith("http")) {
          return { index: idx, pk: String(p.id || `${uid}_${idx + 1}`), kind: "video", url: vUrl, thumb: p.large_url || p.preview_url || "", takenAt: 0 };
        }
        const rawUrl = p?.large_url || p?.url || p?.preview_url || "";
        const fixedUrl = rawUrl.startsWith("//") ? `https:${rawUrl}` : rawUrl;
        if (!fixedUrl || !fixedUrl.startsWith("http")) return null;
        return { index: idx, pk: String(p.id || `${uid}_${idx + 1}`), kind: "image", url: fixedUrl, thumb: fixedUrl, takenAt: 0 };
      }).filter(Boolean);
      if (items.length > 0) {
        out.push({
          id: uid,
          username: name,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt: 0,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractBadooRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  function collectBackgroundAndImgUrls(prefix) {
    const items = [];
    const seen = /* @__PURE__ */ new Set();
    for (const v of document.querySelectorAll("video")) {
      const src = v.currentSrc || v.src || "";
      if (src && (src.startsWith("http") || src.startsWith("blob:")) && !seen.has(src)) {
        seen.add(src);
        items.push({ index: items.length, pk: `${prefix}_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
      }
    }
    for (const el of document.querySelectorAll('div[style*="background-image"], img')) {
      const r = el.getBoundingClientRect();
      if (r.width < 150 || r.height < 180) continue;
      let url = "";
      if (el.tagName === "IMG") {
        url = el.currentSrc || el.src || "";
      } else {
        const m = (el.style.backgroundImage || "").match(/url\(["']?(https?:[^"')]+)["']?\)/i);
        if (m?.[1]) url = m[1];
      }
      if (url && url.startsWith("http") && !seen.has(url)) {
        seen.add(url);
        items.push({ index: items.length, pk: `${prefix}_i_${items.length + 1}`, kind: "image", url, thumb: url, takenAt: 0 });
      }
    }
    return items;
  }
  var tinderAdapter = {
    id: "tinder",
    code: "TN",
    name: "Tinder",
    folderName: "Tinder",
    hosts: ["tinder.com"],
    apiPatterns: ["/v2/recs/", "/v2/matches", "/user/", "api.gotinder.com"],
    keywords: ["processedFiles", "processedVideos", "gotinder"],
    cardSelector: "",
    extractRecordsFromJson: extractTinderRecordsFromJson,
    parseRoute() {
      const nameEl = document.querySelector('[itemprop="name"], h1 span');
      return { kind: "profile", username: (nameEl?.textContent || "").trim() || "tinder_profile", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => {
      const el = document.querySelector('[itemprop="name"], h1 span');
      return (el?.textContent || "").trim() || "tinder_profile";
    },
    extractDomFallback(card, itemId, username) {
      const items = collectBackgroundAndImgUrls("tn");
      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || "tinder_profile",
        postType: items.length > 1 ? "carousel" : items[0].kind,
        takenAt: 0,
        items
      };
    }
  };
  var badooAdapter = {
    id: "badoo",
    code: "BD",
    name: "Badoo",
    folderName: "Badoo",
    hosts: ["badoo.com"],
    apiPatterns: ["/webapi.phtml", "SERVER_GET_ENCOUNTERS", "SERVER_GET_USER"],
    keywords: ["large_url", "profile_photos", "albums"],
    cardSelector: "",
    extractRecordsFromJson: extractBadooRecordsFromJson,
    parseRoute() {
      const nameEl = document.querySelector('.profile-header__user-name, [data-qa="profile-info__name"], h1');
      return { kind: "profile", username: (nameEl?.textContent || "").trim() || "badoo_profile", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => {
      const el = document.querySelector('.profile-header__user-name, [data-qa="profile-info__name"], h1');
      return (el?.textContent || "").trim() || "badoo_profile";
    },
    extractDomFallback(card, itemId, username) {
      const items = collectBackgroundAndImgUrls("bd");
      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || "badoo_profile",
        postType: items.length > 1 ? "carousel" : items[0].kind,
        takenAt: 0,
        items
      };
    }
  };

  // src/platforms/adapters/gaming_live.js
  function firstMatchingText(selectors, fallback) {
    if (typeof document === "undefined") return fallback;
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").trim();
      if (txt && txt.length <= 80) return txt;
    }
    return fallback;
  }
  function collectHttpMp4DomFallback(id, itemId, username) {
    if (typeof document === "undefined") return null;
    const items = [];
    const seen = /* @__PURE__ */ new Set();
    for (const v of document.querySelectorAll("video")) {
      const src = v.currentSrc || v.src || v.querySelector('source[type="video/mp4"]')?.src || v.querySelector("source")?.src || "";
      if (!src || !/^https?:\/\//i.test(src) || /\.m3u8(\?|$)/i.test(src) || seen.has(src)) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `${id}_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
    }
    if (!items.length) return null;
    return {
      id: itemId || String(Date.now()),
      username: username || `${id}_channel`,
      postType: "video",
      takenAt: 0,
      items
    };
  }
  function pickBestRumbleMp4(mp4Map) {
    if (!mp4Map || typeof mp4Map !== "object") return "";
    const ranked = Object.entries(mp4Map).map(([res, entry]) => ({
      quality: parseInt(String(res).replace(/[^\d]/g, ""), 10) || 0,
      url: typeof entry?.url === "string" ? entry.url : typeof entry === "string" ? entry : ""
    })).filter((x) => /^https?:\/\//i.test(x.url) && !/\.m3u8(\?|$)/i.test(x.url)).sort((a, b) => b.quality - a.quality);
    return ranked[0]?.url || "";
  }
  function extractRumbleRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 14 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractRumbleRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const mp4Map = obj.ua?.mp4 || obj.mp4;
    if (obj.ua && typeof obj.ua === "object") seen.add(obj.ua);
    const directUrl = pickBestRumbleMp4(mp4Map);
    const vid = String(obj.vid || obj.id || obj.v || "").trim();
    if (directUrl && !obj.live) {
      const channel = String(obj.author?.name || obj.channel?.name || "rumble_channel").trim();
      out.push({
        id: vid || `rmb_${out.length + 1}`,
        username: channel,
        postType: "video",
        takenAt: Number(obj.pubDate || 0) || 0,
        items: [{
          index: 0,
          pk: vid || `rmb_v_${out.length + 1}`,
          kind: "video",
          url: directUrl,
          thumb: typeof obj.i === "string" ? obj.i : "",
          takenAt: Number(obj.pubDate || 0) || 0
        }]
      });
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractRumbleRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  function extractTrovoRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 14 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractTrovoRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const clip = obj.clipInfo || obj.vodInfo;
    if (clip && typeof clip === "object" && !seen.has(clip)) {
      seen.add(clip);
      const playUrl = [clip.playUrl, clip.videoUrl, clip.url].find((u) => typeof u === "string" && /^https?:\/\//i.test(u) && !/\.m3u8(\?|$)/i.test(u));
      const clipId = String(clip.clipID || clip.vid || clip.id || "").trim();
      if (playUrl && clipId) {
        out.push({
          id: clipId,
          username: String(clip.makerName || clip.streamerName || "trovo_channel").trim(),
          postType: "video",
          takenAt: Number(clip.createTime || 0) || 0,
          items: [{
            index: 0,
            pk: clipId,
            kind: "video",
            url: playUrl,
            thumb: typeof clip.coverUrl === "string" ? clip.coverUrl : "",
            takenAt: Number(clip.createTime || 0) || 0
          }]
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractTrovoRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var trovoAdapter = {
    id: "trovo",
    code: "TRV",
    name: "Trovo",
    folderName: "Trovo",
    hosts: ["trovo.live"],
    apiPatterns: ["api-web.trovo.live", "gql.trovo.live"],
    keywords: ["liveInfo", "programInfo", "clipInfo", "vodInfo"],
    cardSelector: "",
    extractRecordsFromJson: extractTrovoRecordsFromJson,
    parseRoute(pathname) {
      const segs = String(pathname || "").split("/").filter(Boolean);
      if (segs.length === 0 || ["browse", "categories", "following", "subscriptions", "search", "clip"].includes(segs[0].toLowerCase()) && !segs[1]) {
        return { kind: "feed", username: "", itemId: "" };
      }
      if (segs[0].toLowerCase() === "clip" && segs[1]) {
        return { kind: "post", username: "trovo", itemId: segs[1] };
      }
      if (segs[0].toLowerCase() === "s" && segs[1]) {
        return { kind: "live", username: segs[1], itemId: segs[2] || "" };
      }
      return { kind: "live", username: segs[0], itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => firstMatchingText([".streamer-name", ".nick-name", '[class*="streamer"] h1', "h1"], "trovo_channel"),
    extractDomFallback: (card, itemId, username) => collectHttpMp4DomFallback("trovo", itemId, username)
  };
  var bigoAdapter = {
    id: "bigo",
    code: "BG",
    name: "Bigo Live",
    folderName: "Bigo_Live",
    hosts: ["bigo.tv", "bigo.live"],
    apiPatterns: ["/OInterface/", "getLiveInfo", "room_id"],
    keywords: ["hls_src", "flv_src", "room_id", "nick_name"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      let segs = String(pathname || "").split("/").filter(Boolean);
      if (segs[0] && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(segs[0])) {
        segs = segs.slice(1);
      }
      const skip = /* @__PURE__ */ new Set(["games", "show", "explore", "following", "discover", "search", "recharge"]);
      if (segs.length === 0 || skip.has(segs[0].toLowerCase())) {
        return { kind: "feed", username: "", itemId: "" };
      }
      if (segs[0].toLowerCase() === "user" && segs[1]) {
        return { kind: "live", username: segs[1], itemId: segs[2] || segs[1] };
      }
      return { kind: "live", username: segs[0], itemId: segs[0] };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => firstMatchingText([".anchor-name", ".nick-name", '[class*="nickName"]', "h1"], "bigo_channel"),
    extractDomFallback: () => null
  };
  var rumbleAdapter = {
    id: "rumble",
    code: "RMB",
    name: "Rumble",
    folderName: "Rumble",
    hosts: ["rumble.com"],
    apiPatterns: ["/embedJS/", "rumble.com/hls", "video_id"],
    keywords: ['"mp4"', "ua.mp4", "video_id"],
    cardSelector: "",
    extractRecordsFromJson: extractRumbleRecordsFromJson,
    parseRoute(pathname) {
      const p = String(pathname || "");
      const liveMatch = p.match(/^\/(?:c|user)\/([^/]+)\/live\/?$/i);
      if (liveMatch) {
        return { kind: "live", username: liveMatch[1], itemId: "live" };
      }
      const vidMatch = p.match(/^\/(v[A-Za-z0-9]+)(?:-|\.html|$)/);
      if (vidMatch) {
        return { kind: "post", username: "rumble", itemId: vidMatch[1] };
      }
      if (/\/live\/?$/i.test(p)) {
        const segs = p.split("/").filter(Boolean);
        return { kind: "live", username: segs[0] || "rumble", itemId: "live" };
      }
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => firstMatchingText([".media-heading-name", ".channel-header--title", '[rel="author"]', "h1"], "rumble_channel"),
    extractDomFallback(card, itemId, username) {
      const direct = collectHttpMp4DomFallback("rumble", itemId, username);
      if (direct) return direct;
      if (typeof document === "undefined") return null;
      for (const s of document.querySelectorAll("script:not([src])")) {
        const txt = s.textContent || "";
        if (!txt.includes(".mp4")) continue;
        const m = txt.match(/https?:\\?\/\\?\/[^"'\s\\]+\.mp4(?:\?[^"'\s\\]*)?/i);
        if (m) {
          const cleanUrl = m[0].replace(/\\\//g, "/");
          return {
            id: itemId || String(Date.now()),
            username: username || rumbleAdapter.extractUserFromCard(),
            postType: "video",
            takenAt: 0,
            items: [{ index: 0, pk: itemId || "rmb_v_1", kind: "video", url: cleanUrl, thumb: "", takenAt: 0 }]
          };
        }
      }
      return null;
    }
  };
  var soopAdapter = {
    id: "soop",
    code: "SOOP",
    name: "SOOP",
    folderName: "SOOP",
    hosts: ["sooplive.co.kr", "sooplive.com", "afreecatv.com"],
    apiPatterns: ["live.sooplive.co.kr", "api.sooplive.com", "afreeca", "getLive"],
    keywords: ["BROAD_NO", "BNO", "TITLE_NO"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      const segs = String(pathname || "").split("/").filter(Boolean);
      const skip = /* @__PURE__ */ new Set(["directory", "browse", "following", "ranking", "search", "schedule", "category"]);
      if (segs.length === 0 || skip.has(segs[0].toLowerCase())) {
        return { kind: "feed", username: "", itemId: "" };
      }
      if (segs[0].toLowerCase() === "player" && segs[1]) {
        return { kind: "post", username: "soop_vod", itemId: segs[1] };
      }
      if (segs[0].toLowerCase() === "station" && segs[1]) {
        return { kind: "post", username: segs[1], itemId: segs[3] || segs[2] || "" };
      }
      return { kind: "live", username: segs[0], itemId: segs[1] || "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => firstMatchingText([".bj_name", ".streamer-name", '[class*="StreamerName"]', "h1"], "soop_channel"),
    extractDomFallback: (card, itemId, username) => collectHttpMp4DomFallback("soop", itemId, username)
  };
  var chzzkAdapter = {
    id: "chzzk",
    code: "CHZ",
    name: "CHZZK",
    folderName: "CHZZK",
    hosts: ["chzzk.naver.com"],
    apiPatterns: ["api.chzzk.naver.com/service/", "live-detail", "/videos/"],
    keywords: ["livePlaybackJson", "videoNo", "vodStatus"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      const segs = String(pathname || "").split("/").filter(Boolean);
      if (segs[0] === "live" && segs[1]) {
        return { kind: "live", username: segs[1], itemId: segs[1] };
      }
      if ((segs[0] === "video" || segs[0] === "clips") && segs[1]) {
        return { kind: "post", username: "chzzk", itemId: segs[1] };
      }
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => firstMatchingText([
      '[class*="live_information_channel_name"]',
      '[class*="video_card_channel"]',
      '[class*="channel_name"]',
      "h2",
      "h1"
    ], "chzzk_channel"),
    extractDomFallback: (card, itemId, username) => collectHttpMp4DomFallback("chzzk", itemId, username)
  };

  // src/platforms/adapters/discord_steam.js
  function detectDiscordChannelName() {
    if (typeof document === "undefined") return "discord_channel";
    const selectors = ['h1[class*="title"]', '[class*="channelName"]', 'header [class*="name"]', "title"];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").trim().replace(/^#\s*/, "").replace(/\s*\|\s*Discord.*$/i, "");
      if (txt && txt.length <= 64) return txt;
    }
    return "discord_channel";
  }
  function isMediaUrlOrMime(url, contentType = "") {
    const ct = String(contentType || "").toLowerCase();
    if (ct.startsWith("image/") || ct.startsWith("video/")) return true;
    return /\.(?:png|jpe?g|webp|gif|mp4|mov|webm)(?:\?|$)/i.test(String(url || ""));
  }
  function extractDiscordRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 10 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractDiscordRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    if (obj.id && Array.isArray(obj.attachments) && obj.attachments.length > 0) {
      const items = [];
      for (const att of obj.attachments) {
        const url = String(att?.url || att?.proxy_url || "").trim();
        if (!/^https?:\/\//i.test(url) || !isMediaUrlOrMime(url, att?.content_type)) continue;
        const isVideo = String(att?.content_type || "").toLowerCase().startsWith("video/") || /\.(?:mp4|mov|webm)(?:\?|$)/i.test(url);
        items.push({
          index: items.length,
          pk: String(att.id || `${obj.id}_${items.length + 1}`),
          kind: isVideo ? "video" : "image",
          url,
          thumb: String(att.proxy_url || url),
          takenAt: obj.timestamp ? Math.floor(Date.parse(obj.timestamp) / 1e3) || 0 : 0
        });
      }
      if (items.length > 0) {
        const author = String(obj.author?.username || "discord_user").trim();
        out.push({
          id: String(obj.id),
          username: author,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt: items[0].takenAt,
          items
        });
        return out;
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractDiscordRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var discordAdapter = {
    id: "discord",
    code: "DC",
    name: "Discord",
    folderName: "Discord",
    hosts: ["discord.com"],
    apiPatterns: ["/api/v9/channels/", "/api/v10/channels/", "/messages"],
    keywords: ["attachments", "proxy_url", "cdn.discordapp.com"],
    cardSelector: "",
    preferInPageBlobFetch: true,
    extractRecordsFromJson: extractDiscordRecordsFromJson,
    parseRoute(pathname) {
      const segs = String(pathname || "").split("/").filter(Boolean);
      if (segs[0] === "channels" && segs[1]) {
        return {
          kind: "chat",
          username: detectDiscordChannelName(),
          itemId: segs[2] || segs[1]
        };
      }
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: detectDiscordChannelName,
    extractDomFallback(card, itemId, username) {
      if (typeof document === "undefined") return null;
      const scope = card || document;
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      for (const v of scope.querySelectorAll("video")) {
        const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
        if (!src || !/^https?:\/\//i.test(src) || seen.has(src)) continue;
        seen.add(src);
        items.push({ index: items.length, pk: `dc_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
      }
      for (const a of scope.querySelectorAll('a[href*="cdn.discordapp.com/attachments"], a[href*="media.discordapp.net/attachments"]')) {
        const href = a.href || "";
        if (!href || seen.has(href) || !isMediaUrlOrMime(href)) continue;
        seen.add(href);
        const isVideo = /\.(?:mp4|mov|webm)(?:\?|$)/i.test(href);
        items.push({ index: items.length, pk: `dc_a_${items.length + 1}`, kind: isVideo ? "video" : "image", url: href, thumb: href, takenAt: 0 });
      }
      for (const img of scope.querySelectorAll("img")) {
        const src = img.currentSrc || img.src || "";
        if (!src || seen.has(src) || src.startsWith("data:")) continue;
        if (/\/(?:avatars|emojis|stickers|icons)\//i.test(src)) continue;
        const r = img.getBoundingClientRect();
        if (r.width < 140 || r.height < 140) continue;
        const fullSrc = src.replace(/([?&])(width|height)=\d+/gi, "").replace(/[?&]$/, "");
        seen.add(src);
        items.push({ index: items.length, pk: `dc_i_${items.length + 1}`, kind: "image", url: fullSrc, thumb: src, takenAt: 0 });
      }
      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || detectDiscordChannelName(),
        postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
        takenAt: 0,
        items
      };
    }
  };
  function detectSteamContextName() {
    if (typeof document === "undefined") return "steam_media";
    const selectors = ["#appHubAppName", ".apphub_AppName", ".broadcast_channel_name", ".workshopItemTitle", "h1"];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").trim();
      if (txt && txt.length <= 80) return txt;
    }
    return "steam_media";
  }
  var steamAdapter = {
    id: "steam",
    code: "STM",
    name: "Steam",
    folderName: "Steam",
    hosts: ["steamcommunity.com", "store.steampowered.com"],
    apiPatterns: ["/broadcast/getbroadcastmpd/", "appdetails"],
    keywords: ["steamstatic", "steamusercontent"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      const segs = String(pathname || "").split("/").filter(Boolean);
      if (segs[0] === "broadcast" && segs[1] === "watch" && segs[2]) {
        return { kind: "live", username: segs[2], itemId: segs[2] };
      }
      if (segs[0] === "app" && segs[1]) {
        return { kind: "post", username: detectSteamContextName(), itemId: segs[1] };
      }
      if (segs[0] === "sharedfiles" || segs[0] === "id" || segs[0] === "profiles") {
        return { kind: "post", username: detectSteamContextName(), itemId: segs[1] || "" };
      }
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: detectSteamContextName,
    extractDomFallback(card, itemId, username) {
      if (typeof document === "undefined") return null;
      const scope = card || document;
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      for (const v of scope.querySelectorAll("video")) {
        const mp4 = v.dataset?.mp4Source || v.querySelector('source[type="video/mp4"]')?.src || v.currentSrc || v.src || "";
        const webm = v.dataset?.webmSource || v.querySelector('source[type="video/webm"]')?.src || "";
        const src = mp4 || webm;
        if (!src || !/^https?:\/\//i.test(src) || /\.m3u8(\?|$)/i.test(src) || seen.has(src)) continue;
        seen.add(src);
        items.push({ index: items.length, pk: `stm_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
      }
      for (const a of scope.querySelectorAll('a.highlight_screenshot_link[href], a[href*="steamusercontent.com"]')) {
        const href = a.href || "";
        if (!/^https?:\/\//i.test(href) || seen.has(href)) continue;
        seen.add(href);
        items.push({ index: items.length, pk: `stm_s_${items.length + 1}`, kind: "image", url: href, thumb: href, takenAt: 0 });
      }
      for (const img of scope.querySelectorAll("img")) {
        const src = img.currentSrc || img.src || "";
        if (!/^https?:\/\//i.test(src) || seen.has(src) || /\/avatars\//i.test(src)) continue;
        const r = img.getBoundingClientRect();
        if (r.width < 220 || r.height < 140) continue;
        seen.add(src);
        items.push({ index: items.length, pk: `stm_i_${items.length + 1}`, kind: "image", url: src, thumb: src, takenAt: 0 });
      }
      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || detectSteamContextName(),
        postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
        takenAt: 0,
        items
      };
    }
  };

  // src/platforms/adapters/youtube.js
  var log6 = createLogger("youtube");
  var scannedGlobals = /* @__PURE__ */ new WeakSet();
  var capturedStreamsByItag = /* @__PURE__ */ new Map();
  var ITAG_META = {
    18: { height: 360, fps: 30, ext: "mp4", isCombined: true, isAudio: false, label: "360p · MP4 (Video+Audio)" },
    22: { height: 720, fps: 30, ext: "mp4", isCombined: true, isAudio: false, label: "720p · MP4 (Video+Audio)" },
    133: { height: 240, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "240p · MP4 (Video Only)" },
    134: { height: 360, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "360p · MP4 (Video Only)" },
    135: { height: 480, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "480p · MP4 (Video Only)" },
    136: { height: 720, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "720p · MP4 (Video Only)" },
    137: { height: 1080, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "1080p · MP4 (Video Only)" },
    160: { height: 144, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "144p · MP4 (Video Only)" },
    298: { height: 720, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "720p60 · MP4 (Video Only)" },
    299: { height: 1080, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "1080p60 · MP4 (Video Only)" },
    394: { height: 144, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "144p · AV1 MP4 (Video Only)" },
    395: { height: 240, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "240p · AV1 MP4 (Video Only)" },
    396: { height: 360, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "360p · AV1 MP4 (Video Only)" },
    397: { height: 480, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "480p · AV1 MP4 (Video Only)" },
    398: { height: 720, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "720p · AV1 MP4 (Video Only)" },
    399: { height: 1080, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "1080p · AV1 MP4 (Video Only)" },
    400: { height: 1440, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "1440p · AV1 MP4 (Video Only)" },
    401: { height: 2160, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "2160p · AV1 MP4 (Video Only)" },
    242: { height: 240, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "240p · WEBM (Video Only)" },
    243: { height: 360, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "360p · WEBM (Video Only)" },
    244: { height: 480, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "480p · WEBM (Video Only)" },
    247: { height: 720, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "720p · WEBM (Video Only)" },
    248: { height: 1080, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "1080p · WEBM (Video Only)" },
    271: { height: 1440, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "1440p · WEBM (Video Only)" },
    313: { height: 2160, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "2160p · WEBM (Video Only)" },
    302: { height: 720, fps: 60, ext: "webm", isCombined: false, isAudio: false, label: "720p60 · WEBM (Video Only)" },
    303: { height: 1080, fps: 60, ext: "webm", isCombined: false, isAudio: false, label: "1080p60 · WEBM (Video Only)" },
    308: { height: 1440, fps: 60, ext: "webm", isCombined: false, isAudio: false, label: "1440p60 · WEBM (Video Only)" },
    315: { height: 2160, fps: 60, ext: "webm", isCombined: false, isAudio: false, label: "2160p60 · WEBM (Video Only)" },
    139: { height: 0, fps: 0, ext: "m4a", isCombined: false, isAudio: true, label: "Audio · M4A (48kbps)" },
    140: { height: 0, fps: 0, ext: "m4a", isCombined: false, isAudio: true, label: "Audio · M4A (128kbps)" },
    141: { height: 0, fps: 0, ext: "m4a", isCombined: false, isAudio: true, label: "Audio · M4A (256kbps)" },
    249: { height: 0, fps: 0, ext: "webm", isCombined: false, isAudio: true, label: "Audio · WEBM (50kbps)" },
    250: { height: 0, fps: 0, ext: "webm", isCombined: false, isAudio: true, label: "Audio · WEBM (70kbps)" },
    251: { height: 0, fps: 0, ext: "webm", isCombined: false, isAudio: true, label: "Audio · WEBM (160kbps)" }
  };
  function cleanVideoPlaybackUrl(rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (!/\.googlevideo\.com$/i.test(u.hostname) || !u.pathname.includes("/videoplayback")) return null;
      const itag = Number(u.searchParams.get("itag") || 0);
      if (!itag) return null;
      const clen = Number(u.searchParams.get("clen") || 0);
      const mime = u.searchParams.get("mime") || "";
      const ei = u.searchParams.get("ei") || "";
      for (const param of ["range", "rn", "rbuf", "ump", "srfvp", "rq"]) {
        u.searchParams.delete(param);
      }
      return { itag, url: u.toString(), clen, mime, ei, ts: Date.now() };
    } catch {
      return null;
    }
  }
  function extractJsonObjectAfterMarker(text, marker) {
    const idx = text.indexOf(marker);
    if (idx === -1) return null;
    let i = idx + marker.length;
    while (i < text.length && text[i] !== "{") i++;
    if (i >= text.length) return null;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let j = i; j < text.length; j++) {
      const ch = text[j];
      if (inStr) {
        if (esc) {
          esc = false;
        } else if (ch === "\\") {
          esc = true;
        } else if (ch === '"') {
          inStr = false;
        }
        continue;
      }
      if (ch === '"') {
        inStr = true;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(i, j + 1));
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }
  function upgradeGoogleImageUrl(url) {
    const s = String(url || "").trim();
    if (!s) return "";
    if (/yt3\.(?:ggpht|googleusercontent)\.com/i.test(s)) {
      return s.replace(/=[sw]\d+(?:-[a-z0-9-]+)*$/i, "=s0");
    }
    return s;
  }
  function detectYouTubeChannelName() {
    if (typeof document === "undefined") return "youtube_channel";
    const selectors = [
      "#owner #channel-name a",
      "ytd-video-owner-renderer #channel-name a",
      "ytd-reel-player-header-renderer #channel-name a",
      "ytd-channel-name a",
      "#author-text span"
    ];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").trim();
      if (txt && txt.length <= 64) return txt;
    }
    return "youtube_channel";
  }
  function isLivePlayerActiveDom() {
    if (typeof document === "undefined") return false;
    if (document.querySelector(".html5-video-player.ytp-live")) return true;
    const badge = document.querySelector(".ytp-live-badge");
    if (badge && !badge.disabled && badge.offsetParent !== null) return true;
    return Boolean(document.querySelector("iframe#chatframe"));
  }
  function extractYouTubeRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 14 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractYouTubeRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    if (obj.backstagePostRenderer && typeof obj.backstagePostRenderer === "object") {
      const post = obj.backstagePostRenderer;
      const postId = String(post.postId || "").trim();
      const author = String(post.authorText?.runs?.[0]?.text || "youtube_community").trim();
      const att = post.backstageAttachment || {};
      const items = [];
      const multiImgs = att.postMultiImageRenderer?.images;
      if (Array.isArray(multiImgs) && multiImgs.length > 0) {
        for (const entry of multiImgs) {
          const thumbs = entry?.backstageImageRenderer?.image?.thumbnails;
          const best = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : "";
          const hi = upgradeGoogleImageUrl(best);
          if (hi) {
            items.push({ index: items.length, pk: `${postId}_${items.length + 1}`, kind: "image", url: hi, thumb: best || hi, takenAt: 0 });
          }
        }
      } else if (att.backstageImageRenderer?.image?.thumbnails) {
        const thumbs = att.backstageImageRenderer.image.thumbnails;
        const best = thumbs[thumbs.length - 1]?.url || "";
        const hi = upgradeGoogleImageUrl(best);
        if (hi) {
          items.push({ index: 0, pk: `${postId}_1`, kind: "image", url: hi, thumb: best || hi, takenAt: 0 });
        }
      }
      if (postId && items.length > 0) {
        out.push({
          id: postId,
          username: author,
          postType: items.length > 1 ? "carousel" : "post",
          takenAt: 0,
          items
        });
      }
    }
    if (obj.videoDetails && obj.videoDetails.videoId) {
      const vd = obj.videoDetails;
      const vid = String(vd.videoId).trim();
      const author = String(vd.author || "youtube_channel").trim();
      const thumbs = Array.isArray(vd.thumbnail?.thumbnails) ? vd.thumbnail.thumbnails : [];
      const bestThumb = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      const items = [];
      const seenUrls = /* @__PURE__ */ new Set();
      const formats = Array.isArray(obj.streamingData?.formats) ? obj.streamingData.formats : [];
      const adaptive = Array.isArray(obj.streamingData?.adaptiveFormats) ? obj.streamingData.adaptiveFormats : [];
      const formatShortSize = (bytes) => {
        const n = Number(bytes);
        if (!Number.isFinite(n) || n <= 0) return "";
        if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
        if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
        if (n >= 1024) return `${Math.round(n / 1024)} KB`;
        return `${n} B`;
      };
      const parseFmtMeta = (f, isCombined) => {
        const mime = String(f?.mimeType || "").toLowerCase();
        const isAudio = mime.startsWith("audio/");
        const ext = mime.includes("webm") ? "webm" : isAudio ? "m4a" : "mp4";
        const height = Number(f.height) || 0;
        const fps = Number(f.fps) || 0;
        const qLabel = f.qualityLabel || (height ? `${height}p${fps >= 50 ? fps : ""}` : "");
        const kbps = f.bitrate ? `${Math.round(Number(f.bitrate) / 1e3)}kbps` : "";
        const sizeText = formatShortSize(f.contentLength);
        const label = isAudio ? `Audio · ${ext.toUpperCase()}${kbps ? ` (${kbps})` : ""}${sizeText ? ` · ${sizeText}` : ""}` : `${qLabel || "Video"} · ${ext.toUpperCase()}${isCombined ? " (Video+Audio)" : " (Video Only)"}${sizeText ? ` · ${sizeText}` : ""}`;
        return { isAudio, ext, label, height, fps, bitrate: Number(f.bitrate) || 0 };
      };
      const directCombined = formats.filter((f) => typeof f?.url === "string" && f.url.startsWith("https://")).sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0) || (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
      for (const f of directCombined) {
        if (seenUrls.has(f.url)) continue;
        seenUrls.add(f.url);
        const { ext, label, height, fps, bitrate } = parseFmtMeta(f, true);
        items.push({
          index: items.length,
          pk: `${vid}_f${f.itag || items.length}`,
          kind: "video",
          ext,
          label,
          itag: f.itag || 0,
          height,
          fps,
          bitrate,
          isCombined: true,
          url: f.url,
          thumb: bestThumb,
          takenAt: 0
        });
      }
      const directAdaptiveVideo = adaptive.filter((f) => typeof f?.url === "string" && f.url.startsWith("https://") && /^video\//i.test(String(f.mimeType || ""))).sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0) || (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
      for (const f of directAdaptiveVideo) {
        if (seenUrls.has(f.url)) continue;
        seenUrls.add(f.url);
        const { ext, label, height, fps, bitrate } = parseFmtMeta(f, false);
        items.push({
          index: items.length,
          pk: `${vid}_v${f.itag || items.length}`,
          kind: "video",
          ext,
          label,
          itag: f.itag || 0,
          height,
          fps,
          bitrate,
          isCombined: false,
          url: f.url,
          thumb: bestThumb,
          takenAt: 0
        });
      }
      const directAdaptiveAudio = adaptive.filter((f) => typeof f?.url === "string" && f.url.startsWith("https://") && /^audio\//i.test(String(f.mimeType || ""))).sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
      for (const f of directAdaptiveAudio.slice(0, 3)) {
        if (seenUrls.has(f.url)) continue;
        seenUrls.add(f.url);
        const { ext, label, bitrate } = parseFmtMeta(f, false);
        items.push({
          index: items.length,
          pk: `${vid}_a${f.itag || items.length}`,
          kind: "video",
          ext,
          label,
          itag: f.itag || 0,
          height: 0,
          fps: 0,
          bitrate,
          isAudio: true,
          url: f.url,
          thumb: bestThumb,
          takenAt: 0
        });
      }
      if (bestThumb) {
        items.push({
          index: items.length,
          pk: `${vid}_cover`,
          kind: "image",
          ext: "jpg",
          label: "Cover · MaxRes JPG",
          url: `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`,
          thumb: bestThumb,
          takenAt: 0
        });
      }
      if (items.length > 0) {
        out.push({
          id: vid,
          username: author,
          postType: vd.isLiveContent || vd.isLive ? "live" : "video",
          takenAt: 0,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractYouTubeRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  function mergeYouTubeRecords(records, vid) {
    const valid = (Array.isArray(records) ? records : []).filter((r) => r && Array.isArray(r.items) && r.items.length > 0);
    if (valid.length === 0) return null;
    const base = valid.find((r) => r.id === vid) || valid[0];
    const byKey = /* @__PURE__ */ new Map();
    let coverItem = null;
    for (const rec of valid) {
      for (const item of rec.items) {
        if (!item?.url) continue;
        if (item.kind === "image") {
          if (!coverItem) coverItem = { ...item };
          continue;
        }
        const key = item.isAudio ? `audio:${item.ext}:${item.itag || item.bitrate || item.url}` : `video:${item.height || 0}:${item.fps || 0}:${item.ext}:${item.isCombined ? "c" : "a"}`;
        const prev = byKey.get(key);
        if (!prev || (Number(item.bitrate) || 0) > (Number(prev.bitrate) || 0)) {
          byKey.set(key, { ...item });
        }
      }
    }
    const videos = [];
    const audios = [];
    for (const item of byKey.values()) {
      if (item.isAudio || item.ext === "m4a") audios.push(item);
      else videos.push(item);
    }
    videos.sort((a, b) => {
      const hd = (Number(b.height) || 0) - (Number(a.height) || 0);
      if (hd !== 0) return hd;
      if (Boolean(b.isCombined) !== Boolean(a.isCombined)) return b.isCombined ? 1 : -1;
      if (b.ext === "mp4" !== (a.ext === "mp4")) return b.ext === "mp4" ? 1 : -1;
      const fd = (Number(b.fps) || 0) - (Number(a.fps) || 0);
      if (fd !== 0) return fd;
      return (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
    });
    audios.sort((a, b) => {
      if (b.ext === "m4a" !== (a.ext === "m4a")) return b.ext === "m4a" ? 1 : -1;
      return (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
    });
    if (videos.length > 0) {
      const bestVid = videos.find((v) => v.ext === "mp4") || videos[0];
      bestVid.recommended = true;
    }
    const merged = [...videos, ...audios.slice(0, 3)];
    if (coverItem) merged.push(coverItem);
    const items = merged.map((it, idx) => ({ ...it, index: idx }));
    return {
      id: vid || base.id,
      username: base.username || "youtube_channel",
      postType: base.postType || "video",
      takenAt: base.takenAt || 0,
      items
    };
  }
  var youtubeAdapter = {
    id: "youtube",
    code: "YT",
    name: "YouTube",
    folderName: "YouTube",
    alwaysResolveMulti: true,
    preferInPageBlobFetch: true,
    hosts: ["youtube.com", "youtu.be"],
    apiPatterns: ["/youtubei/v1/player", "/youtubei/v1/browse", "/youtubei/v1/next"],
    keywords: ["streamingData", "backstagePostRenderer", "videoDetails", "postMultiImageRenderer"],
    cardSelector: "ytd-backstage-post-thread-renderer, ytd-reel-video-renderer, ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, #movie_player",
    extractRecordsFromJson: extractYouTubeRecordsFromJson,
    onNetworkUrl(rawUrl) {
      if (!rawUrl || !rawUrl.includes("googlevideo.com/videoplayback")) return;
      const parsed = cleanVideoPlaybackUrl(rawUrl);
      if (!parsed) return;
      capturedStreamsByItag.set(parsed.itag, parsed);
      if (capturedStreamsByItag.size > 40) {
        const oldest = capturedStreamsByItag.keys().next().value;
        if (oldest !== void 0) capturedStreamsByItag.delete(oldest);
      }
    },
    scanPageGlobals(ingestJson) {
      if (typeof window === "undefined" || typeof ingestJson !== "function") return;
      if (window.ytInitialPlayerResponse && typeof window.ytInitialPlayerResponse === "object" && !scannedGlobals.has(window.ytInitialPlayerResponse)) {
        scannedGlobals.add(window.ytInitialPlayerResponse);
        ingestJson(window.ytInitialPlayerResponse);
      }
      if (window.ytInitialData && typeof window.ytInitialData === "object" && !scannedGlobals.has(window.ytInitialData)) {
        scannedGlobals.add(window.ytInitialData);
        ingestJson(window.ytInitialData);
      }
    },
    parseRoute(pathname, search = "") {
      const p = String(pathname || "");
      const segs = p.split("/").filter(Boolean);
      const params = new URLSearchParams(String(search || ""));
      const qv = params.get("v") || "";
      if (segs[0] === "live" && segs[1]) {
        return { kind: "live", username: detectYouTubeChannelName(), itemId: segs[1] };
      }
      if (segs[0] === "shorts" && segs[1]) {
        return { kind: "post", username: detectYouTubeChannelName(), itemId: segs[1] };
      }
      if (segs[0] === "post" && segs[1]) {
        return { kind: "post", username: detectYouTubeChannelName(), itemId: segs[1] };
      }
      if (p.startsWith("/watch") && qv) {
        if (isLivePlayerActiveDom()) {
          return { kind: "live", username: detectYouTubeChannelName(), itemId: qv };
        }
        return { kind: "post", username: detectYouTubeChannelName(), itemId: qv };
      }
      if (segs[0]?.startsWith("@")) {
        if (segs[1] === "live") {
          return { kind: "live", username: segs[0], itemId: qv || segs[0] };
        }
        return { kind: "feed", username: segs[0], itemId: "" };
      }
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard(card) {
      if (!card) return "";
      const postLink = card.querySelector?.('a[href*="/post/"]');
      if (postLink) {
        const m = (postLink.getAttribute("href") || "").match(/\/post\/([A-Za-z0-9_-]+)/);
        if (m?.[1]) return m[1];
      }
      const shortLink = card.querySelector?.('a[href*="/shorts/"], a[href*="watch?v="]');
      if (shortLink) {
        const href = shortLink.getAttribute("href") || "";
        const sm = href.match(/\/shorts\/([A-Za-z0-9_-]{6,})/) || href.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
        if (sm?.[1]) return sm[1];
      }
      const attrId = card.getAttribute?.("data-video-id") || card.getAttribute?.("video-id") || card.querySelector?.("[data-video-id]")?.getAttribute("data-video-id");
      if (attrId && /^[A-Za-z0-9_-]{11}$/.test(attrId)) return attrId;
      const playerEl = card.id === "movie_player" ? card : card.querySelector?.("#movie_player");
      if (playerEl && typeof playerEl.getVideoData === "function") {
        const pid = playerEl.getVideoData()?.video_id;
        if (pid && /^[A-Za-z0-9_-]{11}$/.test(pid)) return pid;
      }
      if (typeof window !== "undefined" && (card.id === "movie_player" || card.matches?.("ytd-reel-video-renderer"))) {
        const p = window.location.pathname;
        const sm = p.match(/\/shorts\/([A-Za-z0-9_-]{6,})/) || window.location.search.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
        if (sm?.[1]) return sm[1];
      }
      const thumbImg = card.querySelector?.('img[src*="i.ytimg.com/vi/"]');
      if (thumbImg) {
        const tm = (thumbImg.getAttribute("src") || "").match(/\/vi\/([A-Za-z0-9_-]{11})\//);
        if (tm?.[1]) return tm[1];
      }
      return "";
    },
    extractUserFromCard(card) {
      if (!card) return detectYouTubeChannelName();
      const el = card.querySelector("#author-text span, ytd-channel-name a, #channel-name a");
      return (el?.textContent || "").trim() || detectYouTubeChannelName();
    },
    getButtonHost(card) {
      if (!card) return null;
      return card.querySelector("#content-attachment, #player-container, #body") || card;
    },
    extractDomFallback(card, itemId, username) {
      if (typeof document === "undefined") return null;
      const scope = card || document;
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      for (const img of scope.querySelectorAll("ytd-backstage-image-renderer img, #content-attachment img")) {
        const raw = img.currentSrc || img.src || "";
        const src = upgradeGoogleImageUrl(raw);
        if (!src || !/^https?:\/\//i.test(src) || seen.has(src)) continue;
        seen.add(src);
        items.push({ index: items.length, pk: `yt_img_${items.length + 1}`, kind: "image", url: src, thumb: raw, takenAt: 0 });
      }
      for (const v of scope.querySelectorAll("video")) {
        const src = v.currentSrc || v.src || "";
        if (!src || !/^https?:\/\//i.test(src) || seen.has(src)) continue;
        seen.add(src);
        items.push({ index: items.length, pk: itemId || `yt_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
      }
      if (items.length === 0 && itemId && /^[A-Za-z0-9_-]{11}$/.test(itemId)) {
        items.push({
          index: 0,
          pk: `${itemId}_cover`,
          kind: "image",
          url: `https://i.ytimg.com/vi/${itemId}/maxresdefault.jpg`,
          thumb: `https://i.ytimg.com/vi/${itemId}/hqdefault.jpg`,
          takenAt: 0
        });
      }
      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || detectYouTubeChannelName(),
        postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
        takenAt: 0,
        items
      };
    },
    async resolveOnDemand(itemId) {
      const vid = String(itemId || "").trim();
      if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return null;
      const collected = [];
      const formatMetaByItag = /* @__PURE__ */ new Map();
      const recordFormatMeta = (resp) => {
        const allFmts = [
          ...Array.isArray(resp?.streamingData?.formats) ? resp.streamingData.formats : [],
          ...Array.isArray(resp?.streamingData?.adaptiveFormats) ? resp.streamingData.adaptiveFormats : []
        ];
        for (const f of allFmts) {
          if (f?.itag) formatMetaByItag.set(Number(f.itag), f);
        }
      };
      const apiKey = typeof window !== "undefined" && window.ytcfg?.get?.("INNERTUBE_API_KEY") || "";
      const endpointWithKey = apiKey ? `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false` : "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
      const endpointPlain = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
      if (typeof document !== "undefined") {
        const player = document.getElementById("movie_player");
        const liveResp = typeof player?.getPlayerResponse === "function" ? player.getPlayerResponse() : null;
        if (liveResp?.videoDetails?.videoId === vid) {
          recordFormatMeta(liveResp);
          collected.push(...extractYouTubeRecordsFromJson(liveResp));
        }
        if (typeof window !== "undefined" && window.ytInitialPlayerResponse?.videoDetails?.videoId === vid) {
          recordFormatMeta(window.ytInitialPlayerResponse);
          collected.push(...extractYouTubeRecordsFromJson(window.ytInitialPlayerResponse));
        }
      }
      const fetchInnerTubeClient = async (clientContext, { useKey = false, credentials = "omit" } = {}) => {
        const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 5e3) : null;
        try {
          const res = await fetch(useKey ? endpointWithKey : endpointPlain, {
            method: "POST",
            credentials,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              videoId: vid,
              contentCheckOk: true,
              racyCheckOk: true,
              context: { client: clientContext }
            }),
            ...ctrl ? { signal: ctrl.signal } : {}
          });
          if (!res.ok) return [];
          const json = await res.json();
          recordFormatMeta(json);
          return extractYouTubeRecordsFromJson(json);
        } catch (err) {
          log6.debug(`YouTube InnerTube ${clientContext.clientName} skipped`, err);
          return [];
        } finally {
          if (timer) clearTimeout(timer);
        }
      };
      const fetchWatchHtml = async () => {
        const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 5e3) : null;
        try {
          const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(vid)}`, {
            credentials: "include",
            ...ctrl ? { signal: ctrl.signal } : {}
          });
          if (!res.ok) return [];
          const html = await res.text();
          const parsed = extractJsonObjectAfterMarker(html, "ytInitialPlayerResponse = ");
          if (parsed) {
            recordFormatMeta(parsed);
            return extractYouTubeRecordsFromJson(parsed);
          }
        } catch (err) {
          log6.debug("YouTube watch HTML resolve skipped", err);
        } finally {
          if (timer) clearTimeout(timer);
        }
        return [];
      };
      const vrClient = {
        clientName: "ANDROID_VR",
        clientVersion: "1.60.19",
        deviceMake: "Oculus",
        deviceModel: "Quest 3",
        androidSdkVersion: 32,
        osName: "Android",
        osVersion: "12L",
        hl: "en",
        gl: "US"
      };
      const mwebClient = {
        clientName: "MWEB",
        clientVersion: "2.20250101.00.00",
        hl: "en",
        gl: "US"
      };
      const settled = await Promise.allSettled([
        fetchInnerTubeClient(vrClient, { useKey: false, credentials: "omit" }),
        fetchInnerTubeClient(vrClient, { useKey: false, credentials: "include" }),
        fetchInnerTubeClient(mwebClient, { useKey: true, credentials: "omit" }),
        fetchWatchHtml()
      ]);
      for (const s of settled) {
        if (s.status === "fulfilled" && Array.isArray(s.value)) {
          collected.push(...s.value);
        }
      }
      if (capturedStreamsByItag.size > 0) {
        const liveItems = [];
        const bestThumb = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        for (const [itag, cap] of capturedStreamsByItag.entries()) {
          if (Date.now() - cap.ts > 6e5) continue;
          const fmt = formatMetaByItag.get(itag);
          const meta = ITAG_META[itag];
          if (!fmt && Date.now() - cap.ts > 9e4) continue;
          const mime = String(fmt?.mimeType || cap.mime || "").toLowerCase();
          const isAudio = meta?.isAudio ?? mime.startsWith("audio/");
          const ext = meta?.ext || (mime.includes("webm") ? "webm" : isAudio ? "m4a" : "mp4");
          const height = Number(fmt?.height || meta?.height || 0);
          const fps = Number(fmt?.fps || meta?.fps || 0);
          const bitrate = Number(fmt?.bitrate || 0);
          const isCombined = Boolean(meta?.isCombined);
          const qLabel = fmt?.qualityLabel || (height ? `${height}p${fps >= 50 ? fps : ""}` : "");
          const clen = Number(fmt?.contentLength || cap.clen || 0);
          const sizeStr = clen >= 1048576 ? ` · ${(clen / 1048576).toFixed(1)} MB` : "";
          const label = meta?.label ? `${meta.label}${sizeStr}` : isAudio ? `Audio · ${ext.toUpperCase()}${sizeStr}` : `${qLabel || "Video"} · ${ext.toUpperCase()}${isCombined ? " (Video+Audio)" : " (Video Only)"}${sizeStr}`;
          liveItems.push({
            index: liveItems.length,
            pk: `${vid}_live_${itag}`,
            kind: "video",
            ext,
            label,
            itag,
            height,
            fps,
            bitrate,
            isCombined,
            isAudio,
            url: cap.url,
            thumb: bestThumb,
            takenAt: 0
          });
        }
        if (liveItems.length > 0) {
          collected.push({
            id: vid,
            username: detectYouTubeChannelName(),
            postType: "video",
            takenAt: 0,
            items: liveItems
          });
        }
      }
      return mergeYouTubeRecords(collected, vid);
    }
  };

  // src/platforms/adapters/suno.js
  var SUNO_UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  function inferSunoAudioExt(url) {
    const m = String(url || "").match(/\.(mp3|wav|m4a|ogg|aac|flac|opus)(?:[?#]|$)/i);
    return m ? m[1].toLowerCase() : "mp3";
  }
  function extractSunoUuid(input) {
    const m = String(input || "").match(SUNO_UUID_RE);
    return m ? m[0].toLowerCase() : "";
  }
  function parseIsoSeconds(val) {
    if (!val) return 0;
    if (typeof val === "number" && Number.isFinite(val)) {
      return val > 1e12 ? Math.floor(val / 1e3) : Math.floor(val);
    }
    const ms = Date.parse(String(val));
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1e3) : 0;
  }
  function pickAudioUrlFromClip(obj) {
    if (!obj || typeof obj !== "object") return "";
    if (typeof obj.audio_url === "string" && obj.audio_url.startsWith("http")) return obj.audio_url;
    if (typeof obj.mp3_url === "string" && obj.mp3_url.startsWith("http")) return obj.mp3_url;
    if (typeof obj.stream_url === "string" && obj.stream_url.startsWith("http")) return obj.stream_url;
    if (obj.media_urls && typeof obj.media_urls === "object") {
      for (const k of ["mp3", "m4a", "wav", "opus", "aac", "audio"]) {
        const candidate = obj.media_urls[k];
        if (typeof candidate === "string" && candidate.startsWith("http")) return candidate;
        if (candidate?.url && typeof candidate.url === "string") return candidate.url;
      }
    }
    return "";
  }
  function extractSunoRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet(), seenIds = /* @__PURE__ */ new Set()) {
    if (!obj || typeof obj !== "object" || depth > 14 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        extractSunoRecordsFromJson(obj[i], out, depth + 1, seen, seenIds);
      }
      return out;
    }
    const clipObj = obj.clip && typeof obj.clip === "object" ? obj.clip : obj;
    const rawId = clipObj.id || clipObj.clip_id || obj.clip_id || "";
    const uuid = extractSunoUuid(rawId);
    const audioUrl = pickAudioUrlFromClip(clipObj) || (uuid ? `https://audiopipe.suno.ai/?item_id=${uuid}` : "");
    const videoUrl = typeof clipObj.video_url === "string" && clipObj.video_url.startsWith("http") ? clipObj.video_url : "";
    const thumbUrl = clipObj.image_large_url || clipObj.image_url || clipObj.avatar_image_url || "";
    if (uuid && (audioUrl || videoUrl) && !seenIds.has(uuid)) {
      seenIds.add(uuid);
      const title = String(clipObj.title || clipObj.metadata?.title || "").trim();
      const username = String(clipObj.handle || clipObj.display_name || clipObj.user?.handle || "suno_creator").trim();
      const takenAt = parseIsoSeconds(clipObj.created_at);
      const items = [];
      if (audioUrl) {
        const ext = inferSunoAudioExt(audioUrl);
        items.push({
          index: 0,
          pk: uuid,
          kind: "audio",
          ext,
          url: audioUrl,
          thumb: thumbUrl,
          label: title ? `${title} (${ext.toUpperCase()})` : `Audio (${ext.toUpperCase()})`,
          recommended: true,
          takenAt
        });
      }
      if (videoUrl) {
        items.push({
          index: items.length,
          pk: `${uuid}_vid`,
          kind: "video",
          ext: "mp4",
          url: videoUrl,
          thumb: thumbUrl,
          label: title ? `${title} (Video MP4)` : "Video + Cover (MP4)",
          takenAt
        });
      }
      if (thumbUrl && typeof thumbUrl === "string" && thumbUrl.startsWith("http")) {
        items.push({
          index: items.length,
          pk: `${uuid}_art`,
          kind: "image",
          ext: "jpg",
          url: thumbUrl,
          thumb: thumbUrl,
          label: title ? `${title} (Cover Art)` : "Cover Art",
          takenAt
        });
      }
      if (items.length > 0) {
        out.push({
          id: uuid,
          username,
          title,
          postType: "audio",
          takenAt,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") {
        extractSunoRecordsFromJson(val, out, depth + 1, seen, seenIds);
      }
    }
    return out;
  }
  function buildSunoAudioCandidates(item, fallbackId = "") {
    const urls = [];
    const add = (u) => {
      const clean = String(u || "").trim();
      if (clean.startsWith("http") && !urls.includes(clean)) urls.push(clean);
    };
    add(item?.url);
    const uuid = extractSunoUuid(item?.pk) || extractSunoUuid(item?.url) || extractSunoUuid(fallbackId);
    if (uuid) {
      add(`https://audiopipe.suno.ai/?item_id=${uuid}`);
      add(`https://cdn1.suno.ai/${uuid}.mp3`);
      add(`https://cdn2.suno.ai/${uuid}.mp3`);
    }
    return urls;
  }
  var sunoAdapter = {
    id: "suno",
    code: "SN",
    name: "Suno",
    folderName: "Suno",
    hosts: ["suno.com", "suno.ai", "app.suno.ai"],
    apiPatterns: [
      "/api/feed",
      "/api/clip",
      "/api/playlist",
      "/api/gen",
      "/api/project",
      "/api/search",
      "/api/discover",
      "studio-api",
      "cdn1.suno.ai",
      "cdn2.suno.ai",
      "audiopipe.suno.ai"
    ],
    keywords: ["audio_url", "suno.ai", "suno.com", "clip_id", "major_model_version", "display_name"],
    cardSelector: '[data-clip-id], [data-testid*="clip" i], [data-testid*="song" i], div[role="row"]',
    preferInPageBlobFetch: true,
    extractRecordsFromJson: extractSunoRecordsFromJson,
    parseRoute(pathname) {
      const song = String(pathname || "").match(/^\/song\/([0-9a-f-]{36})/i);
      if (song) return { kind: "post", username: "suno", itemId: song[1].toLowerCase() };
      const profile = String(pathname || "").match(/^\/@([A-Za-z0-9._-]+)/);
      if (profile) return { kind: "profile", username: profile[1], itemId: "" };
      const playlist = String(pathname || "").match(/^\/playlist\/([0-9a-f-]{36})/i);
      if (playlist) return { kind: "feed", username: "playlist", itemId: "" };
      return { kind: "feed", username: "suno", itemId: "" };
    },
    async resolveOnDemand(itemId) {
      const uuid = extractSunoUuid(itemId);
      if (!uuid) return null;
      const endpoints = [
        `https://studio-api.prod.suno.com/api/clip/${uuid}`,
        `https://studio-api.suno.ai/api/clip/${uuid}`
      ];
      for (const ep of endpoints) {
        try {
          const resp = await fetch(ep, { credentials: "include" });
          if (resp.ok) {
            const json = await resp.json();
            const recs = extractSunoRecordsFromJson(json);
            if (recs[0]) return recs[0];
          }
        } catch (_) {
        }
      }
      return {
        id: uuid,
        username: "suno_creator",
        postType: "audio",
        takenAt: 0,
        items: [{
          index: 0,
          pk: uuid,
          kind: "audio",
          ext: "mp3",
          url: `https://audiopipe.suno.ai/?item_id=${uuid}`,
          thumb: `https://cdn1.suno.ai/image_${uuid}.jpeg`,
          label: "Audio (MP3)",
          recommended: true,
          takenAt: 0
        }]
      };
    },
    extractIdFromCard(card) {
      if (!card) return "";
      const direct = card.getAttribute?.("data-clip-id");
      if (direct) return extractSunoUuid(direct);
      const link = card.querySelector?.('a[href*="/song/"]');
      if (link) return extractSunoUuid(link.getAttribute("href") || link.href);
      const audio = card.querySelector?.("audio[src]");
      if (audio) return extractSunoUuid(audio.currentSrc || audio.src);
      return "";
    },
    extractUserFromCard(card) {
      const el = card?.querySelector?.('a[href^="/@"]');
      return (el?.textContent || "").trim().replace(/^@+/, "") || "suno_creator";
    },
    extractDomFallback(scope, itemId = "", fallbackUser = "suno_creator") {
      const audios = Array.from((scope && scope !== document ? scope : document).querySelectorAll("audio"));
      const allAudios = audios.length ? audios : Array.from(document.querySelectorAll("audio"));
      allAudios.sort((a, b) => (a.paused ? 1 : 0) - (b.paused ? 1 : 0));
      for (const audio of allAudios) {
        const src = audio.currentSrc || audio.src || audio.querySelector("source")?.src || "";
        if (src && src.startsWith("http")) {
          const uuid2 = extractSunoUuid(src) || extractSunoUuid(itemId) || `suno_${Date.now()}`;
          const ext = inferSunoAudioExt(src);
          return {
            id: uuid2,
            username: fallbackUser || "suno_creator",
            postType: "audio",
            takenAt: Math.floor(Date.now() / 1e3),
            items: [{
              index: 0,
              pk: uuid2,
              kind: "audio",
              ext,
              url: src,
              thumb: extractSunoUuid(src) ? `https://cdn1.suno.ai/image_${extractSunoUuid(src)}.jpeg` : "",
              label: `Audio (${ext.toUpperCase()})`,
              recommended: true,
              takenAt: Math.floor(Date.now() / 1e3)
            }]
          };
        }
      }
      const uuid = extractSunoUuid(itemId);
      if (uuid) {
        return {
          id: uuid,
          username: fallbackUser || "suno_creator",
          postType: "audio",
          takenAt: 0,
          items: [{
            index: 0,
            pk: uuid,
            kind: "audio",
            ext: "mp3",
            url: `https://cdn1.suno.ai/${uuid}.mp3`,
            thumb: `https://cdn1.suno.ai/image_${uuid}.jpeg`,
            label: "Audio (MP3)",
            recommended: true,
            takenAt: 0
          }]
        };
      }
      return null;
    }
  };

  // src/platforms/registry.js
  var ALL_PLATFORM_ADAPTERS = [
    xAdapter,
    threadsAdapter,
    redditAdapter,
    pinterestAdapter,
    twitchAdapter,
    kickAdapter,
    aparatAdapter,
    telegramAdapter,
    rubikaAdapter,
    baleAdapter,
    eitaaAdapter,
    tinderAdapter,
    badooAdapter,
    trovoAdapter,
    bigoAdapter,
    rumbleAdapter,
    soopAdapter,
    chzzkAdapter,
    discordAdapter,
    steamAdapter,
    youtubeAdapter,
    sunoAdapter
  ];
  function resolveAdapterForHost(hostname) {
    const host = String(hostname || "").toLowerCase().replace(/^www\./, "");
    if (!host) return null;
    for (const adapter2 of ALL_PLATFORM_ADAPTERS) {
      if (adapter2.hosts.some((h) => host === h || host.endsWith(`.${h}`))) {
        return adapter2;
      }
    }
    return null;
  }

  // src/platforms/ui_entry.js
  var log7 = createLogger("platform-ui");
  var adapter = resolveAdapterForHost(window.location.hostname);
  if (adapter && !window.__sspPlatformUiInitialized) {
    let resolveItemCached = function(itemId, { preferMulti = false, forceResolve = false } = {}) {
      const timeoutMs = preferMulti || forceResolve ? 12e3 : 7e3;
      if (!itemId) return requestMain("PL_CMD_RESOLVE_ITEM", { itemId: "", preferMulti, forceResolve }, timeoutMs);
      if (!preferMulti && !forceResolve && inflightResolveById.has(itemId)) return inflightResolveById.get(itemId);
      const p = requestMain("PL_CMD_RESOLVE_ITEM", { itemId, preferMulti, forceResolve }, timeoutMs).then((res) => {
        const count = res?.ok ? res.data?.items?.length || 0 : 0;
        if (count > 0) pinSlideCountById.set(itemId, count);
        return res;
      }).finally(() => {
        inflightResolveById.delete(itemId);
      });
      inflightResolveById.set(itemId, p);
      return p;
    }, probeImageDimensions = function(url, timeoutMs = 4500) {
      return new Promise((resolve) => {
        if (!url) {
          resolve(null);
          return;
        }
        const probe = new Image();
        const timer = setTimeout(() => {
          probe.src = "";
          resolve(null);
        }, timeoutMs);
        probe.onload = () => {
          clearTimeout(timer);
          if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
            resolve({ width: probe.naturalWidth, height: probe.naturalHeight });
          } else {
            resolve(null);
          }
        };
        probe.onerror = () => {
          clearTimeout(timer);
          resolve(null);
        };
        probe.src = url;
      });
    }, sendBg = function(msg) {
      return new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage(msg, (resp) => {
            if (chrome.runtime.lastError) {
              resolve(null);
              return;
            }
            resolve(resp);
          });
        } catch (err) {
          log7.debug("sendBg skipped", err);
          resolve(null);
        }
      });
    }, loadPrefs = function() {
      return new Promise((resolve) => {
        chrome.storage.local.get(["userSettings"], (res) => {
          syncRuntimePrefs(res?.userSettings || {}, prefs);
          resolve(prefs);
        });
      });
    }, showToast = function(message, level = "info", actionText = "", actionCb = null) {
      showRichToast(message, level, actionText, actionCb);
    }, requestMain = function(type, payload = {}, timeoutMs = 7e3) {
      return new Promise((resolve) => {
        const requestId = `plreq_${Date.now()}_${reqSeq++}`;
        const timer = setTimeout(() => {
          pendingResolvers.delete(requestId);
          resolve(null);
        }, timeoutMs);
        pendingResolvers.set(requestId, (data) => {
          clearTimeout(timer);
          pendingResolvers.delete(requestId);
          resolve(data);
        });
        bridge.post(type, { ...payload, requestId });
      });
    }, buildTargetFolder = function(username) {
      return buildMediaTargetFolder({
        baseFolder: prefs.mediaFolder || "StreamStudio_Media",
        platformFolder: adapter.folderName,
        username,
        subfolderByUser: prefs.subfolderByUser
      });
    }, inferImageExt = function(url) {
      const m = String(url || "").match(/\.(png|webp|gif|jpeg|jpg)(?:[?#]|$)/i);
      if (!m) return "jpg";
      const raw = m[1].toLowerCase();
      return raw === "jpeg" ? "jpg" : raw;
    }, inferAudioExt = function(url) {
      const m = String(url || "").match(/\.(mp3|wav|m4a|ogg|aac|flac|opus)(?:[?#]|$)/i);
      return m ? m[1].toLowerCase() : "mp3";
    }, findBestVisibleCard = function() {
      if (!adapter.cardSelector) return null;
      const cards = Array.from(document.querySelectorAll(adapter.cardSelector));
      const vh = window.innerHeight || 800;
      let best = null;
      let bestScore = 0;
      for (const el of cards) {
        const r = el.getBoundingClientRect();
        if (r.width < 140 || r.height < 120) continue;
        const visibleH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
        if (visibleH > bestScore) {
          bestScore = visibleH;
          best = el;
        }
      }
      return best;
    }, initPlatformHoverOverlay = function() {
      if (!adapter.cardSelector) return;
      initCardHoverOverlay({
        selector: adapter.cardSelector,
        downloadSvg: DOWNLOAD_SVG2,
        stackSvg: STACK_SVG,
        getCardMeta: (card) => {
          if (!card.querySelector('video, audio, img, a[href*="/song/"], shreddit-player, shreddit-player-2, gallery-carousel')) return null;
          if (adapter.id === "suno" && card.querySelectorAll('a[href*="/song/"]').length > 2) return null;
          const itemId = adapter.extractIdFromCard(card);
          if (adapter.id === "suno") {
            if (!itemId && !card.querySelector("audio[src]")) return null;
            return {
              itemId,
              isMulti: false,
              placement: "bottom-right",
              singleLabel: "Save Audio",
              singleTitle: "Download this Suno track directly"
            };
          }
          if (adapter.id === "pinterest") {
            const pinImg = card.querySelector('img[src*="i.pinimg.com"]');
            const hasVideo = Boolean(card.querySelector("video"));
            const knownSlides = itemId ? pinSlideCountById.get(itemId) || 0 : 0;
            const closeupScope = card.closest?.('[data-test-id="closeup-container"]') || card;
            const domSlideTabs = closeupScope.querySelectorAll('[role="tablist"] [role="tab"], [data-test-id*="carousel" i] img[src*="i.pinimg.com"]').length;
            const isMulti = knownSlides > 1 || domSlideTabs > 1;
            const multiLabel = knownSlides > 1 ? `All Slides (${knownSlides})` : "All Slides";
            const isThumbFeed = Boolean(!hasVideo && pinImg?.src && !pinImg.src.includes("/originals/"));
            if (isThumbFeed) {
              return {
                itemId,
                isMulti,
                placement: "bottom-center",
                singleLabel: "Original HD",
                singleTitle: "Fetch & download full-size original from Pinterest",
                skipHoverBadge: true,
                onSingleHover: resolveOriginalHoverBadge,
                secondaryLabel: "Thumb",
                secondaryMode: "thumb",
                secondaryTitle: "Download visible thumbnail",
                multiLabel
              };
            }
            return {
              itemId,
              isMulti,
              placement: "bottom-left",
              singleLabel: "Save HD",
              multiLabel
            };
          }
          if (adapter.id === "youtube") {
            const isBackstage = card.matches?.("ytd-backstage-post-thread-renderer");
            if (!isBackstage) {
              const isShortsPlayer = Boolean(
                card.matches?.("ytd-reel-video-renderer") || card.closest?.("ytd-reel-video-renderer") || card.id === "movie_player" && window.location.pathname.startsWith("/shorts/")
              );
              const isWatchPlayer = Boolean(card.id === "movie_player" && !isShortsPlayer);
              return {
                itemId,
                isMulti: true,
                placement: "bottom-center",
                bottomOffset: isShortsPlayer ? 148 : isWatchPlayer ? 82 : 24,
                singleLabel: "Save HD",
                singleTitle: "Download best available video/cover",
                multiLabel: "Qualities"
              };
            }
          }
          const mediaCount = card.querySelectorAll('img[src*="pbs.twimg.com/media"], img[src*="i.redd.it"], img[src*="preview.redd.it"], gallery-carousel li, ytd-backstage-image-renderer').length;
          return {
            itemId,
            isMulti: mediaCount > 1,
            singleLabel: "Save HD",
            multiLabel: "All Slides"
          };
        },
        onAction: (card, itemId, mode, btn) => handleMediaSave(card, itemId, mode, btn)
      });
    }, syncFloatingBar = function() {
      const route = adapter.parseRoute(window.location.pathname, window.location.search);
      if (adapter.id === "pinterest" && route.kind === "post" && route.itemId && !pinSlideCountById.has(route.itemId)) {
        void resolveItemCached(route.itemId);
      }
      const recState = liveRecorder.getPublicState();
      const hasVid = Boolean(document.querySelector("video"));
      const sig = `${route.kind}:${route.itemId || route.username || ""}:${recState.state}:${hasVid ? "v1" : "v0"}`;
      const existing = document.getElementById("desivdoIgFloatingBar");
      if (existing && lastFloatingSignature === sig) {
        if (recState.state === "RECORDING" || recState.state === "PAUSED") {
          updateLiveVuMeter(recState);
        }
        return;
      }
      lastFloatingSignature = sig;
      existing?.remove();
      const bar = document.createElement("div");
      bar.id = "desivdoIgFloatingBar";
      if (recState.state === "SAVING") {
        bar.innerHTML = '<span style="color:#ffffff;font-size:12px;font-weight:600;padding:2px 8px;">Saving recording...</span>';
        document.body.appendChild(bar);
        return;
      }
      if (recState.state === "RECORDING" || recState.state === "PAUSED") {
        mountActiveRecBar(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
        document.body.appendChild(bar);
        attachFloatingBarEnhancements(bar, { allowMinimize: false, forceExpanded: true });
        return;
      }
      const brand = document.createElement("div");
      brand.className = "dig-float-brand";
      brand.innerHTML = DOWNLOAD_SVG2;
      bar.appendChild(brand);
      if (route.kind === "live") {
        const bRec = document.createElement("button");
        bRec.type = "button";
        bRec.className = "dig-pill-btn dig-pill-carousel";
        bRec.innerHTML = `<span class="dig-live-dot"></span><span>Record ${escapeHtml(adapter.name)} Live</span>`;
        bRec.addEventListener("click", (e) => {
          e.stopPropagation();
          liveRecorder.start();
        });
        bar.appendChild(bRec);
        const bTab = document.createElement("button");
        bTab.type = "button";
        bTab.className = "dig-pill-btn";
        bTab.innerHTML = "<span>Tab Capture</span>";
        bTab.addEventListener("click", (e) => {
          e.stopPropagation();
          liveRecorder.start({ useTabCapture: true });
        });
        bar.appendChild(bTab);
      } else {
        const bSave = document.createElement("button");
        bSave.type = "button";
        bSave.className = "dig-pill-btn";
        bSave.innerHTML = `${DOWNLOAD_SVG2}<span>Save ${escapeHtml(adapter.name)}</span>`;
        bSave.addEventListener("click", (e) => {
          e.stopPropagation();
          handleMediaSave(null, route.itemId, "single", bSave);
        });
        bar.appendChild(bSave);
        const bPick = document.createElement("button");
        bPick.type = "button";
        bPick.className = "dig-pill-btn dig-pill-carousel";
        bPick.innerHTML = `${STACK_SVG}<span>Pick Media</span>`;
        bPick.addEventListener("click", (e) => {
          e.stopPropagation();
          handleMediaSave(null, route.itemId, "picker", bPick);
        });
        bar.appendChild(bPick);
        if (document.querySelector("video")) {
          const bRec = document.createElement("button");
          bRec.type = "button";
          bRec.className = "dig-pill-btn";
          bRec.innerHTML = '<span class="dig-live-dot"></span><span>Record Stream</span>';
          bRec.addEventListener("click", (e) => {
            e.stopPropagation();
            liveRecorder.start();
          });
          bar.appendChild(bRec);
          const bTab = document.createElement("button");
          bTab.type = "button";
          bTab.className = "dig-pill-btn";
          bTab.innerHTML = "<span>Tab Capture</span>";
          bTab.addEventListener("click", (e) => {
            e.stopPropagation();
            liveRecorder.start({ useTabCapture: true });
          });
          bar.appendChild(bTab);
        }
      }
      appendVideoUtilityButtons(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
      document.body.appendChild(bar);
      attachFloatingBarEnhancements(bar, { allowMinimize: true, forceExpanded: false });
    }, mountSunoRowDownloadButtons = function() {
      if (adapter.id !== "suno") return;
      const links = document.querySelectorAll('a[href*="/song/"]');
      for (const link of links) {
        const uuid = extractSunoUuid(link.getAttribute("href") || link.href);
        if (!uuid) continue;
        let row = link.parentElement;
        let foundRow = null;
        for (let depth = 0; depth < 7 && row && row !== document.body; depth++) {
          const rect = row.getBoundingClientRect();
          if (rect.width >= 260 && rect.height >= 42 && rect.height <= 190) {
            const songLinks = Array.from(row.querySelectorAll('a[href*="/song/"]'));
            const uniqueIds = new Set(songLinks.map((a) => extractSunoUuid(a.getAttribute("href") || a.href)).filter(Boolean));
            if (uniqueIds.size === 1) {
              foundRow = row;
            } else if (uniqueIds.size > 1) {
              break;
            }
          }
          row = row.parentElement;
        }
        if (!foundRow || foundRow.querySelector(`[data-ssp-suno-dl-btn="${uuid}"]`)) continue;
        const songTitle = String(link.textContent || "").trim();
        const dlBtn = document.createElement("button");
        dlBtn.type = "button";
        dlBtn.className = "dig-suno-row-dl";
        dlBtn.dataset.sspSunoDlBtn = uuid;
        dlBtn.title = songTitle ? `Download ${songTitle} (MP3)` : "Download Suno MP3";
        dlBtn.innerHTML = `${DOWNLOAD_SVG2}<span>MP3</span>`;
        dlBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          void handleMediaSave(foundRow, uuid, "single", dlBtn);
        });
        const moreBtn = foundRow.querySelector('button[aria-label*="more" i], button[aria-haspopup="menu"]');
        if (moreBtn && moreBtn.parentElement) {
          moreBtn.parentElement.insertBefore(dlBtn, moreBtn);
        } else {
          foundRow.appendChild(dlBtn);
        }
      }
    };
    window.__sspPlatformUiInitialized = true;
    const bridge = createWindowBridge("SSP_PLATFORM_BRIDGE", "ISOLATED", "data-ssp-platform-nonce");
    const DOWNLOAD_SVG2 = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>';
    const STACK_SVG = '<svg viewBox="0 0 24 24"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9h-4v4h-2v-4H9V9h4V5h2v4h4v2z"/></svg>';
    let prefs = {
      mediaFolder: "StreamStudio_Media",
      subfolderByUser: true,
      videoFormat: "mp4",
      filenameTemplate: "",
      enableChatLogger: true,
      enableWatchlistAlerts: true,
      enableSnapAndCleanLink: true,
      safeBlurMode: false,
      barSkin: "flat"
    };
    let indexedCount = 0;
    let lastFloatingSignature = "";
    let reqSeq = 1;
    const pendingResolvers = /* @__PURE__ */ new Map();
    const origMetaCache = /* @__PURE__ */ new Map();
    const inflightResolveById = /* @__PURE__ */ new Map();
    const pinSlideCountById = /* @__PURE__ */ new Map();
    async function resolveOriginalHoverBadge(btn, card, itemId) {
      if (!btn || btn.disabled) return;
      const key = itemId || card?.querySelector('img[src*="i.pinimg.com"]')?.src || "";
      if (!key) return;
      const cached = origMetaCache.get(key);
      if (cached) {
        btn.dataset.resBadge = cached.badge;
        btn.title = cached.title;
        return;
      }
      if (btn.dataset.resLoading === key) return;
      btn.dataset.resLoading = key;
      btn.dataset.resBadge = "Loading...";
      try {
        const res = await resolveItemCached(itemId);
        const item = res?.ok ? res.data?.items?.[0] : null;
        let w = Number(item?.width) || 0;
        let h = Number(item?.height) || 0;
        let origUrl = item?.url || "";
        if ((!w || !h) && !origUrl) {
          const fb = adapter.extractDomFallback(card || document, itemId, "pinterest");
          origUrl = fb?.items?.[0]?.url || "";
        }
        if ((!w || !h) && origUrl && item?.kind !== "video") {
          const dims = await probeImageDimensions(origUrl);
          if (dims) {
            w = dims.width;
            h = dims.height;
          }
        }
        if (w > 0 && h > 0) {
          const info = {
            badge: `${Math.max(w, h)}px`,
            title: `Ready: ${w}x${h} Original`
          };
          origMetaCache.set(key, info);
          if (!btn.disabled && document.contains(btn)) {
            btn.dataset.resBadge = info.badge;
            btn.title = info.title;
          }
        } else if (!btn.disabled && document.contains(btn)) {
          delete btn.dataset.resBadge;
        }
      } catch (err) {
        log7.debug("Original hover resolve skipped", err);
        if (!btn.disabled && document.contains(btn)) delete btn.dataset.resBadge;
      } finally {
        if (btn.dataset.resLoading === key) delete btn.dataset.resLoading;
      }
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.userSettings?.newValue) return;
      syncRuntimePrefs(changes.userSettings.newValue, prefs);
      lastFloatingSignature = "";
      syncFloatingBar();
    });
    bridge.onMessage((type, payload) => {
      if (type === "PL_VAULT_UPDATED") {
        indexedCount = payload.count || indexedCount;
        return;
      }
      if (type === "PL_MEDIA_RESOLVED" && payload.requestId && pendingResolvers.has(payload.requestId)) {
        pendingResolvers.get(payload.requestId)(payload);
      }
    });
    const liveRecorder = createLiveStreamRecorder({
      platformCode: adapter.code,
      platformName: `${adapter.name} Live`,
      platformFolder: adapter.folderName,
      getPrefs: () => prefs,
      getUsername: () => adapter.parseRoute(window.location.pathname, window.location.search).username || adapter.extractUserFromCard(document.body),
      sendBg,
      onToast: showToast,
      onStateChange: () => {
        syncFloatingBar();
      }
    });
    async function downloadPlatformItem(item, meta) {
      const folder = buildTargetFolder(meta.username);
      const filename = buildDescriptiveFilename({
        platform: adapter.code,
        username: meta.username || adapter.id,
        contentType: meta.typeTag || "post",
        slideIndex: item.index || 0,
        totalSlides: meta.totalCount || 1,
        mediaKind: item.kind || "video",
        postedAt: item.takenAt || meta.postedAt || 0,
        code: meta.code || item.pk || "",
        ext: item.ext || (item.kind === "video" ? "mp4" : item.kind === "audio" ? inferAudioExt(item.url) : inferImageExt(item.url)),
        template: prefs.filenameTemplate
      });
      const tryBlobDownload = async (targetUrl = item.url, overrideFilename = filename) => {
        let fetchHost = "";
        try {
          fetchHost = new URL(targetUrl, window.location.href).hostname;
        } catch (err) {
          log7.debug("URL parse skipped", err);
        }
        const isCdn = /(^|\.)(pinimg\.com|googlevideo\.com|ytimg\.com|suno\.ai)$/i.test(fetchHost);
        const r = await fetch(targetUrl, { credentials: isCdn ? "omit" : "include" });
        if (!r.ok) return null;
        const ct = (r.headers.get("content-type") || "").toLowerCase();
        if (ct.includes("xml") || ct.includes("html") || ct.includes("text/plain") || ct.includes("json")) return null;
        const blob = await r.blob();
        if (!blob || blob.size < (item.kind === "audio" ? 4096 : 256)) return null;
        await sendBg({ type: "REGISTER_PENDING_DOWNLOAD_FOLDER", fileName: overrideFilename, folder });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = overrideFilename;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 35e3);
        sendBg({
          type: "RECORD_MEDIA_HISTORY",
          entry: {
            filename: overrideFilename,
            folder,
            platform: adapter.name,
            username: meta.username || adapter.id,
            kind: item.kind === "image" ? "photo" : item.kind === "audio" ? "audio" : "video",
            bytes: blob.size,
            sourceUrl: targetUrl
          }
        });
        return { ok: true, filename: overrideFilename, folder };
      };
      if (adapter.id === "pinterest" && item.kind === "image") {
        const candidates = [item.url];
        if (item.url.includes("i.pinimg.com/originals/") && /\.(jpg|jpeg)(?:[?#]|$)/i.test(item.url)) {
          candidates.push(item.url.replace(/\.(jpg|jpeg)((?:[?#]|$))/i, ".png$2"));
          candidates.push(item.url.replace(/\.(jpg|jpeg)((?:[?#]|$))/i, ".webp$2"));
        }
        if (item.thumb && !candidates.includes(item.thumb)) candidates.push(item.thumb);
        for (const cand of candidates) {
          try {
            const ext = inferImageExt(cand);
            const candName = filename.replace(/\.[a-z0-9]+$/i, `.${ext}`);
            const resBlob = await tryBlobDownload(cand, candName);
            if (resBlob) return resBlob;
          } catch (err) {
            log7.debug("Pinterest image probe failed", err);
          }
        }
      }
      if (adapter.id === "suno" && item.kind === "audio") {
        const sunoCandidates = buildSunoAudioCandidates(item, meta.code);
        for (const cand of sunoCandidates) {
          try {
            const candExt = inferAudioExt(cand);
            const candName = filename.replace(/\.[a-z0-9]+$/i, `.${candExt}`);
            const resBlob = await tryBlobDownload(cand, candName);
            if (resBlob) return resBlob;
          } catch (err) {
            log7.debug("Suno audio candidate failed", cand, err);
          }
        }
        return { ok: false, error: "Audio stream unavailable or still processing. Play the track once and try again.", filename, folder };
      }
      if (adapter.preferInPageBlobFetch || String(item.url).startsWith("blob:")) {
        try {
          const resBlob = await tryBlobDownload();
          if (resBlob) return resBlob;
        } catch (err) {
          log7.debug("In-page blob download fell back to downloads API", err);
        }
        if (/\.googlevideo\.com\//i.test(String(item.url || ""))) {
          return { ok: false, error: "YouTube blocked direct download for this stream. Try another quality or use Record Stream.", filename, folder };
        }
      }
      const res = await sendBg({ type: "DOWNLOAD_MEDIA_DIRECT", url: item.url, folder, filename });
      if (res?.success) return { ok: true, filename, folder };
      try {
        const resBlob = await tryBlobDownload();
        if (resBlob) return resBlob;
      } catch (err) {
        log7.warn("Fallback blob fetch failed", err);
      }
      if (!res && !chrome.runtime?.id) {
        return { ok: false, error: "Extension was reloaded. Refresh this page and try again.", filename, folder };
      }
      return { ok: false, error: res?.error || "Download failed", filename, folder };
    }
    async function handleMediaSave(cardEl, itemIdHint = "", actionMode = "single", btnEl = null) {
      const route = adapter.parseRoute(window.location.pathname, window.location.search);
      const targetCard = cardEl || (route.itemId ? null : findBestVisibleCard());
      const itemId = itemIdHint || (targetCard ? adapter.extractIdFromCard(targetCard) : "") || route.itemId || "";
      const fallbackUser = (targetCard ? adapter.extractUserFromCard(targetCard) : "") || route.username || adapter.id;
      const origHtml = btnEl ? btnEl.innerHTML : "";
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerText = "Loading...";
      }
      try {
        if (actionMode === "thumb" && targetCard) {
          const thumbImg = targetCard.querySelector('img[src*="i.pinimg.com"], img[src]');
          if (!thumbImg?.src) {
            showToast("No visible thumbnail found on this card.", "warn");
            return;
          }
          const dl2 = await downloadPlatformItem(
            { index: 0, pk: itemId || String(Date.now()), kind: "image", url: thumbImg.src, thumb: thumbImg.src, takenAt: 0 },
            { username: fallbackUser, typeTag: "thumb", code: itemId || "", postedAt: 0, totalCount: 1 }
          );
          if (dl2.ok) {
            showToast(`Saved thumbnail ${dl2.filename}`, "success", "Show File", () => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName: dl2.filename }));
          } else {
            showToast(`Thumbnail save failed: ${dl2.error || ""}`, "warn");
          }
          return;
        }
        if (actionMode === "picker" && adapter.alwaysResolveMulti) {
          const modal = openPickerModal({
            title: `${adapter.name}: ${fallbackUser}`,
            subtitle: "Scanning all available qualities...",
            username: fallbackUser,
            typeTag: "video",
            code: itemId,
            postedAt: 0,
            items: [],
            folderPreview: buildTargetFolder(fallbackUser),
            onDownloadItem: downloadPlatformItem,
            onToast: showToast,
            onShowFile: (fileName) => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName }),
            isLoading: true,
            loadingText: "Searching all available qualities for this video...",
            defaultSelectRecommended: true
          });
          if (adapter.id === "suno" && actionMode === "picker" && !itemId) {
            const allRes = await requestMain("PL_CMD_GET_ALL", {}, 5e3);
            const allRecs = Array.isArray(allRes?.data) ? allRes.data : [];
            const songItems = [];
            allRecs.forEach((r) => {
              const audioItem = r?.items?.find((it) => it.kind === "audio") || r?.items?.[0];
              if (audioItem?.url) {
                songItems.push({
                  ...audioItem,
                  index: songItems.length,
                  label: r.title || audioItem.label || `Track ${songItems.length + 1}`
                });
              }
            });
            if (songItems.length === 0) {
              const domRec = adapter.extractDomFallback(document, "", fallbackUser);
              if (domRec?.items?.length) songItems.push(...domRec.items);
            }
            if (songItems.length > 0) {
              openPickerModal({
                title: `Suno Library (${songItems.length} Tracks)`,
                subtitle: "Select tracks to download as MP3 or ZIP",
                username: fallbackUser,
                typeTag: "audio",
                code: "library",
                postedAt: 0,
                items: songItems,
                folderPreview: buildTargetFolder(fallbackUser),
                onDownloadItem: downloadPlatformItem,
                onToast: showToast,
                onShowFile: (fileName) => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName })
              });
              return;
            }
          }
          if (adapter.id === "suno" && actionMode === "single" && !itemId) {
            const playingAudio = Array.from(document.querySelectorAll("audio")).find((a) => !a.paused && (a.currentSrc || a.src));
            if (playingAudio) {
              const domPlaying = adapter.extractDomFallback(playingAudio.parentElement || document, "", fallbackUser);
              if (domPlaying?.items?.length) {
                const dlPlaying = await downloadPlatformItem(domPlaying.items[0], {
                  username: domPlaying.username || fallbackUser,
                  typeTag: "audio",
                  code: domPlaying.id,
                  postedAt: domPlaying.takenAt || 0,
                  totalCount: 1
                });
                if (dlPlaying.ok) {
                  showToast(`Saved ${dlPlaying.filename}`, "success", "Show File", () => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName: dlPlaying.filename }));
                  return;
                }
              }
            }
          }
          let rec2 = null;
          if (adapter.apiPatterns?.length > 0 || typeof adapter.resolveOnDemand === "function") {
            const res = await resolveItemCached(itemId, { preferMulti: true, forceResolve: true });
            if (res?.ok && res.data) rec2 = res.data;
          }
          if (!rec2?.items?.length) {
            rec2 = adapter.extractDomFallback(targetCard || document, itemId, fallbackUser);
          }
          const items = rec2?.items || [];
          const resolvedUser = rec2?.username || fallbackUser;
          const resolvedTag = items.length > 1 ? "carousel" : rec2?.postType || items[0]?.kind || "video";
          modal?.updateItems(items, {
            isLoading: false,
            subtitle: items.length > 0 ? `${items.length} available qualities & media` : "No qualities found",
            username: resolvedUser,
            code: rec2?.id || itemId,
            typeTag: resolvedTag
          });
          return;
        }
        if (adapter.id === "suno" && actionMode === "picker" && !itemId) {
          const allRes = await requestMain("PL_CMD_GET_ALL", {}, 5e3);
          const allRecs = Array.isArray(allRes?.data) ? allRes.data : [];
          const songItems = [];
          allRecs.forEach((r) => {
            const audioItem = r?.items?.find((it) => it.kind === "audio") || r?.items?.[0];
            if (audioItem?.url) {
              songItems.push({
                ...audioItem,
                index: songItems.length,
                label: r.title || audioItem.label || `Track ${songItems.length + 1}`
              });
            }
          });
          if (songItems.length === 0) {
            const domRec = adapter.extractDomFallback(document, "", fallbackUser);
            if (domRec?.items?.length) songItems.push(...domRec.items);
          }
          if (songItems.length > 0) {
            openPickerModal({
              title: `Suno Library (${songItems.length} Tracks)`,
              subtitle: "Select tracks to download as MP3 or ZIP",
              username: fallbackUser,
              typeTag: "audio",
              code: "library",
              postedAt: 0,
              items: songItems,
              folderPreview: buildTargetFolder(fallbackUser),
              onDownloadItem: downloadPlatformItem,
              onToast: showToast,
              onShowFile: (fileName) => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName })
            });
            return;
          }
        }
        if (adapter.id === "suno" && actionMode === "single" && !itemId) {
          const playingAudio = Array.from(document.querySelectorAll("audio")).find((a) => !a.paused && (a.currentSrc || a.src));
          if (playingAudio) {
            const domPlaying = adapter.extractDomFallback(playingAudio.parentElement || document, "", fallbackUser);
            if (domPlaying?.items?.length) {
              const dlPlaying = await downloadPlatformItem(domPlaying.items[0], {
                username: domPlaying.username || fallbackUser,
                typeTag: "audio",
                code: domPlaying.id,
                postedAt: domPlaying.takenAt || 0,
                totalCount: 1
              });
              if (dlPlaying.ok) {
                showToast(`Saved ${dlPlaying.filename}`, "success", "Show File", () => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName: dlPlaying.filename }));
                return;
              }
            }
          }
        }
        let rec = null;
        if (adapter.apiPatterns?.length > 0 || typeof adapter.resolveOnDemand === "function") {
          const res = await resolveItemCached(itemId, { preferMulti: actionMode === "picker" });
          if (res?.ok && res.data) rec = res.data;
        }
        if (!rec) {
          rec = adapter.extractDomFallback(targetCard || document, itemId, fallbackUser);
        } else if (actionMode === "picker" && rec.items?.length <= 1) {
          const domMulti = adapter.extractDomFallback(targetCard || document, itemId, fallbackUser);
          if (domMulti?.items?.length > 1) rec = domMulti;
        } else if (targetCard?.querySelector("video") && rec.items?.[0]?.kind === "image") {
          const domVid = adapter.extractDomFallback(targetCard, itemId, fallbackUser);
          if (domVid?.items?.[0]?.kind === "video") rec = domVid;
        }
        if (rec?.redgifsSlug && (!rec.items || rec.items.length === 0)) {
          const rg = await sendBg({ type: "RESOLVE_REDGIFS_MP4", slug: rec.redgifsSlug });
          if (rg?.success && rg.data?.url) {
            rec = {
              ...rec,
              username: rec.username && rec.username !== "reddit_user" ? rec.username : rg.data.username || "redgifs",
              takenAt: rec.takenAt || rg.data.takenAt || 0,
              postType: "video",
              items: [{
                index: 0,
                pk: rec.redgifsSlug,
                kind: "video",
                url: rg.data.url,
                thumb: rg.data.thumb || "",
                takenAt: rec.takenAt || rg.data.takenAt || 0
              }]
            };
          }
        }
        if (!rec?.items?.length) {
          showToast('No direct MP4/image found on this post. Click "Record Stream" to capture it cleanly.', "warn");
          return;
        }
        const typeTag = rec.items.length > 1 ? "carousel" : rec.postType || rec.items[0].kind || "post";
        if (actionMode === "picker" && (rec.items.length > 1 || adapter.id === "youtube")) {
          openPickerModal({
            title: `${adapter.name}: ${rec.username}`,
            subtitle: `${rec.items.length} media items`,
            username: rec.username,
            typeTag,
            code: rec.id,
            postedAt: rec.takenAt || 0,
            items: rec.items,
            folderPreview: buildTargetFolder(rec.username),
            onDownloadItem: downloadPlatformItem,
            onToast: showToast,
            onShowFile: (fileName) => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName }),
            defaultSelectRecommended: adapter.id === "youtube"
          });
          return;
        }
        const target = rec.items[0];
        const dl = await downloadPlatformItem(target, {
          username: rec.username,
          typeTag,
          code: rec.id,
          postedAt: target.takenAt || rec.takenAt || 0,
          totalCount: rec.items.length
        });
        if (dl.ok) {
          if (rec.items.length > 1) {
            showToast(`Saved slide 1/${rec.items.length}`, "success", `Pick Slides (${rec.items.length})`, () => openPickerModal({
              title: `${adapter.name}: ${rec.username}`,
              subtitle: `${rec.items.length} media items`,
              username: rec.username,
              typeTag,
              code: rec.id,
              postedAt: rec.takenAt || 0,
              items: rec.items,
              folderPreview: buildTargetFolder(rec.username),
              onDownloadItem: downloadPlatformItem,
              onToast: showToast,
              onShowFile: (fileName) => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName })
            }));
          } else {
            showToast(`Saved ${dl.filename}`, "success", "Show File", () => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName: dl.filename }));
          }
        } else {
          showToast(`Save failed: ${dl.error || ""}`, "warn");
        }
      } finally {
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.innerHTML = origHtml;
        }
      }
    }
    bindCommandPaletteShortcut(() => [
      { id: "rec", title: `Record ${adapter.name} Live / Stream`, subtitle: "Capture active video stream", shortcut: "REC", run: () => liveRecorder.start() },
      { id: "tab", title: "Tab Capture (Audio + Video)", subtitle: "Record full current browser tab", shortcut: "TAB", run: () => liveRecorder.start({ useTabCapture: true }) },
      { id: "snap", title: "Snap HD Video Frame", subtitle: "Save full-resolution PNG snapshot", shortcut: "PNG", run: () => liveRecorder.snapActiveFrame() },
      { id: "mark", title: "Mark Highlight Timestamp", subtitle: "Bookmark active live recording point", shortcut: "MARK", run: () => liveRecorder.markBookmark() },
      { id: "clean", title: "Copy Clean URL", subtitle: "Strip tracking query parameters", shortcut: "URL", run: () => navigator.clipboard?.writeText(stripTrackingParams(window.location.href)) },
      { id: "pick", title: "Open Media Picker", subtitle: "Select slides and export ZIP", shortcut: "ZIP", run: () => handleMediaSave(null, adapter.parseRoute(window.location.pathname, window.location.search).itemId, "picker") },
      { id: "mgr", title: "Open Live Studio Manager", subtitle: "View all active recordings", run: () => sendBg({ type: "OPEN_LIVE_MANAGER" }) }
    ]);
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      const recState = liveRecorder.getPublicState();
      if (message.type === "SSP_GET_PAGE_STATUS") {
        sendResponse({
          success: true,
          kind: "social",
          platform: adapter.name,
          route: adapter.parseRoute(window.location.pathname, window.location.search),
          postCount: indexedCount,
          storyTrayCount: 0,
          liveRecState: recState.state,
          prefs
        });
        return true;
      }
      if (message.type === "SSP_TRIGGER_SOCIAL_ACTION") {
        const route = adapter.parseRoute(window.location.pathname, window.location.search);
        if (message.mode === "live" || route.kind === "live") {
          if (recState.state === "IDLE") liveRecorder.start();
          else liveRecorder.stop("");
        } else {
          handleMediaSave(null, route.itemId, message.mode || "single");
        }
        sendResponse({ success: true });
        return true;
      }
      if (message.type === "REMOTE_STOP_LIVE_RECORDING" && (recState.state === "RECORDING" || recState.state === "PAUSED")) {
        if (!message.sessionId || message.sessionId === recState.sessionId) {
          liveRecorder.stop("Stopped from Studio Manager");
          sendResponse({ success: true });
          return true;
        }
      }
      if (message.type === "REMOTE_PAUSE_RESUME_LIVE_RECORDING" && (recState.state === "RECORDING" || recState.state === "PAUSED")) {
        if (!message.sessionId || message.sessionId === recState.sessionId) {
          liveRecorder.togglePause();
          sendResponse({ success: true });
          return true;
        }
      }
    });
    window.addEventListener("beforeunload", () => liveRecorder.handleBeforeUnload());
    window.addEventListener("pagehide", () => liveRecorder.handleBeforeUnload());
    let lastHref = window.location.href;
    async function init() {
      await loadPrefs();
      initPlatformHoverOverlay();
      syncFloatingBar();
      if (adapter.id === "suno") {
        mountSunoRowDownloadButtons();
        let sunoTimer = null;
        const obs = new MutationObserver(() => {
          if (sunoTimer) return;
          sunoTimer = setTimeout(() => {
            sunoTimer = null;
            mountSunoRowDownloadButtons();
          }, 350);
        });
        obs.observe(document.body, { childList: true, subtree: true });
      }
      window.addEventListener("popstate", () => {
        syncFloatingBar();
        mountSunoRowDownloadButtons();
      });
      window.addEventListener("yt-navigate-finish", () => syncFloatingBar());
      setInterval(() => {
        if (window.location.href !== lastHref) {
          lastHref = window.location.href;
          syncFloatingBar();
          mountSunoRowDownloadButtons();
        }
      }, 800);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
    else init();
  }
})();
