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
  function extFromMime(mime, fallbackExt = "webm") {
    const m = String(mime || "").toLowerCase();
    if (m.includes("mp4")) return "mp4";
    if (m.includes("matroska") || m.includes("mkv")) return "mkv";
    if (m.includes("webm")) return "webm";
    return fallbackExt;
  }
  function formatMiniTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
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
  function sanitizeFilename(str, fallback = "Session", maxLen = 48) {
    const cleaned = String(str ?? "").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/\.{2,}/g, "_").replace(/\s+/g, "_").replace(/_+/g, "_").replace(/^[._]+|[._]+$/g, "").slice(0, maxLen);
    return cleaned || fallback;
  }

  // src/session/webrtc_tap.js
  var log2 = createLogger("webrtc-tap");
  function createWebRtcTap(onStatusChange) {
    const peerConnections = /* @__PURE__ */ new Set();
    const remoteVideoTracks = /* @__PURE__ */ new Map();
    const remoteAudioTracks = /* @__PURE__ */ new Map();
    const localVideoTracks = /* @__PURE__ */ new Map();
    const localAudioTracks = /* @__PURE__ */ new Map();
    function registerTrack(map, track) {
      if (!track || track.readyState === "ended") return;
      map.set(track.id, track);
      track.addEventListener("ended", () => {
        map.delete(track.id);
        onStatusChange();
      }, { once: true });
      onStatusChange();
    }
    function pruneEnded(map) {
      for (const [id, t] of map.entries()) {
        if (!t || t.readyState === "ended") map.delete(id);
      }
    }
    function installPeerConnectionTap() {
      try {
        const NativePC = window.RTCPeerConnection || window.webkitRTCPeerConnection;
        if (!NativePC) return;
        const WrappedPC = function(...args) {
          const pc = new NativePC(...args);
          try {
            peerConnections.add(pc);
            pc.addEventListener("track", (ev) => {
              const t = ev.track;
              if (t?.kind === "video") registerTrack(remoteVideoTracks, t);
              if (t?.kind === "audio") registerTrack(remoteAudioTracks, t);
            });
            pc.addEventListener("connectionstatechange", () => {
              if (pc.connectionState === "closed") {
                peerConnections.delete(pc);
                onStatusChange();
              }
            });
            const origAddTrack = pc.addTrack.bind(pc);
            pc.addTrack = function(track, ...streams) {
              if (track?.kind === "video") registerTrack(localVideoTracks, track);
              if (track?.kind === "audio") registerTrack(localAudioTracks, track);
              return origAddTrack(track, ...streams);
            };
          } catch (err) {
            log2.debug("PC hook attach notice", err);
          }
          return pc;
        };
        WrappedPC.prototype = NativePC.prototype;
        Object.setPrototypeOf(WrappedPC, NativePC);
        window.RTCPeerConnection = WrappedPC;
        if (window.webkitRTCPeerConnection) window.webkitRTCPeerConnection = WrappedPC;
      } catch (err) {
        log2.warn("RTCPeerConnection tap unavailable", err);
      }
    }
    function installGetUserMediaTap() {
      try {
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") return;
        const origGUM = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async function(constraints) {
          const stream = await origGUM(constraints);
          if (stream && !stream.__sspInternalHelper) {
            stream.getVideoTracks().forEach((t) => registerTrack(localVideoTracks, t));
            stream.getAudioTracks().forEach((t) => registerTrack(localAudioTracks, t));
          }
          return stream;
        };
      } catch (err) {
        log2.warn("getUserMedia tap unavailable", err);
      }
    }
    function isLocalTrack(track, videoEl) {
      if (!track) return false;
      if (localVideoTracks.has(track.id) || localAudioTracks.has(track.id)) return true;
      if (remoteVideoTracks.has(track.id) || remoteAudioTracks.has(track.id)) return false;
      try {
        const s = typeof track.getSettings === "function" ? track.getSettings() : {};
        if (s.deviceId && s.deviceId !== "default") return true;
        if (s.facingMode) return true;
      } catch (err) {
        log2.debug("Track settings read skipped", err);
      }
      if (videoEl) {
        try {
          const tf = window.getComputedStyle(videoEl).transform || "";
          if (tf.startsWith("matrix(-1") || tf.includes("scaleX(-1)")) return true;
        } catch (err) {
          log2.debug("Computed transform check skipped", err);
        }
      }
      return false;
    }
    function collectAccessibleDocs() {
      const docs = [document];
      try {
        const pipWin = window.documentPictureInPicture?.window;
        if (pipWin?.document) docs.push(pipWin.document);
      } catch (err) {
        log2.debug("PiP document inaccessible", err);
      }
      for (let i = 0; i < window.frames.length; i++) {
        try {
          if (window.frames[i].document) docs.push(window.frames[i].document);
        } catch (err) {
          log2.debug("Cross-origin frame skipped", err);
        }
      }
      return docs;
    }
    function pickBestTrack(map) {
      const list = Array.from(map.values()).filter((t) => t && t.readyState === "live");
      if (!list.length) return null;
      return list.find((t) => t.enabled && !t.muted) || list.find((t) => t.enabled) || list[0];
    }
    function collectActiveStreams() {
      pruneEnded(remoteVideoTracks);
      pruneEnded(remoteAudioTracks);
      pruneEnded(localVideoTracks);
      pruneEnded(localAudioTracks);
      for (const pc of peerConnections) {
        try {
          if (pc.connectionState === "closed" || pc.signalingState === "closed") {
            peerConnections.delete(pc);
            continue;
          }
          pc.getReceivers?.().forEach((r) => {
            const t = r.track;
            if (t?.readyState === "live") {
              if (t.kind === "video") remoteVideoTracks.set(t.id, t);
              if (t.kind === "audio") remoteAudioTracks.set(t.id, t);
            }
          });
          pc.getSenders?.().forEach((s) => {
            const t = s.track;
            if (t?.readyState === "live") {
              if (t.kind === "video") localVideoTracks.set(t.id, t);
              if (t.kind === "audio") localAudioTracks.set(t.id, t);
            }
          });
        } catch (err) {
          log2.debug("PeerConnection scan skipped", err);
        }
      }
      let domRemoteVideoEl = null;
      let domLocalVideoEl = null;
      const domCallVideos = [];
      for (const doc of collectAccessibleDocs()) {
        for (const v of Array.from(doc.querySelectorAll("video"))) {
          if (v.dataset?.desivdoHiddenFeed === "1") continue;
          if (!(v.srcObject instanceof MediaStream)) continue;
          const vTracks = v.srcObject.getVideoTracks().filter((t) => t.readyState === "live");
          const aTracks = v.srcObject.getAudioTracks().filter((t) => t.readyState === "live");
          if (vTracks.length > 0) {
            const rect = v.getBoundingClientRect();
            const area = Math.max(rect.width * rect.height, (v.videoWidth || 0) * (v.videoHeight || 0));
            const isLocal = isLocalTrack(vTracks[0], v);
            domCallVideos.push({ el: v, isLocal, area });
            (isLocal ? localVideoTracks : remoteVideoTracks).set(vTracks[0].id, vTracks[0]);
          }
          for (const at of aTracks) {
            (isLocalTrack(at, v) ? localAudioTracks : remoteAudioTracks).set(at.id, at);
          }
        }
        for (const a of Array.from(doc.querySelectorAll("audio"))) {
          if (!(a.srcObject instanceof MediaStream)) continue;
          a.srcObject.getAudioTracks().filter((t) => t.readyState === "live").forEach((at) => {
            if (!localAudioTracks.has(at.id)) remoteAudioTracks.set(at.id, at);
          });
        }
      }
      if (domCallVideos.length >= 2) {
        domCallVideos.sort((a, b) => b.area - a.area);
        domRemoteVideoEl = domCallVideos.find((x) => !x.isLocal)?.el || domCallVideos[0].el;
        domLocalVideoEl = domCallVideos.find((x) => x.isLocal && x.el !== domRemoteVideoEl)?.el || domCallVideos.find((x) => x.el !== domRemoteVideoEl)?.el || null;
      } else if (domCallVideos.length === 1) {
        if (domCallVideos[0].isLocal) domLocalVideoEl = domCallVideos[0].el;
        else domRemoteVideoEl = domCallVideos[0].el;
      }
      const remoteVideoTrack = pickBestTrack(remoteVideoTracks);
      const localVideoTrack = pickBestTrack(localVideoTracks);
      const remoteAudioList = Array.from(remoteAudioTracks.values()).filter((t) => t && t.readyState === "live");
      const localAudioList = Array.from(localAudioTracks.values()).filter((t) => t && t.readyState === "live");
      return {
        remoteVideoTrack,
        localVideoTrack,
        remoteAudioList,
        localAudioList,
        domRemoteVideoEl,
        domLocalVideoEl,
        inCall: Boolean(remoteVideoTrack || localVideoTrack || remoteAudioList.length > 0 || domCallVideos.length > 0)
      };
    }
    function isObservedTrack(trackId) {
      return remoteVideoTracks.has(trackId) || localVideoTracks.has(trackId) || remoteAudioTracks.has(trackId) || localAudioTracks.has(trackId);
    }
    installPeerConnectionTap();
    installGetUserMediaTap();
    return { collectActiveStreams, isObservedTrack };
  }

  // src/session/compositor.js
  var log3 = createLogger("compositor");
  var CANVAS_W = 1280;
  var CANVAS_H = 720;
  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
  function drawVideoInBox(ctx, video, x, y, w, h, opts = {}) {
    const {
      fit = "contain",
      radius = 14,
      label = "",
      placeholder = "Camera is off",
      borderColor = "#262626",
      mirror = false
    } = opts;
    ctx.save();
    drawRoundedRectPath(ctx, x, y, w, h, radius);
    ctx.fillStyle = "#111111";
    ctx.fill();
    ctx.clip();
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      const boxRatio = w / h;
      const vidRatio = video.videoWidth / video.videoHeight;
      let dw, dh, dx, dy;
      if (fit === "cover") {
        if (vidRatio > boxRatio) {
          dh = h;
          dw = h * vidRatio;
          dx = x - (dw - w) / 2;
          dy = y;
        } else {
          dw = w;
          dh = w / vidRatio;
          dx = x;
          dy = y - (dh - h) / 2;
        }
      } else if (vidRatio > boxRatio) {
        dw = w;
        dh = w / vidRatio;
        dx = x;
        dy = y + (h - dh) / 2;
      } else {
        dh = h;
        dw = h * vidRatio;
        dx = x + (w - dw) / 2;
        dy = y;
      }
      if (mirror) {
        ctx.translate(x + w, y);
        ctx.scale(-1, 1);
        ctx.drawImage(video, w - (dx - x) - dw, dy - y, dw, dh);
      } else {
        ctx.drawImage(video, dx, dy, dw, dh);
      }
    } else {
      ctx.fillStyle = "#141414";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#222222";
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2 - 12, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#949494";
      ctx.font = '600 16px "Inter", "Segoe UI", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(placeholder, x + w / 2, y + h / 2 + 44);
    }
    if (label) {
      ctx.font = '600 14px "Inter", "Segoe UI", sans-serif';
      const textW = Math.min(ctx.measureText(label).width + 24, w - 24);
      const px = x + 12;
      const py = y + h - 38;
      drawRoundedRectPath(ctx, px, py, textW, 26, 13);
      ctx.fillStyle = "rgba(0, 0, 0, 0.78)";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, px + 12, py + 13, textW - 20);
    }
    ctx.restore();
    if (borderColor) {
      ctx.save();
      drawRoundedRectPath(ctx, x, y, w, h, radius);
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }
  function createCanvasCompositor(collectStreams) {
    let remoteFeedVideo = null;
    let localFeedVideo = null;
    let boundRemoteTrackId = null;
    let boundLocalTrackId = null;
    let canvas = null;
    let ctx = null;
    let videoTrack = null;
    let drawTimer = null;
    let drawRafId = null;
    let pipRafId = null;
    let lastDrawTs = 0;
    function ensureHiddenVideo(kind) {
      let el = kind === "remote" ? remoteFeedVideo : localFeedVideo;
      if (!el) {
        el = document.createElement("video");
        el.dataset.desivdoHiddenFeed = "1";
        el.muted = true;
        el.playsInline = true;
        el.autoplay = true;
        el.style.cssText = "position:fixed;top:-9999px;left:-9999px;width:2px;height:2px;opacity:0;pointer-events:none;";
        (document.body || document.documentElement).appendChild(el);
        if (kind === "remote") remoteFeedVideo = el;
        else localFeedVideo = el;
      }
      return el;
    }
    function syncFeeds(streams) {
      if (streams.remoteVideoTrack) {
        const el = ensureHiddenVideo("remote");
        if (boundRemoteTrackId !== streams.remoteVideoTrack.id) {
          boundRemoteTrackId = streams.remoteVideoTrack.id;
          el.srcObject = new MediaStream([streams.remoteVideoTrack]);
          el.play().catch((err) => log3.debug("Remote feed autoplay notice", err));
        }
      } else if (remoteFeedVideo && boundRemoteTrackId) {
        boundRemoteTrackId = null;
        remoteFeedVideo.srcObject = null;
      }
      if (streams.localVideoTrack) {
        const el = ensureHiddenVideo("local");
        if (boundLocalTrackId !== streams.localVideoTrack.id) {
          boundLocalTrackId = streams.localVideoTrack.id;
          el.srcObject = new MediaStream([streams.localVideoTrack]);
          el.play().catch((err) => log3.debug("Local feed autoplay notice", err));
        }
      } else if (localFeedVideo && boundLocalTrackId) {
        boundLocalTrackId = null;
        localFeedVideo.srcObject = null;
      }
    }
    function getDrawable(kind, streams) {
      const feed = kind === "remote" ? remoteFeedVideo : localFeedVideo;
      if (feed && feed.readyState >= 2 && feed.videoWidth > 0 && feed.videoHeight > 0) return feed;
      const domEl = kind === "remote" ? streams.domRemoteVideoEl : streams.domLocalVideoEl;
      if (domEl && domEl.readyState >= 2 && domEl.videoWidth > 0 && domEl.videoHeight > 0) return domEl;
      return null;
    }
    function renderFrame(config) {
      if (!ctx) return;
      const streams = collectStreams();
      syncFeeds(streams);
      const remoteVid = getDrawable("remote", streams);
      const localVid = getDrawable("local", streams);
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      const friendLabel = config.contactName || "Remote";
      if (config.videoMode === "both_sbs") {
        const pad = 16;
        const gap = 14;
        const tileW = (CANVAS_W - pad * 2 - gap) / 2;
        const tileH = CANVAS_H - pad * 2;
        drawVideoInBox(ctx, remoteVid, pad, pad, tileW, tileH, {
          fit: "contain",
          radius: 14,
          label: friendLabel,
          placeholder: `${friendLabel} camera is off`,
          borderColor: "#262626"
        });
        drawVideoInBox(ctx, localVid, pad + tileW + gap, pad, tileW, tileH, {
          fit: "contain",
          radius: 14,
          label: "You",
          placeholder: "Your camera is off",
          borderColor: "#262626"
        });
      } else if (config.videoMode === "both_pip") {
        drawVideoInBox(ctx, remoteVid, 0, 0, CANVAS_W, CANVAS_H, {
          fit: "contain",
          radius: 0,
          label: "",
          placeholder: `Waiting for ${friendLabel} video...`,
          borderColor: null
        });
        drawVideoInBox(ctx, localVid, CANVAS_W - 332, CANVAS_H - 212, 310, 190, {
          fit: "cover",
          radius: 14,
          label: "You",
          placeholder: "Camera off",
          borderColor: "#333333"
        });
      } else if (config.videoMode === "local_only") {
        drawVideoInBox(ctx, localVid, 0, 0, CANVAS_W, CANVAS_H, {
          fit: "contain",
          radius: 0,
          label: "",
          placeholder: "Your camera is off",
          borderColor: null
        });
      } else {
        drawVideoInBox(ctx, remoteVid, 0, 0, CANVAS_W, CANVAS_H, {
          fit: "contain",
          radius: 0,
          label: "",
          placeholder: `Waiting for ${friendLabel} video...`,
          borderColor: null
        });
      }
    }
    function initCanvasTrack(streams) {
      if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.width = CANVAS_W;
        canvas.height = CANVAS_H;
        canvas.dataset.desivdoHiddenCanvas = "1";
        canvas.style.cssText = "position:fixed;bottom:0;left:0;width:2px;height:2px;opacity:0.001;pointer-events:none;z-index:-1;";
        (document.body || document.documentElement).appendChild(canvas);
        ctx = canvas.getContext("2d", { alpha: false });
      } else if (!document.contains(canvas)) {
        (document.body || document.documentElement).appendChild(canvas);
      }
      syncFeeds(streams);
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      videoTrack = canvas.captureStream(30).getVideoTracks()[0];
      return videoTrack;
    }
    function requestFrameNow(config) {
      renderFrame(config);
      try {
        videoTrack?.requestFrame?.();
      } catch (err) {
        log3.debug("requestFrame skipped", err);
      }
    }
    function startLoop(isRecordingFn, getConfigFn) {
      stopLoop();
      lastDrawTs = 0;
      const pump = () => {
        if (!isRecordingFn()) return;
        const now = performance.now();
        if (now - lastDrawTs < 28) return;
        lastDrawTs = now;
        requestFrameNow(getConfigFn());
      };
      drawTimer = setInterval(pump, 33);
      const rafStep = () => {
        if (!isRecordingFn()) return;
        pump();
        drawRafId = window.requestAnimationFrame(rafStep);
      };
      drawRafId = window.requestAnimationFrame(rafStep);
      const pipRafStep = () => {
        if (!isRecordingFn()) return;
        pump();
        const pipWin2 = window.documentPictureInPicture?.window;
        if (pipWin2 && !pipWin2.closed && typeof pipWin2.requestAnimationFrame === "function") {
          pipRafId = pipWin2.requestAnimationFrame(pipRafStep);
        } else {
          pipRafId = null;
        }
      };
      const pipWin = window.documentPictureInPicture?.window;
      if (pipWin && !pipWin.closed && typeof pipWin.requestAnimationFrame === "function") {
        pipRafId = pipWin.requestAnimationFrame(pipRafStep);
      }
      renderFrame(getConfigFn());
    }
    function stopLoop() {
      if (drawTimer) {
        clearInterval(drawTimer);
        drawTimer = null;
      }
      if (drawRafId) {
        window.cancelAnimationFrame(drawRafId);
        drawRafId = null;
      }
      if (pipRafId) {
        try {
          const pipWin = window.documentPictureInPicture?.window;
          if (pipWin && !pipWin.closed) pipWin.cancelAnimationFrame(pipRafId);
        } catch (err) {
          log3.debug("PiP cancelAnimationFrame skipped", err);
        }
        pipRafId = null;
      }
    }
    return { initCanvasTrack, startLoop, stopLoop, requestFrameNow, syncFeeds };
  }

  // src/session/audio_mixer.js
  var log4 = createLogger("audio-mixer");
  function createAudioMixer(onToast) {
    let audioCtx = null;
    let audioDest = null;
    let remoteGain = null;
    let localGain = null;
    let helperMicStream = null;
    let preUnlockedCtx = null;
    const connectedTrackIds = /* @__PURE__ */ new Set();
    function unlockOnGesture() {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        if (!preUnlockedCtx || preUnlockedCtx.state === "closed") preUnlockedCtx = new AudioCtx();
        if (preUnlockedCtx.state === "suspended") {
          preUnlockedCtx.resume().catch((err) => log4.debug("AudioContext pre-unlock pending", err));
        }
      } catch (err) {
        log4.debug("AudioContext pre-unlock skipped", err);
      }
    }
    window.addEventListener("pointerdown", unlockOnGesture, { capture: true, passive: true });
    window.addEventListener("click", unlockOnGesture, { capture: true, passive: true });
    function applyGains(mode) {
      if (!remoteGain || !localGain) return;
      if (mode === "remote") {
        remoteGain.gain.value = 1;
        localGain.gain.value = 0;
      } else if (mode === "local") {
        remoteGain.gain.value = 0;
        localGain.gain.value = 1;
      } else {
        remoteGain.gain.value = 1;
        localGain.gain.value = 1;
      }
    }
    function connectTrack(track, side) {
      if (!audioCtx || !track || track.readyState !== "live") return;
      const key = `${side}_${track.id}`;
      if (connectedTrackIds.has(key)) return;
      try {
        const src = audioCtx.createMediaStreamSource(new MediaStream([track]));
        src.connect(side === "remote" ? remoteGain : localGain);
        connectedTrackIds.add(key);
        track.addEventListener("ended", () => connectedTrackIds.delete(key), { once: true });
      } catch (err) {
        log4.warn("Audio track connect failed", err);
      }
    }
    function cleanup() {
      connectedTrackIds.clear();
      if (helperMicStream) {
        helperMicStream.getTracks().forEach((t) => t.stop());
        helperMicStream = null;
      }
      if (audioCtx) {
        audioCtx.close().catch((err) => log4.debug("AudioContext close notice", err));
        audioCtx = null;
      }
      audioDest = null;
      remoteGain = null;
      localGain = null;
    }
    async function setup(audioMode, initialStreams, extraDisplayAudioTracks = []) {
      cleanup();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (preUnlockedCtx && preUnlockedCtx.state !== "closed") {
        audioCtx = preUnlockedCtx;
        preUnlockedCtx = null;
      } else {
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state === "suspended") {
        await Promise.race([
          audioCtx.resume().catch((err) => log4.debug("AudioContext resume pending", err)),
          new Promise((r) => setTimeout(r, 400))
        ]);
      }
      if (audioCtx.state !== "running") {
        log4.warn("AudioContext remained suspended; falling back to direct live audio track");
        audioCtx.close().catch((err) => log4.debug("Suspended AudioContext close notice", err));
        audioCtx = null;
        const fallback = [];
        if (extraDisplayAudioTracks.length > 0) fallback.push(extraDisplayAudioTracks[0]);
        else if (audioMode !== "local" && initialStreams.remoteAudioList.length > 0) fallback.push(initialStreams.remoteAudioList[0]);
        else if (initialStreams.localAudioList.length > 0) fallback.push(initialStreams.localAudioList[0]);
        return new MediaStream(fallback);
      }
      audioDest = audioCtx.createMediaStreamDestination();
      remoteGain = audioCtx.createGain();
      localGain = audioCtx.createGain();
      remoteGain.connect(audioDest);
      localGain.connect(audioDest);
      const osc = audioCtx.createOscillator();
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 1e-5;
      osc.connect(silentGain);
      silentGain.connect(audioDest);
      osc.start();
      applyGains(audioMode);
      initialStreams.remoteAudioList.forEach((t) => connectTrack(t, "remote"));
      extraDisplayAudioTracks.forEach((t) => connectTrack(t, "remote"));
      if (initialStreams.localAudioList.length > 0) {
        initialStreams.localAudioList.forEach((t) => connectTrack(t, "local"));
      } else if (audioMode === "both" || audioMode === "local") {
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          });
          micStream.__sspInternalHelper = true;
          helperMicStream = micStream;
          micStream.getAudioTracks().forEach((t) => connectTrack(t, "local"));
        } catch (err) {
          log4.warn("Microphone fallback unavailable", err);
          onToast("Microphone access unavailable; remote audio will still be recorded.", "warn");
        }
      }
      return audioDest.stream;
    }
    function hotSync(streams) {
      if (!audioCtx) return;
      streams.remoteAudioList.forEach((t) => connectTrack(t, "remote"));
      streams.localAudioList.forEach((t) => connectTrack(t, "local"));
    }
    return { setup, applyGains, hotSync, cleanup };
  }

  // src/session/pip_bar.js
  var log5 = createLogger("pip-bar");
  function removePipControlBar() {
    try {
      const pipWin = window.documentPictureInPicture?.window;
      pipWin?.document?.getElementById("desivdoWaPipBar")?.remove();
    } catch (err) {
      log5.debug("removePipControlBar skipped", err);
    }
  }
  function updatePipControlBar({
    recordingState,
    videoMode,
    totalElapsedSec,
    bytesRecorded,
    onSwitchMode,
    onTogglePause,
    onStop
  }) {
    try {
      const pipWin = window.documentPictureInPicture?.window;
      if (!pipWin || pipWin.closed || !pipWin.document?.body) return;
      if (recordingState !== "RECORDING" && recordingState !== "PAUSED") {
        removePipControlBar();
        return;
      }
      const pipDoc = pipWin.document;
      let bar = pipDoc.getElementById("desivdoWaPipBar");
      const isPaused = recordingState === "PAUSED";
      const canSwitch = videoMode !== "tab_fallback";
      if (!bar) {
        bar = pipDoc.createElement("div");
        bar.id = "desivdoWaPipBar";
        bar.style.cssText = [
          "position:fixed",
          "top:8px",
          "left:50%",
          "transform:translateX(-50%)",
          "z-index:2147483647",
          "display:flex",
          "align-items:center",
          "gap:4px",
          "padding:4px 8px",
          "border-radius:999px",
          "background:#111111",
          "border:1px solid #333333",
          "color:#ffffff",
          'font-family:"Inter","Segoe UI",sans-serif',
          "font-size:10.5px",
          "font-weight:600",
          "direction:ltr",
          "user-select:none",
          "max-width:96vw",
          "flex-wrap:wrap",
          "justify-content:center"
        ].join("!important;") + "!important;";
        const makeBtn = (id, text, title, onClick, extraStyle = "") => {
          const b = pipDoc.createElement("button");
          b.id = id;
          b.type = "button";
          b.textContent = text;
          b.title = title;
          b.style.cssText = `padding:2px 7px;border-radius:6px;border:1px solid #2e2e2e;background:#1f1f1f;color:#b4b4b4;font-size:10px;font-weight:600;cursor:pointer;font-family:inherit;${extraStyle}`;
          b.addEventListener("click", (e) => {
            e.stopPropagation();
            e.preventDefault();
            onClick();
          });
          return b;
        };
        const badge = pipDoc.createElement("span");
        badge.id = "dwaPipBadge";
        badge.style.cssText = "color:#f38896;padding:0 5px;white-space:nowrap;direction:ltr;font-variant-numeric:tabular-nums;";
        bar.appendChild(badge);
        if (canSwitch) {
          bar.appendChild(makeBtn("dwaPipModeSbs", "Dual", "Side-by-Side layout", () => onSwitchMode("both_sbs")));
          bar.appendChild(makeBtn("dwaPipModePip", "PiP", "Picture-in-Picture layout", () => onSwitchMode("both_pip")));
          bar.appendChild(makeBtn("dwaPipModeRemote", "Remote", "Remote Only", () => onSwitchMode("remote_only")));
          bar.appendChild(makeBtn("dwaPipModeLocal", "Self", "Self Only", () => onSwitchMode("local_only")));
        }
        bar.appendChild(makeBtn("dwaPipPauseBtn", "Pause", "Pause / Resume", onTogglePause));
        bar.appendChild(makeBtn("dwaPipStopBtn", "Stop", "Stop & Save recording", onStop, "background:#2c1a20;color:#f38896;border-color:#5c2a36;"));
        pipDoc.body.appendChild(bar);
      }
      const badgeEl = pipDoc.getElementById("dwaPipBadge");
      if (badgeEl) {
        badgeEl.textContent = `${isPaused ? "PAUSED" : "REC"} ${formatMiniTime(totalElapsedSec)} | ${formatBytes(bytesRecorded)}`;
        badgeEl.style.color = isPaused ? "#e5a93b" : "#f38896";
      }
      const pauseEl = pipDoc.getElementById("dwaPipPauseBtn");
      if (pauseEl) pauseEl.textContent = isPaused ? "Resume" : "Pause";
      const modeMap = {
        both_sbs: "dwaPipModeSbs",
        both_pip: "dwaPipModePip",
        remote_only: "dwaPipModeRemote",
        local_only: "dwaPipModeLocal"
      };
      for (const [mKey, btnId] of Object.entries(modeMap)) {
        const b = pipDoc.getElementById(btnId);
        if (b) {
          const active = videoMode === mKey;
          b.style.background = active ? "#ffffff" : "#1f1f1f";
          b.style.borderColor = active ? "#ffffff" : "#2e2e2e";
          b.style.color = active ? "#000000" : "#b4b4b4";
        }
      }
    } catch (err) {
      log5.debug("updatePipControlBar skipped", err);
    }
  }

  // src/session/main_entry.js
  var log6 = createLogger("session-main");
  if (!window.__sspSessionMainInitialized) {
    let emitToast = function(message, level = "info") {
      bridge.post("SSP_TOAST", { message, level });
    }, scheduleStatusEmit = function() {
      if (statusEmitTimer) return;
      statusEmitTimer = setTimeout(() => {
        statusEmitTimer = null;
        const s = tap.collectActiveStreams();
        bridge.post("SSP_CALL_STATUS", {
          inCall: s.inCall,
          hasRemoteVideo: Boolean(s.remoteVideoTrack || s.domRemoteVideoEl),
          hasLocalVideo: Boolean(s.localVideoTrack || s.domLocalVideoEl),
          hasRemoteAudio: s.remoteAudioList.length > 0,
          hasLocalAudio: s.localAudioList.length > 0
        });
      }, 300);
    }, waitForDownloadAck = function(token, timeoutMs = 450) {
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          downloadAckResolvers.delete(token);
          resolve(false);
        }, timeoutMs);
        downloadAckResolvers.set(token, () => {
          clearTimeout(timer);
          downloadAckResolvers.delete(token);
          resolve(true);
        });
      });
    }, getModeLabel = function(mode) {
      const map = {
        both_sbs: "Side-by-Side",
        both_pip: "Picture-in-Picture",
        remote_only: "Remote Only",
        local_only: "Self Only",
        tab_fallback: "Browser Tab"
      };
      return map[mode] || mode;
    }, getModeTag = function(mode) {
      const map = {
        both_sbs: "Both_SBS",
        both_pip: "Both_PiP",
        remote_only: "Remote",
        local_only: "Self",
        tab_fallback: "Tab"
      };
      return map[mode] || "Session";
    }, emitRecState = function() {
      const bytesRecorded = recordingChunks.reduce((acc, c) => acc + (c.size || 0), 0);
      bridge.post("SSP_REC_STATE", {
        sessionId: currentSessionId,
        state: recordingState,
        elapsedSeconds: totalElapsedSec,
        partElapsedSeconds: partElapsedSec,
        bytesRecorded,
        partNumber: partCounter,
        videoMode: currentConfig.videoMode,
        audioMode: currentConfig.audioMode,
        saveMethod: currentConfig.saveMethod,
        splitMinutes: currentConfig.splitMinutes
      });
    }, syncPipBar = function() {
      const bytesRecorded = recordingChunks.reduce((acc, c) => acc + (c.size || 0), 0);
      updatePipControlBar({
        recordingState,
        videoMode: currentConfig.videoMode,
        totalElapsedSec,
        bytesRecorded,
        onSwitchMode: switchVideoModeLive,
        onTogglePause: togglePauseResume,
        onStop: () => stopRecording("")
      });
    }, switchVideoModeLive = function(newMode) {
      if (!newMode || newMode === "tab_fallback" || currentConfig.videoMode === "tab_fallback") return;
      if (currentConfig.videoMode === newMode) return;
      currentConfig.videoMode = newMode;
      if (recordingState === "RECORDING") compositor.requestFrameNow(currentConfig);
      syncPipBar();
      emitRecState();
      emitToast(`Layout switched to ${getModeLabel(newMode)}`, "info");
    }, cleanupAllResources = function() {
      clearTimeout(zeroByteWatchdog);
      zeroByteWatchdog = null;
      recoveryAttempt = 0;
      removePipControlBar();
      compositor.stopLoop();
      clearInterval(tickerInterval);
      tickerInterval = null;
      audioMixer.cleanup();
      if (displayCaptureStream) {
        displayCaptureStream.getTracks().forEach((t) => t.stop());
        displayCaptureStream = null;
      }
      if (activeCompositeStream) {
        activeCompositeStream.getTracks().forEach((t) => {
          if (!tap.isObservedTrack(t.id)) t.stop();
        });
        activeCompositeStream = null;
      }
      mediaRecorder = null;
      recordingChunks = [];
      recordingState = "IDLE";
      currentSessionId = null;
      totalElapsedSec = 0;
      partElapsedSec = 0;
      partCounter = 1;
      isSplittingPart = false;
    }, startMediaRecorderInstance = function(overrideStream = null, overrideMime = null) {
      clearTimeout(zeroByteWatchdog);
      recordingChunks = [];
      const targetStream = overrideStream || activeCompositeStream;
      const mimeToUse = overrideMime !== null ? overrideMime : selectedMimeType;
      const options = { videoBitsPerSecond: 25e5 };
      if (mimeToUse && MediaRecorder.isTypeSupported(mimeToUse)) {
        options.mimeType = mimeToUse;
        selectedMimeType = mimeToUse;
      }
      const mr = new MediaRecorder(targetStream, options);
      mediaRecorder = mr;
      let lastChunkEmit = 0;
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordingChunks.push(e.data);
          recoveryAttempt = 0;
          clearTimeout(zeroByteWatchdog);
          const now = Date.now();
          if (now - lastChunkEmit > 500) {
            lastChunkEmit = now;
            emitRecState();
          }
        }
      };
      mr.onerror = (ev) => log6.error("MediaRecorder error", ev?.error || ev);
      mr.onstop = async () => {
        clearTimeout(zeroByteWatchdog);
        if (mr.__sspRecovering) return;
        const capturedChunks = recordingChunks.slice();
        const finishedPart = partCounter;
        const partDuration = partElapsedSec;
        const wasSplit = isSplittingPart;
        const finishedSessionId = currentSessionId;
        if (wasSplit) {
          isSplittingPart = false;
          partCounter += 1;
          partStartTime = Date.now();
          pausedElapsedPart = 0;
          partElapsedSec = 0;
          if (recordingState === "RECORDING" && activeCompositeStream) startMediaRecorderInstance();
          await saveChunksToDisk(capturedChunks, finishedPart, partDuration, true, finishedSessionId);
          emitToast(`Part ${finishedPart} saved. Continuing Part ${partCounter} automatically.`, "success");
        } else {
          await saveChunksToDisk(capturedChunks, finishedPart, totalElapsedSec, false, finishedSessionId);
          cleanupAllResources();
          bridge.post("SSP_REC_STOPPED", { sessionId: finishedSessionId });
          emitRecState();
        }
      };
      mr.start(1e3);
      zeroByteWatchdog = setTimeout(() => {
        if (recordingState !== "RECORDING" || mediaRecorder !== mr || recordingChunks.length > 0) return;
        recoveryAttempt += 1;
        log6.warn(`0-byte stall detected (attempt ${recoveryAttempt})`);
        if (recoveryAttempt === 1) {
          mr.__sspRecovering = true;
          mr.stop();
          startMediaRecorderInstance(activeCompositeStream, "");
        } else if (recoveryAttempt === 2) {
          mr.__sspRecovering = true;
          mr.stop();
          const vTracks = activeCompositeStream.getVideoTracks();
          const streams = tap.collectActiveStreams();
          const fallbackTracks = [...vTracks];
          if (streams.remoteAudioList[0]) fallbackTracks.push(streams.remoteAudioList[0]);
          activeCompositeStream = new MediaStream(fallbackTracks);
          startMediaRecorderInstance(activeCompositeStream, "");
        } else if (recoveryAttempt === 3) {
          mr.__sspRecovering = true;
          mr.stop();
          activeCompositeStream = new MediaStream(activeCompositeStream.getVideoTracks());
          startMediaRecorderInstance(activeCompositeStream, "");
          emitToast("Auto-recovery activated. Video recording continues.", "warn");
        }
      }, 3500);
    }, startStatsTicker = function() {
      clearInterval(tickerInterval);
      tickerInterval = setInterval(() => {
        if (recordingState !== "RECORDING") return;
        const now = Date.now();
        totalElapsedSec = Math.max(0, Math.floor((now - sessionStartTime) / 1e3) - pausedElapsedTotal);
        partElapsedSec = Math.max(0, Math.floor((now - partStartTime) / 1e3) - pausedElapsedPart);
        const streams = tap.collectActiveStreams();
        audioMixer.hotSync(streams);
        if (currentConfig.saveMethod === "auto_split" && !isSplittingPart) {
          const threshold = Math.max(60, (Number(currentConfig.splitMinutes) || 30) * 60);
          if (partElapsedSec >= threshold && mediaRecorder) {
            isSplittingPart = true;
            try {
              mediaRecorder.stop();
            } catch (err) {
              isSplittingPart = false;
              log6.warn("Auto-split trigger failed", err);
            }
          }
        }
        if (currentConfig.videoMode !== "tab_fallback") {
          if (streams.inCall) {
            callWasActiveDuringRec = true;
            lostCallTicks = 0;
          } else if (callWasActiveDuringRec) {
            lostCallTicks += 1;
            if (lostCallTicks >= 3 && recordingChunks.length > 0) {
              stopRecording("Video session ended");
              return;
            }
          }
        }
        syncPipBar();
        emitRecState();
      }, 1e3);
    }, togglePauseResume = function() {
      if (!mediaRecorder) return;
      if (recordingState === "RECORDING") {
        mediaRecorder.pause();
        recordingState = "PAUSED";
        pauseStartTime = Date.now();
        emitRecState();
      } else if (recordingState === "PAUSED") {
        mediaRecorder.resume();
        recordingState = "RECORDING";
        const delta = Math.floor((Date.now() - pauseStartTime) / 1e3);
        pausedElapsedTotal += delta;
        pausedElapsedPart += delta;
        emitRecState();
      }
      syncPipBar();
    }, stopRecording = function(reason = "") {
      if (recordingState === "IDLE" || recordingState === "SAVING") return;
      recordingState = "SAVING";
      isSplittingPart = false;
      clearInterval(tickerInterval);
      tickerInterval = null;
      emitRecState();
      if (reason) emitToast(`${reason}. Saving video safely...`, "info");
      if (mediaRecorder && mediaRecorder.state !== "inactive") {
        try {
          mediaRecorder.stop();
          return;
        } catch (err) {
          log6.warn("MediaRecorder stop error, forcing fallback save", err);
        }
      }
      const sid = currentSessionId;
      saveChunksToDisk(recordingChunks.slice(), partCounter, totalElapsedSec, false, sid).finally(() => {
        cleanupAllResources();
        bridge.post("SSP_REC_STOPPED", { sessionId: sid });
        emitRecState();
      });
    };
    window.__sspSessionMainInitialized = true;
    const bridge = createWindowBridge("SSP_SESSION_BRIDGE", "MAIN", "data-ssp-session-nonce");
    let recordingState = "IDLE";
    let mediaRecorder = null;
    let activeCompositeStream = null;
    let displayCaptureStream = null;
    let recordingChunks = [];
    let selectedMimeType = "video/webm";
    let selectedFileExt = "webm";
    let selectedFormatLabel = "WebM (VP8)";
    let currentSessionId = null;
    let sessionStartTime = 0;
    let partStartTime = 0;
    let pausedElapsedTotal = 0;
    let pausedElapsedPart = 0;
    let pauseStartTime = 0;
    let totalElapsedSec = 0;
    let partElapsedSec = 0;
    let partCounter = 1;
    let isSplittingPart = false;
    let callWasActiveDuringRec = false;
    let lostCallTicks = 0;
    let tickerInterval = null;
    let zeroByteWatchdog = null;
    let recoveryAttempt = 0;
    let statusEmitTimer = null;
    let currentConfig = {
      videoMode: "both_sbs",
      audioMode: "both",
      videoFormat: "mp4",
      saveMethod: "single_safe",
      splitMinutes: 30,
      contactName: "Video_Session",
      avatarUrl: "",
      targetFolder: "StreamStudio_Sessions",
      openPreviewOnStop: false
    };
    const downloadAckResolvers = /* @__PURE__ */ new Map();
    const tap = createWebRtcTap(scheduleStatusEmit);
    const compositor = createCanvasCompositor(tap.collectActiveStreams);
    const audioMixer = createAudioMixer(emitToast);
    async function saveChunksToDisk(chunks, partNum, durationSec, isIntermediatePart, explicitSessionId = null) {
      const sid = explicitSessionId || currentSessionId;
      if (!chunks || chunks.length === 0) {
        if (!isIntermediatePart) emitToast("No recording data was captured.", "warn");
        return;
      }
      const finalBlob = new Blob(chunks, { type: selectedMimeType || "video/webm" });
      const ext = extFromMime(selectedMimeType, selectedFileExt || "webm");
      const now = /* @__PURE__ */ new Date();
      const dateStr = now.toISOString().slice(0, 10).replace(/-/g, "") + "_" + String(now.getHours()).padStart(2, "0") + String(now.getMinutes()).padStart(2, "0") + String(now.getSeconds()).padStart(2, "0");
      const safeContact = sanitizeFilename(currentConfig.contactName, "Video_Session");
      const partSuffix = currentConfig.saveMethod === "auto_split" || partNum > 1 ? `_Part${partNum}` : "";
      const fileName = `SSP_${safeContact}_${getModeTag(currentConfig.videoMode)}${partSuffix}_${dateStr}.${ext}`;
      const targetFolder = currentConfig.targetFolder || "StreamStudio_Sessions";
      const downloadToken = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const previewSlices = [];
      const shouldOpenPreview = !isIntermediatePart && (currentConfig.saveMethod === "standard_live" || currentConfig.openPreviewOnStop);
      const maxPreviewBytes = finalBlob.size <= 48 * 1024 * 1024 ? finalBlob.size : shouldOpenPreview && !selectedMimeType.includes("mp4") ? 24 * 1024 * 1024 : 0;
      if (!isIntermediatePart && maxPreviewBytes > 0) {
        try {
          const sliceSize = 2 * 1024 * 1024;
          const totalSlices = Math.ceil(maxPreviewBytes / sliceSize);
          for (let i = 0; i < totalSlices; i++) {
            const slice = finalBlob.slice(i * sliceSize, Math.min(finalBlob.size, (i + 1) * sliceSize));
            previewSlices.push(await blobToBase64(slice));
          }
        } catch (err) {
          log6.warn("Preview slice encoding failed", err);
        }
      }
      bridge.post("SSP_PREPARE_DOWNLOAD", {
        downloadToken,
        sessionId: sid,
        fileName,
        targetFolder,
        contactName: currentConfig.contactName || "Participant",
        avatarUrl: currentConfig.avatarUrl || "",
        duration: durationSec,
        fileSize: finalBlob.size,
        mimeType: selectedMimeType,
        formatLabel: selectedFormatLabel,
        partNumber: partNum,
        isIntermediatePart,
        openPreview: shouldOpenPreview,
        previewSlices
      });
      await waitForDownloadAck(downloadToken, 500);
      const blobUrl = URL.createObjectURL(finalBlob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 6e4);
      if (!isIntermediatePart) {
        bridge.post("SSP_REC_COMPLETED", {
          sessionId: sid,
          fileName,
          targetFolder,
          fileSize: finalBlob.size,
          duration: durationSec
        });
      }
    }
    async function startRecording(cfg) {
      if (recordingState !== "IDLE") return;
      currentConfig = { ...currentConfig, ...cfg };
      try {
        const streams = tap.collectActiveStreams();
        let videoTrackForRecorder = null;
        let extraDisplayAudioTracks = [];
        if (currentConfig.videoMode === "tab_fallback") {
          try {
            displayCaptureStream = await navigator.mediaDevices.getDisplayMedia({
              video: { frameRate: 30 },
              audio: true,
              preferCurrentTab: true
            });
            videoTrackForRecorder = displayCaptureStream.getVideoTracks()[0];
            extraDisplayAudioTracks = displayCaptureStream.getAudioTracks();
            videoTrackForRecorder?.addEventListener("ended", () => {
              if (recordingState === "RECORDING" || recordingState === "PAUSED") {
                emitToast("Tab capture ended. Saving recording...", "info");
                stopRecording("Tab capture ended");
              }
            }, { once: true });
          } catch (dispErr) {
            emitToast(`Tab capture cancelled: ${dispErr.message || ""}`, "warn");
            return;
          }
        } else {
          if (!streams.inCall) {
            emitToast("No active video session detected yet. Start a session or select Tab Capture fallback.", "warn");
            return;
          }
          videoTrackForRecorder = compositor.initCanvasTrack(streams);
        }
        if (!videoTrackForRecorder) throw new Error("Video stream could not be initialized.");
        const mixedAudioStream = await audioMixer.setup(currentConfig.audioMode, streams, extraDisplayAudioTracks);
        activeCompositeStream = new MediaStream([videoTrackForRecorder, ...mixedAudioStream.getAudioTracks()]);
        const resolvedFmt = resolveRecordingFormat(currentConfig.videoFormat || "mp4");
        selectedMimeType = resolvedFmt.mimeType;
        selectedFileExt = resolvedFmt.ext;
        selectedFormatLabel = resolvedFmt.label;
        if (resolvedFmt.fellBack) emitToast(`Browser fell back to ${resolvedFmt.label} format.`, "info");
        currentSessionId = `ssp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        sessionStartTime = Date.now();
        partStartTime = sessionStartTime;
        pausedElapsedTotal = 0;
        pausedElapsedPart = 0;
        totalElapsedSec = 0;
        partElapsedSec = 0;
        partCounter = 1;
        isSplittingPart = false;
        callWasActiveDuringRec = streams.inCall;
        lostCallTicks = 0;
        recordingState = "RECORDING";
        if (currentConfig.videoMode !== "tab_fallback") {
          compositor.startLoop(() => recordingState === "RECORDING", () => currentConfig);
        }
        startMediaRecorderInstance();
        startStatsTicker();
        bridge.post("SSP_REC_STARTED", { sessionId: currentSessionId, config: currentConfig, startTime: sessionStartTime });
        emitRecState();
      } catch (err) {
        log6.error("Start recording failed", err);
        cleanupAllResources();
        emitToast(`Could not start recording: ${err.message}`, "error");
        emitRecState();
      }
    }
    window.addEventListener("beforeunload", () => {
      if ((recordingState === "RECORDING" || recordingState === "PAUSED") && recordingChunks.length > 0) {
        try {
          const finalBlob = new Blob(recordingChunks, { type: selectedMimeType || "video/webm" });
          const ext = extFromMime(selectedMimeType, selectedFileExt || "webm");
          const safeContact = sanitizeFilename(currentConfig.contactName, "Video_Session");
          const url = URL.createObjectURL(finalBlob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `SSP_${safeContact}_EmergencySaved_${Date.now()}.${ext}`;
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch (err) {
          log6.warn("Emergency beforeunload save failed", err);
        }
      }
    });
    bridge.onMessage((type, payload) => {
      if (type === "SSP_CMD_PING") {
        scheduleStatusEmit();
        emitRecState();
        return;
      }
      if (type === "SSP_CMD_START") {
        startRecording(payload);
        return;
      }
      if (type === "SSP_CMD_PAUSE_RESUME") {
        togglePauseResume();
        return;
      }
      if (type === "SSP_CMD_STOP") {
        stopRecording(payload.reason || "");
        return;
      }
      if (type === "SSP_CMD_SWITCH_VIDEO_MODE") {
        switchVideoModeLive(payload.videoMode);
        return;
      }
      if (type === "SSP_CMD_SWITCH_AUDIO_MODE" && payload.audioMode) {
        currentConfig.audioMode = payload.audioMode;
        audioMixer.applyGains(payload.audioMode);
        emitRecState();
        return;
      }
      if (type === "SSP_CMD_DOWNLOAD_ACK" && payload.downloadToken) {
        const fn = downloadAckResolvers.get(payload.downloadToken);
        if (fn) fn();
      }
    });
    setInterval(() => {
      if (recordingState === "IDLE") scheduleStatusEmit();
    }, 2e3);
  }
})();
