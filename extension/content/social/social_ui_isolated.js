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
  function initVideoPlayerScrubber({ isEnabled = () => true, onToast = null } = {}) {
    if (typeof document === "undefined" || document.body?.dataset?.sspVideoScrubberBound) return;
    if (document.body) document.body.dataset.sspVideoScrubberBound = "1";
    let bar = null;
    let activeVideo = null;
    let hideTimer = null;
    let dragging = false;
    const speeds = [1, 1.25, 1.5, 2];
    function ensureBar() {
      if (!bar || !document.body.contains(bar)) {
        bar = document.createElement("div");
        bar.id = "sspVideoControlBar";
        bar.innerHTML = `
        <div class="ssp-vc-row-top">
          <input type="range" class="ssp-vc-range" min="0" max="1000" value="0" aria-label="Video timeline" />
        </div>
        <div class="ssp-vc-row-bot">
          <div class="ssp-vc-group">
            <button type="button" class="ssp-vc-btn" data-vc="play" title="Play / Pause">&#9654;</button>
            <button type="button" class="ssp-vc-btn" data-vc="back" title="Back 5s">-5s</button>
            <button type="button" class="ssp-vc-btn" data-vc="fwd" title="Forward 5s">+5s</button>
            <span class="ssp-vc-time">00:00 / 00:00</span>
          </div>
          <div class="ssp-vc-group">
            <button type="button" class="ssp-vc-btn" data-vc="speed" title="Playback speed">1x</button>
            <button type="button" class="ssp-vc-btn" data-vc="mute" title="Mute / Unmute">&#128266;</button>
            <button type="button" class="ssp-vc-btn" data-vc="pip" title="Picture-in-Picture">PiP</button>
          </div>
        </div>
      `;
        const rangeEl = bar.querySelector(".ssp-vc-range");
        bar.addEventListener("pointerenter", () => clearTimeout(hideTimer));
        bar.addEventListener("pointerleave", () => scheduleHide());
        bar.querySelector('[data-vc="play"]')?.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!activeVideo) return;
          if (activeVideo.paused) {
            activeVideo.play().catch((err) => log4.debug("play skipped", err));
          } else {
            activeVideo.dataset.sspAllowPause = "1";
            activeVideo.pause();
            setTimeout(() => {
              if (activeVideo) delete activeVideo.dataset.sspAllowPause;
            }, 100);
          }
          syncUi();
        });
        bar.querySelector('[data-vc="back"]')?.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!activeVideo) return;
          activeVideo.currentTime = Math.max(0, (activeVideo.currentTime || 0) - 5);
          syncUi();
        });
        bar.querySelector('[data-vc="fwd"]')?.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!activeVideo) return;
          const dur = Number.isFinite(activeVideo.duration) ? activeVideo.duration : Infinity;
          activeVideo.currentTime = Math.min(dur, (activeVideo.currentTime || 0) + 5);
          syncUi();
        });
        bar.querySelector('[data-vc="speed"]')?.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!activeVideo) return;
          const idx = speeds.indexOf(activeVideo.playbackRate);
          activeVideo.playbackRate = speeds[(idx + 1) % speeds.length];
          syncUi();
        });
        bar.querySelector('[data-vc="mute"]')?.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!activeVideo) return;
          activeVideo.dataset.sspAllowMute = "1";
          activeVideo.muted = !activeVideo.muted;
          setTimeout(() => {
            if (activeVideo) delete activeVideo.dataset.sspAllowMute;
          }, 100);
          syncUi();
        });
        bar.querySelector('[data-vc="pip"]')?.addEventListener("click", (e) => {
          e.stopPropagation();
          void toggleVideoPiP(onToast);
        });
        rangeEl?.addEventListener("pointerdown", () => {
          dragging = true;
        });
        rangeEl?.addEventListener("pointerup", () => {
          dragging = false;
        });
        rangeEl?.addEventListener("input", () => {
          if (!activeVideo || !Number.isFinite(activeVideo.duration) || activeVideo.duration <= 0) return;
          activeVideo.currentTime = Number(rangeEl.value) / 1e3 * activeVideo.duration;
          syncUi();
        });
        document.body.appendChild(bar);
      }
      return bar;
    }
    function syncUi() {
      if (!bar || !activeVideo) return;
      const playBtn = bar.querySelector('[data-vc="play"]');
      const speedBtn = bar.querySelector('[data-vc="speed"]');
      const muteBtn = bar.querySelector('[data-vc="mute"]');
      const timeEl = bar.querySelector(".ssp-vc-time");
      const rangeEl = bar.querySelector(".ssp-vc-range");
      if (playBtn) playBtn.innerHTML = activeVideo.paused ? "&#9654;" : "&#10074;&#10074;";
      if (speedBtn) speedBtn.textContent = `${activeVideo.playbackRate || 1}x`;
      if (muteBtn) muteBtn.innerHTML = activeVideo.muted ? "&#128263;" : "&#128266;";
      const cur = Number.isFinite(activeVideo.currentTime) ? activeVideo.currentTime : 0;
      const dur = Number.isFinite(activeVideo.duration) && activeVideo.duration > 0 ? activeVideo.duration : 0;
      if (timeEl) timeEl.textContent = `${formatDuration(cur)} / ${formatDuration(dur)}`;
      if (rangeEl && !dragging) {
        rangeEl.value = dur > 0 ? String(Math.round(cur / dur * 1e3)) : "0";
      }
    }
    function positionBar() {
      if (!bar || !activeVideo || !document.contains(activeVideo)) {
        hideBar();
        return;
      }
      const r = activeVideo.getBoundingClientRect();
      if (r.width < 180 || r.height < 140 || r.bottom < 0 || r.top > (window.innerHeight || 800)) {
        hideBar();
        return;
      }
      const fullW = Math.max(180, Math.round(r.width - 20));
      bar.style.setProperty("width", `${fullW}px`, "important");
      bar.style.setProperty("max-width", `${fullW}px`, "important");
      const barW = Math.min(fullW, bar.offsetWidth || fullW);
      const barH = bar.offsetHeight || 56;
      const top = Math.max(8, Math.min((window.innerHeight || 800) - barH - 8, r.bottom - barH - 48));
      const left = Math.max(8, Math.min((window.innerWidth || 1280) - barW - 8, r.left + (r.width - barW) / 2));
      bar.style.setProperty("top", `${Math.round(top)}px`, "important");
      bar.style.setProperty("left", `${Math.round(left)}px`, "important");
    }
    function hideBar() {
      clearTimeout(hideTimer);
      if (bar) bar.classList.remove("visible");
      activeVideo = null;
    }
    function scheduleHide() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (bar && bar.matches(":hover")) return;
        hideBar();
      }, 380);
    }
    function bindVideo(v) {
      if (!v || v.dataset.sspVcBound) return;
      v.dataset.sspVcBound = "1";
      v.addEventListener("timeupdate", () => {
        if (activeVideo === v) syncUi();
      });
      v.addEventListener("play", () => {
        if (activeVideo === v) syncUi();
      });
      v.addEventListener("pause", () => {
        if (activeVideo === v) syncUi();
      });
      v.addEventListener("ratechange", () => {
        if (activeVideo === v) syncUi();
      });
      v.addEventListener("volumechange", () => {
        if (activeVideo === v) syncUi();
      });
    }
    function showForVideo(v) {
      if (!v || !isEnabled()) return;
      const r = v.getBoundingClientRect();
      if (r.width < 180 || r.height < 140) return;
      clearTimeout(hideTimer);
      activeVideo = v;
      bindVideo(v);
      const el = ensureBar();
      el.classList.add("visible");
      syncUi();
      positionBar();
    }
    function findVideoAtPoint(x, y) {
      const videos = Array.from(document.querySelectorAll("video")).filter((v) => {
        const r = v.getBoundingClientRect();
        return r.width >= 180 && r.height >= 140 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      });
      if (!videos.length) return null;
      videos.sort((a, b) => (a.paused ? 1 : 0) - (b.paused ? 1 : 0));
      return videos[0];
    }
    let lastCheck = 0;
    document.addEventListener("pointermove", (e) => {
      if (!isEnabled()) return;
      const now = Date.now();
      if (now - lastCheck < 90) return;
      lastCheck = now;
      if (bar && bar.matches(":hover")) {
        clearTimeout(hideTimer);
        return;
      }
      const vid = findVideoAtPoint(e.clientX, e.clientY);
      if (vid) {
        showForVideo(vid);
      } else if (activeVideo) {
        scheduleHide();
      }
    }, true);
    window.addEventListener("scroll", () => {
      if (activeVideo) positionBar();
    }, { passive: true, capture: true });
    window.addEventListener("resize", () => {
      if (activeVideo) positionBar();
    }, { passive: true });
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

  // src/social/media_extractor.js
  function parseSocialRoute(pathname) {
    const path = String(pathname || "/");
    const userLive = path.match(/^\/([^/]+)\/live(?:\/(\d+))?\/?$/);
    if (userLive && !["explore", "accounts", "direct", "stories", "reels", "p", "reel"].includes(userLive[1].toLowerCase())) {
      return { kind: "live", username: userLive[1], broadcastId: userLive[2] || "" };
    }
    const directLive = path.match(/^\/live(?:\/(\d+))?\/?$/);
    if (directLive) return { kind: "live", username: "live_stream", broadcastId: directLive[1] || "" };
    const hl = path.match(/^\/stories\/highlights\/(\d+)/);
    if (hl) return { kind: "highlight", highlightId: hl[1], storyId: "" };
    const st = path.match(/^\/stories\/([^/]+)(?:\/(\d+))?/);
    if (st && st[1] !== "highlights") return { kind: "story", username: st[1], storyId: st[2] || "" };
    const post = path.match(/^\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/);
    if (post) return { kind: "post", subType: post[1], shortcode: post[2] };
    if (path.startsWith("/reels")) return { kind: "reels_feed", shortcode: "" };
    return { kind: "feed", shortcode: "" };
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

  // src/social/ui_entry.js
  var log5 = createLogger("social-ui");
  if (!window.__sspSocialUiInitialized) {
    let resolvePostCached = function(shortcode, forceFull = false) {
      if (!shortcode) return Promise.resolve(null);
      if (!forceFull && igPostCache.has(shortcode)) return Promise.resolve({ ok: true, data: igPostCache.get(shortcode) });
      if (igInflightByCode.has(shortcode)) return igInflightByCode.get(shortcode);
      const p = requestMain("IG_CMD_RESOLVE_POST", { shortcode, forceFull }).then((res) => {
        if (res?.ok && res.data) {
          igPostCache.set(shortcode, res.data);
          hoverOverlayApi?.refreshActiveCard?.();
        }
        return res;
      }).finally(() => {
        igInflightByCode.delete(shortcode);
      });
      igInflightByCode.set(shortcode, p);
      return p;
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
          log5.debug("sendBg skipped", err);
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
    }, requestMain = function(type, payload = {}, timeoutMs = 8e3) {
      return new Promise((resolve) => {
        const requestId = `sspreq_${Date.now()}_${reqSeq++}`;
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
    }, showToast = function(message, level = "info", actionText = "", actionCb = null) {
      showRichToast(message, level, actionText, actionCb);
    }, buildTargetFolder = function(username) {
      return buildMediaTargetFolder({
        baseFolder: prefs.mediaFolder || "StreamStudio_Media",
        platformFolder: "Instagram",
        username,
        subfolderByUser: prefs.subfolderByUser
      });
    }, extractShortcode = function(container) {
      if (!container) return "";
      const ownHref = container.getAttribute?.("href") || container.closest?.('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]')?.getAttribute?.("href") || "";
      if (ownHref) {
        const m = ownHref.match(/\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/);
        if (m?.[2]) return m[2];
      }
      for (const a of container.querySelectorAll('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]')) {
        const m = (a.getAttribute("href") || "").match(/\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/);
        if (m?.[2]) return m[2];
      }
      return parseSocialRoute(window.location.pathname).shortcode || "";
    }, extractUsername = function(container) {
      if (!container) return "creator";
      for (const a of container.querySelectorAll('header a[href^="/"], a[role="link"][href^="/"]')) {
        const m = (a.getAttribute("href") || "").trim().match(/^\/([A-Za-z0-9._]{1,30})\/?$/);
        if (m && !["explore", "reels", "direct", "stories", "accounts", "p", "reel", "tv"].includes(m[1].toLowerCase())) return m[1];
      }
      return "creator";
    }, extractTimeFromDom = function(container) {
      const tEl = container?.querySelector("time[datetime]");
      if (!tEl) return 0;
      const ms = Date.parse(tEl.getAttribute("datetime") || "");
      return Number.isFinite(ms) ? Math.floor(ms / 1e3) : 0;
    }, detectVisibleSlideIndex = function(container, totalSlides) {
      if (!container || totalSlides <= 1) return 0;
      for (const dc of container.querySelectorAll('div[role="tablist"], div')) {
        if (dc.children.length === totalSlides && totalSlides >= 2 && totalSlides <= 20) {
          const children = Array.from(dc.children);
          if (children.every((ch) => {
            const r = ch.getBoundingClientRect();
            return r.width >= 3 && r.width <= 12 && r.height >= 3 && r.height <= 12;
          })) {
            const styles = children.map((ch) => window.getComputedStyle(ch).backgroundColor + "|" + window.getComputedStyle(ch).opacity);
            for (let i = 0; i < styles.length; i++) {
              if (styles.filter((_, j) => j !== i).every((x) => x !== styles[i])) return i;
            }
          }
        }
      }
      return 0;
    }, extractHighestSrcsetImage = function(container) {
      if (!container) return null;
      const imgs = Array.from(container.querySelectorAll("img")).filter((img) => {
        const r = img.getBoundingClientRect();
        return r.width >= 180 && r.height >= 180 && (img.src || img.srcset);
      });
      if (!imgs.length) {
        for (const el of container.querySelectorAll('[style*="background-image"]')) {
          const bg = el.style?.backgroundImage || "";
          const m = bg.match(/url\(["']?(https?:\/\/[^"')]+)["']?\)/i);
          if (m?.[1]) return m[1];
        }
        return null;
      }
      imgs.sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height);
      const bestImg = imgs[0];
      let bestUrl = bestImg.currentSrc || bestImg.src;
      if (bestImg.srcset) {
        let maxW = 0;
        bestImg.srcset.split(",").forEach((part) => {
          const [u, wStr] = part.trim().split(/\s+/);
          const w = parseInt((wStr || "").replace(/[^\d]/g, ""), 10) || 0;
          if (u?.startsWith("http") && w >= maxW) {
            maxW = w;
            bestUrl = u;
          }
        });
      }
      return bestUrl?.startsWith("http") ? bestUrl : null;
    }, looksLikeCarousel = function(container) {
      return Boolean(container && (container.querySelector('button[aria-label="Next"], button[aria-label="Go back"]') || container.querySelectorAll("ul > li img, ul > li video").length >= 2));
    }, openMediaPicker = function(opts) {
      openPickerModal({
        ...opts,
        folderPreview: buildTargetFolder(opts.username),
        onDownloadItem: downloadMediaItem,
        onToast: showToast,
        onShowFile: (fileName) => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName })
      });
    }, initSocialHoverOverlay = function() {
      hoverOverlayApi = initCardHoverOverlay({
        selector: 'article, div[role="dialog"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"], a[href*="/tv/"]',
        downloadSvg: DOWNLOAD_SVG2,
        stackSvg: STACK_SVG,
        getCardMeta: (container) => {
          if (container.tagName === "A" && container.closest('article, div[role="dialog"]')) return null;
          const hasVisual = container.querySelector('video, img, [style*="background-image"]') || (container.style?.backgroundImage || "").includes("http");
          if (!hasVisual) return null;
          const shortcode = extractShortcode(container);
          const hasGridBadge = Boolean(container.querySelector('svg[aria-label*="Clip" i], svg[aria-label*="Reel" i], svg[aria-label*="Video" i], svg[aria-label*="Carousel" i], a[href*="/reel/"]'));
          if (shortcode && !igPostCache.has(shortcode)) {
            void resolvePostCached(shortcode, hasGridBadge);
          }
          const cached = shortcode ? igPostCache.get(shortcode) : null;
          const knownSlides = cached?.items?.length || 0;
          const isCarousel = looksLikeCarousel(container) || knownSlides > 1;
          const multiLabel = knownSlides > 1 ? `All Slides (${knownSlides})` : "All Slides";
          const isGridTile = container.tagName === "A" || !container.closest('article, div[role="dialog"]');
          if (isGridTile && container.tagName === "A") {
            return {
              itemId: shortcode,
              isMulti: isCarousel,
              placement: "bottom-center",
              singleLabel: isCarousel ? "This Slide" : "Save HD",
              singleTitle: "Fetch & download full video/photo without opening",
              skipHoverBadge: true,
              onSingleHover: resolveIgHoverBadge,
              secondaryLabel: "Cover",
              secondaryMode: "thumb",
              secondaryTitle: "Download visible cover thumbnail",
              multiLabel
            };
          }
          return {
            itemId: shortcode,
            isMulti: isCarousel,
            placement: "bottom-center",
            singleLabel: isCarousel ? "This Slide" : "Save HD",
            multiLabel
          };
        },
        onAction: (card, itemId, mode, btn) => handlePostSave(card, itemId, mode, btn)
      });
    }, syncFloatingRouteBar = function() {
      const route = parseSocialRoute(window.location.pathname);
      const recState = liveRecorder.getPublicState();
      const hasVid = Boolean(document.querySelector("video"));
      const sig = `${route.kind}:${route.shortcode || route.username || route.highlightId || ""}:${recState.state}:${hasVid ? "v1" : "v0"}`;
      const existing = document.getElementById("desivdoIgFloatingBar");
      if (route.kind === "feed" && recState.state === "IDLE" && !document.pictureInPictureElement) {
        existing?.remove();
        lastFloatingSignature = "";
        return;
      }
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
      if (route.kind === "live" || recState.state !== "IDLE") {
        if (recState.state === "SAVING") {
          bar.innerHTML = '<span style="color:#ffffff;font-size:12px;font-weight:600;padding:2px 8px;">Saving live recording...</span>';
        } else if (recState.state === "RECORDING" || recState.state === "PAUSED") {
          mountActiveRecBar(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
        } else {
          const brand2 = document.createElement("div");
          brand2.className = "dig-float-brand";
          brand2.innerHTML = DOWNLOAD_SVG2;
          bar.appendChild(brand2);
          const bStart = document.createElement("button");
          bStart.type = "button";
          bStart.className = "dig-pill-btn dig-pill-carousel";
          bStart.innerHTML = `<span class="dig-live-dot"></span><span>Record Live (@${escapeHtml(route.username || "Live")})</span>`;
          bStart.addEventListener("click", (e) => {
            e.stopPropagation();
            liveRecorder.start();
          });
          bar.appendChild(bStart);
          const bTab = document.createElement("button");
          bTab.type = "button";
          bTab.className = "dig-pill-btn";
          bTab.innerHTML = "<span>Tab Capture</span>";
          bTab.title = "Capture current browser tab video + audio";
          bTab.addEventListener("click", (e) => {
            e.stopPropagation();
            liveRecorder.start({ useTabCapture: true });
          });
          bar.appendChild(bTab);
        }
        document.body.appendChild(bar);
        attachFloatingBarEnhancements(bar, { allowMinimize: recState.state === "IDLE", forceExpanded: recState.state !== "IDLE" });
        return;
      }
      const brand = document.createElement("div");
      brand.className = "dig-float-brand";
      brand.innerHTML = DOWNLOAD_SVG2;
      bar.appendChild(brand);
      if (route.kind === "story" || route.kind === "highlight") {
        const b1 = document.createElement("button");
        b1.type = "button";
        b1.className = "dig-pill-btn";
        b1.innerHTML = `${DOWNLOAD_SVG2}<span>Save Story</span>`;
        b1.addEventListener("click", (e) => {
          e.stopPropagation();
          handleStorySave("single", b1);
        });
        bar.appendChild(b1);
        const b2 = document.createElement("button");
        b2.type = "button";
        b2.className = "dig-pill-btn dig-pill-carousel";
        b2.innerHTML = `${STACK_SVG}<span>All Stories</span>`;
        b2.addEventListener("click", (e) => {
          e.stopPropagation();
          handleStorySave("picker", b2);
        });
        bar.appendChild(b2);
      } else if (route.kind === "post" || route.kind === "reels_feed") {
        const isReel = route.subType === "reel" || route.subType === "reels" || route.kind === "reels_feed";
        const b1 = document.createElement("button");
        b1.type = "button";
        b1.className = "dig-pill-btn";
        b1.innerHTML = `${DOWNLOAD_SVG2}<span>${isReel ? "Save Reel HD" : "Save Post"}</span>`;
        b1.addEventListener("click", (e) => {
          e.stopPropagation();
          handlePostSave(document.querySelector('div[role="dialog"] article, article, main'), parseSocialRoute(window.location.pathname).shortcode, "single", b1);
        });
        bar.appendChild(b1);
        if (!isReel) {
          const b2 = document.createElement("button");
          b2.type = "button";
          b2.className = "dig-pill-btn dig-pill-carousel";
          b2.innerHTML = `${STACK_SVG}<span>Pick Slides</span>`;
          b2.addEventListener("click", (e) => {
            e.stopPropagation();
            handlePostSave(document.querySelector('div[role="dialog"] article, article, main'), parseSocialRoute(window.location.pathname).shortcode, "picker", b2);
          });
          bar.appendChild(b2);
        }
      }
      appendVideoUtilityButtons(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
      document.body.appendChild(bar);
      attachFloatingBarEnhancements(bar, { allowMinimize: true, forceExpanded: false });
    }, handleCurrentRouteAction = function(mode = "single") {
      const route = parseSocialRoute(window.location.pathname);
      const recState = liveRecorder.getPublicState();
      if (route.kind === "live") {
        if (recState.state === "IDLE") liveRecorder.start();
        else liveRecorder.stop("");
        return;
      }
      if (route.kind === "story" || route.kind === "highlight") {
        handleStorySave(mode);
        return;
      }
      if (route.kind === "post" && route.shortcode) {
        handlePostSave(document.querySelector('div[role="dialog"] article, article, main'), route.shortcode, mode);
        return;
      }
      showToast('Click "Save HD" on any post, reel, story, or live stream.', "info");
    };
    window.__sspSocialUiInitialized = true;
    const bridge = createWindowBridge("SSP_SOCIAL_BRIDGE", "ISOLATED", "data-ssp-social-nonce");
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
    let vaultCounts = { postCount: 0, storyTrayCount: 0 };
    const pendingResolvers = /* @__PURE__ */ new Map();
    const igPostCache = /* @__PURE__ */ new Map();
    const igInflightByCode = /* @__PURE__ */ new Map();
    let hoverOverlayApi = null;
    let reqSeq = 1;
    let lastFloatingSignature = "";
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.userSettings?.newValue) return;
      syncRuntimePrefs(changes.userSettings.newValue, prefs);
      lastFloatingSignature = "";
      syncFloatingRouteBar();
    });
    bridge.onMessage((type, payload) => {
      if (type === "IG_VAULT_UPDATED") {
        vaultCounts.postCount = payload.postCount || vaultCounts.postCount;
        vaultCounts.storyTrayCount = payload.storyTrayCount || vaultCounts.storyTrayCount;
        return;
      }
      if ((type === "IG_MEDIA_RESOLVED" || type === "IG_VAULT_SNAPSHOT") && payload.requestId && pendingResolvers.has(payload.requestId)) {
        pendingResolvers.get(payload.requestId)(payload);
      }
    });
    async function downloadMediaItem(item, meta) {
      const folder = buildTargetFolder(meta.username);
      const filename = buildDescriptiveFilename({
        platform: "IG",
        username: meta.username || "creator",
        contentType: meta.typeTag || "post",
        slideIndex: item.index || 0,
        totalSlides: meta.totalCount || 1,
        mediaKind: item.kind || "video",
        postedAt: item.takenAt || meta.postedAt || 0,
        code: meta.code || item.pk || "",
        ext: item.kind === "video" ? "mp4" : "jpg",
        template: prefs.filenameTemplate
      });
      const res = await sendBg({ type: "DOWNLOAD_MEDIA_DIRECT", url: item.url, folder, filename });
      if (res?.success) return { ok: true, filename, folder };
      try {
        const r = await fetch(item.url);
        if (r.ok) {
          const blob = await r.blob();
          await sendBg({ type: "REGISTER_PENDING_DOWNLOAD_FOLDER", fileName: filename, folder });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = filename;
          a.style.display = "none";
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 3e4);
          return { ok: true, filename, folder };
        }
      } catch (err) {
        log5.warn("Blob download fallback failed", err);
      }
      return { ok: false, error: res?.error || "Download failed", filename, folder };
    }
    async function handlePostSave(container, shortcodeHint, actionMode = "single", btnEl = null) {
      const shortcode = shortcodeHint || extractShortcode(container);
      const fallbackUser = extractUsername(container);
      const domTime = extractTimeFromDom(container);
      const origHtml = btnEl ? btnEl.innerHTML : "";
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerText = "Loading...";
      }
      try {
        if (actionMode === "thumb" && container) {
          const thumbUrl = extractHighestSrcsetImage(container) || container.querySelector("img")?.src || "";
          if (!thumbUrl) {
            showToast("No visible cover image found on this card.", "warn");
            return;
          }
          const dl2 = await downloadMediaItem(
            { index: 0, pk: shortcode || String(Date.now()), kind: "image", url: thumbUrl, thumb: thumbUrl, takenAt: domTime },
            { username: fallbackUser, typeTag: "cover", code: shortcode || String(Date.now()), postedAt: domTime, totalCount: 1 }
          );
          if (dl2.ok) {
            showToast(`Saved cover ${dl2.filename}`, "success", "Show File", () => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName: dl2.filename }));
          } else {
            showToast(`Cover save failed: ${dl2.error || ""}`, "warn");
          }
          return;
        }
        let postRec = null;
        if (shortcode) {
          const res = await resolvePostCached(shortcode);
          if (res?.ok && res.data) postRec = res.data;
        }
        if (!postRec && container) {
          const imgUrl = extractHighestSrcsetImage(container);
          if (imgUrl) {
            postRec = {
              shortcode: shortcode || String(Date.now()),
              username: fallbackUser,
              postType: "photo",
              takenAt: domTime,
              items: [{ index: 0, pk: String(Date.now()), kind: "image", url: imgUrl, thumb: imgUrl, takenAt: domTime }]
            };
          }
        }
        if (!postRec?.items?.length) {
          showToast("Could not resolve HD source yet. Open the post briefly and try again.", "warn");
          return;
        }
        const route = parseSocialRoute(window.location.pathname);
        const isReel = postRec.postType === "reel" || route.subType === "reel" || route.subType === "reels" || route.kind === "reels_feed";
        const resolvedType = postRec.items.length > 1 ? "carousel" : isReel ? "reel" : postRec.postType || "post";
        const postedAt = postRec.takenAt || domTime || 0;
        if (actionMode === "picker" && postRec.items.length > 1) {
          openMediaPicker({
            title: `Carousel Slides: @${postRec.username}`,
            subtitle: `${postRec.items.length} slides (${postRec.items.filter((i) => i.kind === "video").length} videos, ${postRec.items.filter((i) => i.kind === "image").length} photos)`,
            username: postRec.username,
            typeTag: "carousel",
            code: postRec.shortcode || postRec.pk,
            postedAt,
            items: postRec.items
          });
          return;
        }
        const idx = postRec.items.length > 1 ? detectVisibleSlideIndex(container, postRec.items.length) : 0;
        const target = postRec.items[idx] || postRec.items[0];
        const dl = await downloadMediaItem(target, {
          username: postRec.username,
          typeTag: resolvedType,
          code: postRec.shortcode || postRec.pk,
          postedAt: target.takenAt || postedAt,
          totalCount: postRec.items.length
        });
        if (dl.ok) {
          if (postRec.items.length > 1) {
            showToast(`Saved slide ${idx + 1}/${postRec.items.length} to ${dl.folder}`, "success", `Pick Slides (${postRec.items.length})`, () => openMediaPicker({
              title: `Carousel Slides: @${postRec.username}`,
              subtitle: `${postRec.items.length} slides`,
              username: postRec.username,
              typeTag: "carousel",
              code: postRec.shortcode || postRec.pk,
              postedAt,
              items: postRec.items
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
    async function handleStorySave(actionMode = "single", btnEl = null) {
      const route = parseSocialRoute(window.location.pathname);
      if (route.kind !== "story" && route.kind !== "highlight") return;
      const origHtml = btnEl ? btnEl.innerHTML : "";
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerText = "Loading...";
      }
      try {
        const res = await requestMain("IG_CMD_RESOLVE_STORY", { username: route.username || "", storyId: route.storyId || "", highlightId: route.highlightId || "" });
        const tray = res?.data?.tray;
        if (!tray?.items?.length) {
          showToast("Story data still loading. Please wait a second and try again.", "warn");
          return;
        }
        const typeTag = tray.isHighlight ? "highlight" : "story";
        if (actionMode === "picker") {
          openMediaPicker({
            title: tray.isHighlight ? `Highlight "${tray.title}" (@${tray.username})` : `Stories: @${tray.username}`,
            subtitle: `${tray.items.length} items (${tray.items.filter((i) => i.kind === "video").length} videos, ${tray.items.filter((i) => i.kind === "image").length} photos)`,
            username: tray.username,
            typeTag,
            code: tray.highlightId || tray.username,
            postedAt: tray.items[0]?.takenAt || 0,
            items: tray.items
          });
          return;
        }
        const activeIdx = route.storyId ? Math.max(0, tray.items.findIndex((it) => it.pk === route.storyId)) : 0;
        const activeItem = { ...tray.items[activeIdx], index: activeIdx };
        const dl = await downloadMediaItem(activeItem, {
          username: tray.username,
          typeTag,
          code: activeItem.pk || route.storyId || String(Date.now()),
          postedAt: activeItem.takenAt || 0,
          totalCount: tray.items.length
        });
        if (dl.ok) showToast(`Saved ${dl.filename}`, "success", "Show File", () => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName: dl.filename }));
      } finally {
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.innerHTML = origHtml;
        }
      }
    }
    const liveRecorder = createLiveStreamRecorder({
      platformCode: "IG",
      platformName: "Instagram Live",
      platformFolder: "Instagram",
      getPrefs: () => prefs,
      getUsername: () => parseSocialRoute(window.location.pathname).username || extractUsername(document.body) || "live_stream",
      sendBg,
      onToast: showToast,
      onStateChange: () => {
        syncFloatingRouteBar();
      }
    });
    async function resolveIgHoverBadge(btn, container, shortcode) {
      if (!btn || btn.disabled || !shortcode) return;
      const applyMeta = (rec) => {
        if (!rec?.items?.length || btn.disabled || !document.contains(btn)) return;
        if (rec.items.length > 1) {
          btn.dataset.resBadge = `Carousel (${rec.items.length})`;
          btn.title = `Ready: ${rec.items.length} slides`;
        } else {
          const it = rec.items[0];
          btn.dataset.resBadge = it.kind === "video" ? "Video HD" : "Photo HD";
          btn.title = `Ready: ${it.kind === "video" ? "HD Video" : "HD Photo"}`;
        }
      };
      const cached = igPostCache.get(shortcode);
      if (cached) {
        applyMeta(cached);
        return;
      }
      btn.dataset.resBadge = "Loading...";
      try {
        const res = await resolvePostCached(shortcode);
        if (res?.ok && res.data) {
          applyMeta(res.data);
        } else if (!btn.disabled && document.contains(btn)) {
          delete btn.dataset.resBadge;
        }
      } catch (err) {
        log5.debug("IG hover preload skipped", err);
        if (!btn.disabled && document.contains(btn)) delete btn.dataset.resBadge;
      }
    }
    bindCommandPaletteShortcut(() => [
      { id: "save", title: "Save Current Instagram Post / Story", subtitle: "Download HD media", shortcut: "DL", run: () => handleCurrentRouteAction("single") },
      { id: "pick", title: "Pick Slides & Export ZIP", subtitle: "Choose carousel or story slides", shortcut: "ZIP", run: () => handleCurrentRouteAction("picker") },
      { id: "rec", title: "Record Live Stream", subtitle: "Capture active Instagram Live", shortcut: "REC", run: () => liveRecorder.start() },
      { id: "snap", title: "Snap HD Video Frame", subtitle: "Capture raw video PNG frame", shortcut: "PNG", run: () => liveRecorder.snapActiveFrame() }
    ]);
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      const recState = liveRecorder.getPublicState();
      if (message.type === "SSP_GET_PAGE_STATUS") {
        sendResponse({ success: true, kind: "social", platform: "Instagram", route: parseSocialRoute(window.location.pathname), postCount: vaultCounts.postCount, storyTrayCount: vaultCounts.storyTrayCount, liveRecState: recState.state, prefs });
        return true;
      }
      if (message.type === "SSP_TRIGGER_SOCIAL_ACTION") {
        handleCurrentRouteAction(message.mode || "single");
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
          sendResponse({ success: true, status: recState.state });
          return true;
        }
      }
    });
    window.addEventListener("beforeunload", () => liveRecorder.handleBeforeUnload());
    window.addEventListener("pagehide", () => liveRecorder.handleBeforeUnload());
    let lastHref = window.location.href;
    async function init() {
      await loadPrefs();
      initSocialHoverOverlay();
      initVideoPlayerScrubber({ isEnabled: () => parseSocialRoute(window.location.pathname).kind !== "live", onToast: showToast });
      syncFloatingRouteBar();
      window.addEventListener("popstate", () => syncFloatingRouteBar());
      setInterval(() => {
        if (window.location.href !== lastHref) {
          lastHref = window.location.href;
          syncFloatingRouteBar();
        }
      }, 800);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
    else init();
  }
})();
