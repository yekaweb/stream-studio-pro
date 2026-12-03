import { createLogger } from '../shared/logger.js';

const log = createLogger('compositor');
const CANVAS_W = 1280;
const CANVAS_H = 720;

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
    fit = 'contain',
    radius = 14,
    label = '',
    placeholder = 'Camera is off',
    borderColor = '#262626',
    mirror = false
  } = opts;

  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = '#111111';
  ctx.fill();
  ctx.clip();

  if (video && video.videoWidth > 0 && video.videoHeight > 0) {
    const boxRatio = w / h;
    const vidRatio = video.videoWidth / video.videoHeight;
    let dw, dh, dx, dy;

    if (fit === 'cover') {
      if (vidRatio > boxRatio) {
        dh = h; dw = h * vidRatio; dx = x - (dw - w) / 2; dy = y;
      } else {
        dw = w; dh = w / vidRatio; dx = x; dy = y - (dh - h) / 2;
      }
    } else if (vidRatio > boxRatio) {
      dw = w; dh = w / vidRatio; dx = x; dy = y + (h - dh) / 2;
    } else {
      dh = h; dw = h * vidRatio; dx = x + (w - dw) / 2; dy = y;
    }

    if (mirror) {
      ctx.translate(x + w, y);
      ctx.scale(-1, 1);
      ctx.drawImage(video, w - (dx - x) - dw, dy - y, dw, dh);
    } else {
      ctx.drawImage(video, dx, dy, dw, dh);
    }
  } else {
    ctx.fillStyle = '#141414';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#222222';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2 - 12, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#949494';
    ctx.font = '600 16px "Inter", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(placeholder, x + w / 2, y + h / 2 + 44);
  }

  if (label) {
    ctx.font = '600 14px "Inter", "Segoe UI", sans-serif';
    const textW = Math.min(ctx.measureText(label).width + 24, w - 24);
    const px = x + 12;
    const py = y + h - 38;
    drawRoundedRectPath(ctx, px, py, textW, 26, 13);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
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

export function createCanvasCompositor(collectStreams) {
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
    let el = kind === 'remote' ? remoteFeedVideo : localFeedVideo;
    if (!el) {
      el = document.createElement('video');
      el.dataset.desivdoHiddenFeed = '1';
      el.muted = true;
      el.playsInline = true;
      el.autoplay = true;
      el.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:2px;height:2px;opacity:0;pointer-events:none;';
      (document.body || document.documentElement).appendChild(el);
      if (kind === 'remote') remoteFeedVideo = el;
      else localFeedVideo = el;
    }
    return el;
  }

  function syncFeeds(streams) {
    if (streams.remoteVideoTrack) {
      const el = ensureHiddenVideo('remote');
      if (boundRemoteTrackId !== streams.remoteVideoTrack.id) {
        boundRemoteTrackId = streams.remoteVideoTrack.id;
        el.srcObject = new MediaStream([streams.remoteVideoTrack]);
        el.play().catch((err) => log.debug('Remote feed autoplay notice', err));
      }
    } else if (remoteFeedVideo && boundRemoteTrackId) {
      boundRemoteTrackId = null;
      remoteFeedVideo.srcObject = null;
    }

    if (streams.localVideoTrack) {
      const el = ensureHiddenVideo('local');
      if (boundLocalTrackId !== streams.localVideoTrack.id) {
        boundLocalTrackId = streams.localVideoTrack.id;
        el.srcObject = new MediaStream([streams.localVideoTrack]);
        el.play().catch((err) => log.debug('Local feed autoplay notice', err));
      }
    } else if (localFeedVideo && boundLocalTrackId) {
      boundLocalTrackId = null;
      localFeedVideo.srcObject = null;
    }
  }

  function getDrawable(kind, streams) {
    const feed = kind === 'remote' ? remoteFeedVideo : localFeedVideo;
    if (feed && feed.readyState >= 2 && feed.videoWidth > 0 && feed.videoHeight > 0) return feed;
    const domEl = kind === 'remote' ? streams.domRemoteVideoEl : streams.domLocalVideoEl;
    if (domEl && domEl.readyState >= 2 && domEl.videoWidth > 0 && domEl.videoHeight > 0) return domEl;
    return null;
  }

  function renderFrame(config) {
    if (!ctx) return;
    const streams = collectStreams();
    syncFeeds(streams);
    const remoteVid = getDrawable('remote', streams);
    const localVid = getDrawable('local', streams);

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    const friendLabel = config.contactName || 'Remote';

    if (config.videoMode === 'both_sbs') {
      const pad = 16;
      const gap = 14;
      const tileW = (CANVAS_W - pad * 2 - gap) / 2;
      const tileH = CANVAS_H - pad * 2;
      drawVideoInBox(ctx, remoteVid, pad, pad, tileW, tileH, {
        fit: 'contain', radius: 14, label: friendLabel, placeholder: `${friendLabel} camera is off`, borderColor: '#262626'
      });
      drawVideoInBox(ctx, localVid, pad + tileW + gap, pad, tileW, tileH, {
        fit: 'contain', radius: 14, label: 'You', placeholder: 'Your camera is off', borderColor: '#262626'
      });
    } else if (config.videoMode === 'both_pip') {
      drawVideoInBox(ctx, remoteVid, 0, 0, CANVAS_W, CANVAS_H, {
        fit: 'contain', radius: 0, label: '', placeholder: `Waiting for ${friendLabel} video...`, borderColor: null
      });
      drawVideoInBox(ctx, localVid, CANVAS_W - 332, CANVAS_H - 212, 310, 190, {
        fit: 'cover', radius: 14, label: 'You', placeholder: 'Camera off', borderColor: '#333333'
      });
    } else if (config.videoMode === 'local_only') {
      drawVideoInBox(ctx, localVid, 0, 0, CANVAS_W, CANVAS_H, {
        fit: 'contain', radius: 0, label: '', placeholder: 'Your camera is off', borderColor: null
      });
    } else {
      drawVideoInBox(ctx, remoteVid, 0, 0, CANVAS_W, CANVAS_H, {
        fit: 'contain', radius: 0, label: '', placeholder: `Waiting for ${friendLabel} video...`, borderColor: null
      });
    }
  }

  function initCanvasTrack(streams) {
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = CANVAS_W;
      canvas.height = CANVAS_H;
      canvas.dataset.desivdoHiddenCanvas = '1';
      canvas.style.cssText = 'position:fixed;bottom:0;left:0;width:2px;height:2px;opacity:0.001;pointer-events:none;z-index:-1;';
      (document.body || document.documentElement).appendChild(canvas);
      ctx = canvas.getContext('2d', { alpha: false });
    } else if (!document.contains(canvas)) {
      (document.body || document.documentElement).appendChild(canvas);
    }
    syncFeeds(streams);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    videoTrack = canvas.captureStream(30).getVideoTracks()[0];
    return videoTrack;
  }

  function requestFrameNow(config) {
    renderFrame(config);
    try {
      videoTrack?.requestFrame?.();
    } catch (err) {
      log.debug('requestFrame skipped', err);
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
      const pipWin = window.documentPictureInPicture?.window;
      if (pipWin && !pipWin.closed && typeof pipWin.requestAnimationFrame === 'function') {
        pipRafId = pipWin.requestAnimationFrame(pipRafStep);
      } else {
        pipRafId = null;
      }
    };
    const pipWin = window.documentPictureInPicture?.window;
    if (pipWin && !pipWin.closed && typeof pipWin.requestAnimationFrame === 'function') {
      pipRafId = pipWin.requestAnimationFrame(pipRafStep);
    }

    renderFrame(getConfigFn());
  }

  function stopLoop() {
    if (drawTimer) { clearInterval(drawTimer); drawTimer = null; }
    if (drawRafId) { window.cancelAnimationFrame(drawRafId); drawRafId = null; }
    if (pipRafId) {
      try {
        const pipWin = window.documentPictureInPicture?.window;
        if (pipWin && !pipWin.closed) pipWin.cancelAnimationFrame(pipRafId);
      } catch (err) {
        log.debug('PiP cancelAnimationFrame skipped', err);
      }
      pipRafId = null;
    }
  }

  return { initCanvasTrack, startLoop, stopLoop, requestFrameNow, syncFeeds };
}
