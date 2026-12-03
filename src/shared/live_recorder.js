import { formatDuration, formatBytes, blobToBase64, resolveRecordingFormat } from './format.js';
import { buildDescriptiveFilename, buildMediaTargetFolder } from './filename_builder.js';
import { patchWebmSeekableDuration } from './video_studio.js';
import { createLiveChatLogger, buildChatSrt } from './chat_logger.js';
import { snapVideoFrame } from './frame_snapper.js';
import { createLogger } from './logger.js';

const log = createLogger('live-recorder');
const mediaElementAudioCache = new WeakMap();

/**
 * Ranks <video> elements cleanly so an on-screen visible live player ALWAYS outranks
 * off-screen preloaded/scrolled feed videos (fixes TikTok/Reels scroll capture bug).
 */
export function rankVideoCandidates(candidates = []) {
  return candidates
    .slice()
    .sort((a, b) => {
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
  const w = Math.max(2, Math.floor((rawW * scale) / 2) * 2);
  const h = Math.max(2, Math.floor((rawH * scale) / 2) * 2);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  try {
    ctx.drawImage(videoEl, 0, 0, w, h);
    ctx.getImageData(0, 0, 1, 1);
  } catch (err) {
    log.debug('Direct canvas pixel read blocked (CORS)', err);
    return null;
  }

  let active = true;
  const drawTimer = setInterval(() => {
    if (!active || !videoEl || videoEl.paused || videoEl.ended || videoEl.readyState < 2) return;
    try {
      ctx.drawImage(videoEl, 0, 0, w, h);
    } catch (err) {
      active = false;
      log.debug('Canvas frame draw stopped', err);
    }
  }, 33);

  const outStream = canvas.captureStream(30);
  const audioTracks = Array.isArray(preferredAudioTracks)
    ? preferredAudioTracks.filter((t) => t && t.readyState === 'live')
    : [];

  if (audioTracks.length > 0) {
    audioTracks.forEach((t) => outStream.addTrack(t));
  } else if (typeof AudioContext !== 'undefined' || typeof webkitAudioContext !== 'undefined') {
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
      log.debug('Canvas WebAudio capture fallback skipped', err);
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

/**
 * Hardened Live Stream Recorder (Direct captureStream + Synchronous User-Gesture Tab Capture Fallback)
 * Cleans up streams, listeners, and finalization state deterministically so consecutive
 * SPA live recordings work reliably back-to-back without page refresh.
 */
export function createLiveStreamRecorder({
  platformCode = 'WEB',
  platformName = 'Live Stream',
  platformFolder = 'Web',
  getPrefs,
  getUsername,
  sendBg,
  onToast,
  onStateChange
}) {
  const rec = {
    state: 'IDLE',
    sessionId: null,
    mediaRecorder: null,
    activeStream: null,
    abortController: null,
    chunks: [],
    videoEl: null,
    username: 'stream',
    startTime: 0,
    pauseStart: 0,
    pausedTotal: 0,
    elapsedSec: 0,
    mimeType: 'video/webm',
    ext: 'webm',
    formatLabel: 'WebM',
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
    directSource: 'element',
    startHref: '',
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
      rec.audioCtx.close().catch((err) => log.debug('AudioContext close skipped', err));
      rec.audioCtx = null;
      rec.analyser = null;
      rec.analyserData = null;
    }
    if (typeof AudioContext === 'undefined' && typeof webkitAudioContext === 'undefined') return;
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
      log.debug('Audio VU setup skipped', err);
    }
  }

  function sampleAudioLevel() {
    if (!rec.analyser || !rec.analyserData) return 0;
    rec.analyser.getByteFrequencyData(rec.analyserData);
    let sum = 0;
    for (let i = 0; i < rec.analyserData.length; i++) sum += rec.analyserData[i];
    return Math.min(1, (sum / rec.analyserData.length) / 90);
  }

  function getTotalBytes() {
    return rec.chunks.reduce((acc, c) => acc + (c.size || 0), 0);
  }

  function findBestLiveVideo() {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;

    const scored = Array.from(document.querySelectorAll('video'))
      .filter((v) => v.dataset?.desivdoHiddenFeed !== '1')
      .filter((v) => {
        const st = window.getComputedStyle(v);
        return st && st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity || 1) > 0.05;
      })
      .map((v) => {
        const r = v.getBoundingClientRect();
        const visW = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
        const visH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
        const visibleArea = visW * visH;
        const hasDims = (r.width >= 150 && r.height >= 120) || (v.videoWidth >= 150 && v.videoHeight >= 120);
        const playing = !v.paused && !v.ended && v.readyState >= 2 && v.videoWidth > 0;
        return { v, visibleArea, hasDims, playing };
      })
      .filter((item) => item.hasDims || Boolean(item.v.srcObject));

    if (!scored.length) return null;
    return rankVideoCandidates(scored)[0].v;
  }

  function buildFolder(user) {
    const p = getPrefs();
    return buildMediaTargetFolder({
      baseFolder: p.mediaFolder || 'StreamStudio_Media',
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
      // Stopping tracks from either getDisplayMedia, canvas, or video.captureStream() releases Chrome's sink cleanly
      rec.activeStream.getTracks().forEach((t) => {
        try { t.stop(); } catch (err) { log.debug('Track stop notice', err); }
      });
      rec.activeStream = null;
    }

    if (rec.sessionId) sendBg({ type: 'UNREGISTER_ACTIVE_LIVE', sessionId: rec.sessionId });
    if (rec.audioCtx) {
      rec.audioCtx.close().catch((err) => log.debug('AudioContext cleanup notice', err));
      rec.audioCtx = null;
    }
    rec.analyser = null;
    rec.analyserData = null;
    rec.audioLevel = 0;
    rec.bookmarks = [];
    chatLogger.stop();

    rec.state = 'IDLE';
    rec.isFinalizing = false;
    rec.emergencySaved = false;
    rec.lostTicks = 0;
    rec.stalledSeconds = 0;
    rec.frozenPlayerSeconds = 0;
    rec.lastTotalBytes = 0;
    rec.directSource = 'element';
    rec.startHref = '';
    rec.sessionId = null;
    rec.mediaRecorder = null;
    rec.videoEl = null;
    rec.chunks = [];
    onStateChange?.(getPublicState());
  }

  async function start({ useTabCapture = false } = {}) {
    if (rec.state !== 'IDLE') {
      log.warn(`Blocked start because recorder is currently ${rec.state}`);
      return;
    }

    let stream = null;
    let videoEl = null;
    let directAudioTracks = [];
    let directSource = 'element';
    const isTabMode = Boolean(useTabCapture);

    if (!isTabMode) {
      videoEl = findBestLiveVideo();
      if (!videoEl) {
        onToast('No active video player found on screen. Play the live stream first or use Tab Capture.', 'warn', 'Tab Capture', () => start({ useTabCapture: true }));
        return;
      }

      try {
        const cap = typeof videoEl.captureStream === 'function'
          ? videoEl.captureStream()
          : (typeof videoEl.mozCaptureStream === 'function' ? videoEl.mozCaptureStream() : null);
        if (cap) {
          directAudioTracks = cap.getAudioTracks().filter((t) => t.readyState === 'live');
          const hasLiveVideo = cap.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
          if (hasLiveVideo) {
            stream = cap;
            directSource = 'element';
          } else {
            cap.getVideoTracks().forEach((t) => t.stop());
          }
        }
      } catch (err) {
        log.debug('video.captureStream unavailable, trying direct canvas capture', err);
      }

      if (!stream) {
        const canvasCap = createDirectCanvasStream(videoEl, directAudioTracks);
        if (canvasCap?.stream) {
          stream = canvasCap.stream;
          rec.canvasCleanup = canvasCap.cleanup;
          directSource = 'canvas';
        }
      }

      if (!stream) {
        directAudioTracks.forEach((t) => t.stop());
        onToast('Site blocked direct pixel capture (CORS). Click Tab Capture to record with browser permission.', 'warn', 'Tab Capture', () => start({ useTabCapture: true }));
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
        onToast(`Capture cancelled: ${err?.message || 'Permission required'}`, 'warn');
        return;
      }
    }

    if (!stream || stream.getTracks().length === 0) {
      onToast('No active video stream tracks available to record.', 'warn');
      return;
    }

    const prefs = getPrefs();
    const hasAudio = stream.getAudioTracks().some((t) => t.readyState === 'live');
    const fmt = resolveRecordingFormat(prefs.videoFormat || 'mp4', null, { hasAudio });

    rec.abortController = new AbortController();
    rec.activeStream = stream;
    rec.videoEl = videoEl;
    rec.usedTabCapture = isTabMode;
    rec.directSource = directSource;
    rec.startHref = window.location.href;
    rec.isFinalizing = false;
    rec.emergencySaved = false;
    rec.username = (getUsername?.() || window.location.hostname.replace(/^www\./, '')).trim();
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
    rec.state = 'RECORDING';
    setupAudioAnalyser(stream);
    if (prefs.enableChatLogger !== false) {
      chatLogger.start(rec.startTime);
    }

    const launch = (useMime, allowRetryDefault = true, targetStream = rec.activeStream) => {
      clearTimeout(rec.watchdog);
      clearTimeout(rec.stallWarnTimer);
      const opts = { videoBitsPerSecond: 3500000 };
      if (useMime && MediaRecorder.isTypeSupported(useMime)) {
        opts.mimeType = useMime;
        rec.mimeType = useMime;
      }

      let mr;
      try {
        mr = new MediaRecorder(targetStream, opts);
      } catch (err) {
        if (allowRetryDefault) {
          log.warn(`MediaRecorder failed with ${useMime}, retrying browser default`, err);
          rec.mimeType = 'video/webm';
          rec.ext = 'webm';
          rec.formatLabel = 'WebM';
          launch('', false, targetStream);
          return;
        }
        log.error('MediaRecorder initialization failed', err);
        onToast(`Recorder failed to start: ${err?.message || 'Unsupported stream'}`, 'error');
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
        log.error('MediaRecorder runtime error', ev?.error || ev);
        onToast('Stream encoder error occurred; saving captured buffer.', 'warn');
      };
      mr.onstop = () => {
        if (!mr.__recovering) finalize();
      };

      try {
        mr.start(1000);
      } catch (startErr) {
        log.error('MediaRecorder.start failed', startErr);
        onToast('Could not start stream recorder. Try Tab Capture button.', 'error');
        resetToIdle();
        return;
      }

      rec.watchdog = setTimeout(() => {
        if (rec.state !== 'RECORDING' || rec.chunks.length > 0 || rec.mediaRecorder !== mr) return;

        // Upgrade stalled MSE <video>.captureStream() silently to Direct Canvas 30fps + Audio without popping dialogs
        if (!rec.usedTabCapture && rec.directSource === 'element' && rec.videoEl) {
          const fallbackAudio = rec.activeStream ? rec.activeStream.getAudioTracks().filter((t) => t.readyState === 'live') : [];
          const canvasCap = createDirectCanvasStream(rec.videoEl, fallbackAudio);
          if (canvasCap?.stream) {
            log.warn('0-byte element capture detected at 2.2s; upgrading silently to direct Canvas stream');
            mr.__recovering = true;
            try { mr.stop(); } catch (err) { log.debug('Watchdog stop notice', err); }
            if (rec.activeStream) {
              rec.activeStream.getVideoTracks().forEach((t) => t.stop());
            }
            rec.activeStream = canvasCap.stream;
            rec.canvasCleanup = canvasCap.cleanup;
            rec.directSource = 'canvas';
            setupAudioAnalyser(canvasCap.stream);
            rec.ext = 'webm';
            rec.formatLabel = 'WebM';
            launch('video/webm', false, canvasCap.stream);
            return;
          }
        }

        log.warn('0-byte stream detected at 2.2s, switching to browser-default WebM');
        mr.__recovering = true;
        try { mr.stop(); } catch (err) { log.debug('Watchdog stop notice', err); }
        rec.ext = 'webm';
        rec.formatLabel = 'WebM';
        launch('', false, targetStream);

        rec.stallWarnTimer = setTimeout(() => {
          if (rec.state === 'RECORDING' && rec.chunks.length === 0 && !rec.usedTabCapture) {
            onToast('Direct stream returned 0 B on this player. Click Stop, then use "Tab Capture".', 'warn');
          }
        }, 3500);
      }, 2200);
    };

    launch(rec.mimeType, true, stream);

    const sig = rec.abortController.signal;
    stream.getTracks().forEach((t) => {
      t.addEventListener('ended', () => {
        if (rec.state === 'RECORDING' || rec.state === 'PAUSED') stop('Stream capture ended');
      }, { once: true, signal: sig });
    });

    if (videoEl) {
      videoEl.addEventListener('ended', () => {
        if ((rec.state === 'RECORDING' || rec.state === 'PAUSED') && rec.chunks.length > 0) {
          setTimeout(() => stop('Live stream ended'), 250);
        }
      }, { once: true, signal: sig });

      videoEl.addEventListener('emptied', () => {
        if ((rec.state === 'RECORDING' || rec.state === 'PAUSED') && rec.chunks.length > 0) {
          clearTimeout(rec.emptiedTimer);
          rec.emptiedTimer = setTimeout(() => {
            if ((rec.state === 'RECORDING' || rec.state === 'PAUSED') && (!videoEl.isConnected || videoEl.readyState === 0)) {
              stop('Live stream ended');
            }
          }, 1200);
        }
      }, { signal: sig });
    }

    sendBg({
      type: 'REGISTER_ACTIVE_LIVE',
      sessionId: rec.sessionId,
      modelName: rec.username,
      siteName: platformName,
      startTime: rec.startTime,
      pageUrl: window.location.href
    });

    clearInterval(rec.ticker);
    rec.ticker = setInterval(() => {
      if (rec.state !== 'RECORDING') return;
      rec.elapsedSec = Math.max(0, Math.floor((Date.now() - rec.startTime) / 1000) - rec.pausedTotal);
      rec.audioLevel = sampleAudioLevel();
      const totalBytes = getTotalBytes();
      onStateChange?.(getPublicState());
      sendBg({
        type: 'UPDATE_ACTIVE_LIVE_PROGRESS',
        sessionId: rec.sessionId,
        elapsedSeconds: rec.elapsedSec,
        bytesRecorded: totalBytes,
        formattedSize: formatBytes(totalBytes),
        formattedDuration: formatDuration(rec.elapsedSec),
        status: rec.state
      });

      // Detect SPA navigation / scroll to another live stream URL cleanly -> auto-save current recording first
      if (!rec.usedTabCapture && rec.startHref && window.location.href !== rec.startHref && rec.chunks.length > 0) {
        stop('Switched stream page');
        return;
      }

      if (rec.videoEl && (rec.videoEl.ended || !document.contains(rec.videoEl) || (rec.videoEl.readyState === 0 && rec.videoEl.paused))) {
        rec.lostTicks += 1;
        if (rec.lostTicks >= 2 && (rec.chunks.length > 0 || !rec.usedTabCapture)) {
          stop(rec.chunks.length > 0 ? 'Live stream ended' : '');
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
          stop('Live stream ended');
        }
      }
    }, 1000);

    onStateChange?.(getPublicState());
  }

  function togglePause() {
    if (!rec.mediaRecorder) return;
    if (rec.state === 'RECORDING') {
      rec.mediaRecorder.pause();
      rec.state = 'PAUSED';
      rec.pauseStart = Date.now();
    } else if (rec.state === 'PAUSED') {
      rec.mediaRecorder.resume();
      rec.state = 'RECORDING';
      rec.pausedTotal += Math.floor((Date.now() - rec.pauseStart) / 1000);
    }
    sendBg({ type: 'UPDATE_ACTIVE_LIVE_PROGRESS', sessionId: rec.sessionId, status: rec.state });
    onStateChange?.(getPublicState());
  }

  function stop(reason = '') {
    if (rec.state === 'IDLE' || rec.state === 'SAVING') return;
    rec.state = 'SAVING';
    clearInterval(rec.ticker);
    clearTimeout(rec.watchdog);
    clearTimeout(rec.stallWarnTimer);
    if (reason) onToast(`${reason}. Saving recording...`, 'info');
    onStateChange?.(getPublicState());

    // Fail-safe: guarantee recorder NEVER stays wedged in SAVING if Chromium drops mr.onstop during SPA change
    clearTimeout(rec.finalizeTimer);
    rec.finalizeTimer = setTimeout(() => {
      if (rec.state === 'SAVING' && !rec.isFinalizing) {
        log.warn('MediaRecorder.onstop timeout reached; forcing finalize');
        finalize();
      }
    }, 1200);

    if (rec.mediaRecorder && rec.mediaRecorder.state !== 'inactive') {
      try {
        if (typeof rec.mediaRecorder.requestData === 'function') {
          rec.mediaRecorder.requestData();
        }
        rec.mediaRecorder.stop();
        return;
      } catch (err) {
        log.warn('Live stop fallback triggered', err);
      }
    }
    finalize();
  }

  async function finalize() {
    if (rec.isFinalizing || rec.state === 'IDLE') return;
    rec.isFinalizing = true;
    clearTimeout(rec.finalizeTimer);

    const sid = rec.sessionId;
    const chunks = rec.chunks.slice();
    const duration = rec.elapsedSec;
    const username = rec.username;
    const mime = rec.mimeType || 'video/webm';
    const ext = mime.includes('mp4') ? 'mp4' : (mime.includes('matroska') ? 'mkv' : (rec.ext || 'webm'));
    const formatLabel = rec.formatLabel || 'WebM';
    const startedAt = rec.startTime || Date.now();
    const wasDirect = !rec.usedTabCapture;
    const bookmarksSnapshot = rec.bookmarks.slice();
    const chatMessages = chatLogger.stop();

    resetToIdle();

    if (!chunks.length) {
      onToast(
        wasDirect
          ? 'No frames captured directly. Use the "Tab Capture" button next to Record Live.'
          : 'No recording data captured.',
        'warn'
      );
      return;
    }

    let blob = new Blob(chunks, { type: mime });
    if (mime.includes('webm') && duration > 0 && blob.size > 64) {
      try {
        const headBuf = await blob.slice(0, Math.min(8192, blob.size)).arrayBuffer();
        const patched = patchWebmSeekableDuration(headBuf, duration * 1000);
        if (patched.patched) {
          blob = new Blob([patched.buffer, blob.slice(Math.min(8192, blob.size))], { type: mime });
        }
      } catch (err) {
        log.debug('WebM duration header patch skipped', err);
      }
    }
    const prefsSnapshot = getPrefs() || {};
    const folder = buildFolder(username);
    const fileName = buildDescriptiveFilename({
      platform: platformCode,
      username,
      contentType: 'live',
      mediaKind: 'video',
      postedAt: startedAt,
      ext,
      template: prefsSnapshot.filenameTemplate || ''
    });

    await sendBg({ type: 'REGISTER_PENDING_DOWNLOAD_FOLDER', fileName, folder });
    sendBg({
      type: 'RECORD_MEDIA_HISTORY',
      entry: {
        id: sid,
        filename: fileName,
        folder,
        platform: platformName,
        username,
        kind: 'live',
        bytes: blob.size,
        durationSec: duration,
        sourceUrl: window.location.href,
        timestamp: Date.now()
      }
    });

    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);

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
    await sendBg({ type: 'CREATE_LIVE_SESSION', sessionId: meta.sessionId, metadata: meta });

    if (prefsSnapshot.enableChatLogger !== false && chatMessages.length > 0) {
      const srtText = buildChatSrt(chatMessages);
      if (srtText) {
        const srtName = `${fileName.replace(/\.[^.]+$/, '')}_chat.srt`;
        await sendBg({ type: 'REGISTER_PENDING_DOWNLOAD_FOLDER', fileName: srtName, folder });
        const srtBlob = new Blob([srtText], { type: 'text/plain;charset=utf-8' });
        const srtUrl = URL.createObjectURL(srtBlob);
        const aSrt = document.createElement('a');
        aSrt.href = srtUrl;
        aSrt.download = srtName;
        aSrt.style.display = 'none';
        document.body.appendChild(aSrt);
        aSrt.click();
        aSrt.remove();
        setTimeout(() => URL.revokeObjectURL(srtUrl), 30000);
      }
    }

    if (blob.size <= 48 * 1024 * 1024) {
      const sliceSize = 2 * 1024 * 1024;
      for (let i = 0; i < Math.ceil(blob.size / sliceSize); i++) {
        const b64 = await blobToBase64(blob.slice(i * sliceSize, Math.min(blob.size, (i + 1) * sliceSize)));
        await sendBg({ type: 'APPEND_LIVE_BASE64_CHUNK', sessionId: meta.sessionId, chunk: b64 });
      }
    }

    onToast(`Recording saved (${formatBytes(blob.size)})`, 'success', 'Preview & Trim', () => {
      sendBg({ type: 'OPEN_LIVE_PREVIEW_TAB', sessionId: meta.sessionId });
    });
  }

  function markBookmark(label = '') {
    if (rec.state !== 'RECORDING' && rec.state !== 'PAUSED') return null;
    const sec = rec.elapsedSec;
    const entry = { sec, label: String(label || `Highlight @ ${formatDuration(sec)}`).slice(0, 64) };
    rec.bookmarks.push(entry);
    onStateChange?.(getPublicState());
    return entry;
  }

  async function snapActiveFrame() {
    const v = rec.videoEl || findBestLiveVideo();
    const user = rec.username || getUsername?.() || window.location.hostname.replace(/^www\./, '');
    const res = await snapVideoFrame({
      videoEl: v,
      platform: platformCode,
      username: user,
      folder: buildFolder(user),
      sendBg
    });
    if (res.ok) {
      onToast(`HD Frame Saved (${res.width}x${res.height})`, {
        level: 'success',
        thumbUrl: res.previewUrl,
        metaText: res.filename,
        actions: [{ label: 'Show Folder', onClick: () => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName: res.filename }) }]
      });
    } else {
      onToast(res.error || 'Frame snapshot unavailable', 'warn');
    }
    return res;
  }

  function handleBeforeUnload() {
    if (rec.emergencySaved) return;
    if ((rec.state === 'RECORDING' || rec.state === 'PAUSED' || rec.state === 'SAVING') && rec.chunks.length > 0) {
      rec.emergencySaved = true;
      try {
        const mime = rec.mimeType || 'video/webm';
        const ext = mime.includes('mp4') ? 'mp4' : (mime.includes('matroska') ? 'mkv' : (rec.ext || 'webm'));
        const blob = new Blob(rec.chunks, { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = buildDescriptiveFilename({
          platform: platformCode,
          username: rec.username,
          contentType: 'live',
          mediaKind: 'video',
          postedAt: rec.startTime || Date.now(),
          code: 'Emergency',
          ext,
          template: (getPrefs() || {}).filenameTemplate || ''
        });
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch (err) {
        log.warn('Emergency beforeunload save failed', err);
      }
    }
    if (rec.sessionId) sendBg({ type: 'UNREGISTER_ACTIVE_LIVE', sessionId: rec.sessionId });
  }

  function getPublicState() {
    const muted = rec.videoEl ? (rec.videoEl.muted || rec.videoEl.volume === 0) : false;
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
