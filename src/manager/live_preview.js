import { base64ToUint8Array, formatDuration } from '../shared/format.js';
import { escapeHtml, isSafeHttpUrl, sanitizeFolderPath, sanitizeFilename } from '../shared/sanitize.js';
import { patchWebmSeekableDuration, trimVideoSegmentLocally } from '../shared/video_studio.js';
import { applyAppearancePrefs } from '../shared/theme_prefs.js';
import { createLogger } from '../shared/logger.js';

const log = createLogger('preview');

(async function initPreview() {
  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get('sessionId');
  const localSrcParam = params.get('localSrc');
  const localNameParam = params.get('localName');

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local.get(['userSettings'], (res) => applyAppearancePrefs(res?.userSettings || {}));
  }
  const videoPlayer = document.getElementById('liveVideoPlayer');
  const loadingOverlay = document.getElementById('videoLoadingOverlay');
  const modelNameEl = document.getElementById('modelName');
  const siteSubtitleEl = document.getElementById('siteSubtitle');
  const filePathText = document.getElementById('filePathText');
  const valDuration = document.getElementById('valDuration');
  const valSize = document.getElementById('valSize');
  const valFormat = document.getElementById('valFormat');
  const valDate = document.getElementById('valDate');
  const btnShowInFolder = document.getElementById('btnShowInFolder');
  const btnDownloadAgain = document.getElementById('btnDownloadAgain');
  const btnBackToLive = document.getElementById('btnBackToLive');
  const trimStartInput = document.getElementById('trimStartInput');
  const trimEndInput = document.getElementById('trimEndInput');
  const btnSetTrimIn = document.getElementById('btnSetTrimIn');
  const btnSetTrimOut = document.getElementById('btnSetTrimOut');
  const btnTrimClip = document.getElementById('btnTrimClip');
  const btnFixSeek = document.getElementById('btnFixSeek');
  const studioStatus = document.getElementById('studioStatus');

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
  window.addEventListener('pagehide', revokeBlob);

  function hideOverlay() {
    loadingOverlay.style.opacity = '0';
    setTimeout(() => { loadingOverlay.style.display = 'none'; }, 220);
  }

  function showDiskFallback(meta) {
    loadingOverlay.style.opacity = '1';
    loadingOverlay.style.display = 'flex';
    const sizeText = meta?.fileSizeFormatted ? ` (${escapeHtml(meta.fileSizeFormatted)})` : '';
    loadingOverlay.innerHTML = `
      <p class="overlay-title">Saved to your Downloads folder${sizeText}</p>
      <p class="overlay-sub">Open the saved file below to play large recordings in this viewer, or click Show in folder above.</p>
      <label class="btn-primary" style="margin-top:6px;">
        Open saved file
        <input type="file" id="sspLocalPlay" accept="video/*,.mp4,.mkv,.webm" style="display:none;" />
      </label>
    `;
    document.getElementById('sspLocalPlay')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      revokeBlob();
      activeBlobObj = f;
      activeBlobUrl = URL.createObjectURL(f);
      videoPlayer.src = activeBlobUrl;
      videoPlayer.load();
      videoPlayer.addEventListener('loadedmetadata', () => {
        if (trimEndInput && Number.isFinite(videoPlayer.duration)) {
          trimEndInput.value = String(Math.round(videoPlayer.duration * 10) / 10);
        }
      }, { once: true });
      videoPlayer.play().catch((err) => log.debug('Autoplay prevented on local file', err));
      hideOverlay();
    });
  }

  function renderMeta(meta) {
    modelNameEl.innerText = meta.modelName
      ? `${meta.modelName}${meta.partNumber > 1 ? ` (Part ${meta.partNumber})` : ''}`
      : 'Recorded session';
    siteSubtitleEl.innerText = `Captured locally via ${meta.siteName || 'Stream Studio Pro'}`;
    valDuration.innerText = meta.durationFormatted || '00:00:00';
    valSize.innerText = meta.fileSizeFormatted || '0.0 MB';
    valFormat.innerText = meta.formatLabel || ((meta.mimeType || '').includes('mp4')
      ? 'MP4 (H.264)'
      : ((meta.mimeType || '').includes('matroska') ? 'MKV (Matroska)' : 'WebM'));
    valDate.innerText = new Date(meta.timestamp || Date.now()).toLocaleString('en-US');
    filePathText.innerText = `Downloads/${meta.targetFolder || 'StreamStudio_Sessions'}/${meta.fileName}`;

    if (isSafeHttpUrl(meta.pageUrl)) {
      btnBackToLive.href = meta.pageUrl;
    } else {
      btnBackToLive.style.display = 'none';
    }

    const bmCard = document.getElementById('bookmarksCard');
    const bmList = document.getElementById('bookmarksList');
    if (bmCard && bmList && Array.isArray(meta.bookmarks) && meta.bookmarks.length > 0) {
      bmCard.style.display = 'block';
      bmList.innerHTML = '';
      for (const bm of meta.bookmarks) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'bm-pill num';
        b.innerText = `${formatDuration(bm.sec || 0)} · ${bm.label || 'Highlight'}`;
        b.addEventListener('click', () => {
          const targetSec = Math.max(0, Number(bm.sec) || 0);
          videoPlayer.currentTime = targetSec;
          if (trimStartInput) trimStartInput.value = String(Math.max(0, targetSec - 5));
        });
        bmList.appendChild(b);
      }
    }
  }

  function findFile(meta) {
    chrome.downloads.search({ query: [meta.fileName], limit: 5, orderBy: ['-startTime'] }, (items) => {
      if (items?.[0]) {
        activeDownloadId = items[0].id;
        if (items[0].filename) filePathText.innerText = items[0].filename;
      }
    });
  }

  btnShowInFolder?.addEventListener('click', () => {
    if (typeof chrome === 'undefined' || !chrome.downloads) return;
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

  btnDownloadAgain?.addEventListener('click', () => {
    if (typeof chrome === 'undefined' || !chrome.downloads) return;
    if (activeBlobUrl && activeMetadata) {
      const folder = sanitizeFolderPath(activeMetadata.targetFolder, 'StreamStudio_Sessions');
      const file = sanitizeFilename(activeMetadata.fileName, 'recording.mp4', 120);
      chrome.downloads.download({ url: activeBlobUrl, filename: `${folder}/${file}`, saveAs: true });
    } else if (activeDownloadId) {
      chrome.downloads.show(activeDownloadId);
    }
  });

  function bindStudioControls() {
    btnSetTrimIn?.addEventListener('click', () => {
      if (trimStartInput) trimStartInput.value = String(Math.round((videoPlayer.currentTime || 0) * 10) / 10);
    });

    btnSetTrimOut?.addEventListener('click', () => {
      const val = videoPlayer.currentTime || videoPlayer.duration || 0;
      if (trimEndInput) trimEndInput.value = String(Math.round(val * 10) / 10);
    });

    btnFixSeek?.addEventListener('click', async () => {
      if (!activeBlobObj) {
        if (studioStatus) studioStatus.innerText = 'Load a saved WebM file first using Open saved file.';
        return;
      }
      btnFixSeek.disabled = true;
      try {
        const headLen = Math.min(8192, activeBlobObj.size);
        const headBuf = await activeBlobObj.slice(0, headLen).arrayBuffer();
        const durMs = (Number(videoPlayer.duration) || Number(activeMetadata?.duration) || 0) * 1000;
        const result = patchWebmSeekableDuration(headBuf, durMs);
        if (!result.patched) {
          if (studioStatus) studioStatus.innerText = 'No unsealed WebM Duration header detected (file may already be MP4/seekable).';
          return;
        }
        const fixedBlob = new Blob([result.buffer, activeBlobObj.slice(headLen)], { type: activeBlobObj.type || 'video/webm' });
        const fixedUrl = URL.createObjectURL(fixedBlob);
        const folder = sanitizeFolderPath(activeMetadata?.targetFolder, 'StreamStudio_Sessions');
        const stem = sanitizeFilename((activeMetadata?.fileName || 'recording').replace(/\.[^.]+$/, ''), 'recording', 90);
        const outName = `${stem}_seekfixed.webm`;
        chrome.downloads.download({ url: fixedUrl, filename: `${folder}/${outName}`, saveAs: false });
        setTimeout(() => URL.revokeObjectURL(fixedUrl), 30000);
        if (studioStatus) studioStatus.innerText = `Saved ${outName}`;
      } catch (err) {
        if (studioStatus) studioStatus.innerText = err?.message || 'Header repair failed';
      } finally {
        btnFixSeek.disabled = false;
      }
    });

    btnTrimClip?.addEventListener('click', async () => {
      if (!activeBlobUrl) {
        if (studioStatus) studioStatus.innerText = 'Load a saved video first to trim locally.';
        return;
      }
      const startSec = Math.max(0, Number(trimStartInput?.value) || 0);
      const endSec = Math.max(0, Number(trimEndInput?.value) || 0);
      btnTrimClip.disabled = true;
      if (studioStatus) studioStatus.innerText = 'Rendering local trim (0%)...';
      try {
        const res = await trimVideoSegmentLocally({
          sourceUrl: activeBlobUrl,
          startSec,
          endSec,
          preferredFormat: 'mp4',
          onProgress: (pct) => {
            if (studioStatus) studioStatus.innerText = `Rendering local trim (${pct}%)...`;
          }
        });
        const outUrl = URL.createObjectURL(res.blob);
        const folder = sanitizeFolderPath(activeMetadata?.targetFolder, 'StreamStudio_Sessions');
        const stem = sanitizeFilename((activeMetadata?.fileName || 'clip').replace(/\.[^.]+$/, ''), 'clip', 90);
        const outName = `${stem}_trim.${res.ext}`;
        chrome.downloads.download({ url: outUrl, filename: `${folder}/${outName}`, saveAs: false });
        setTimeout(() => URL.revokeObjectURL(outUrl), 30000);
        if (studioStatus) studioStatus.innerText = `Saved ${outName}`;
      } catch (err) {
        if (studioStatus) studioStatus.innerText = err?.message || 'Local trim failed';
      } finally {
        btnTrimClip.disabled = false;
      }
    });
  }

  bindStudioControls();

  if (localSrcParam && localSrcParam.startsWith('blob:')) {
    activeBlobUrl = localSrcParam;
    try {
      const r = await fetch(localSrcParam);
      if (r.ok) activeBlobObj = await r.blob();
    } catch (err) {
      log.debug('Local blob read skipped', err);
    }
    const meta = {
      modelName: localNameParam || 'Local Video Trim',
      siteName: 'Local File Drop',
      durationFormatted: 'Ready',
      fileSizeFormatted: 'Local',
      formatLabel: 'Local Video',
      fileName: sanitizeFilename(localNameParam || 'local_video.mp4', 'local_video.mp4', 120),
      targetFolder: 'StreamStudio_Sessions',
      timestamp: Date.now()
    };
    activeMetadata = meta;
    renderMeta(meta);
    videoPlayer.src = localSrcParam;
    videoPlayer.load();
    videoPlayer.addEventListener('loadedmetadata', () => {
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

  if (!sessionId || typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    showDiskFallback(null);
    return;
  }

  try {
    const [store, metaRes] = await Promise.all([
      new Promise((r) => chrome.storage.local.get([`live_meta_${sessionId}`, 'latest_live_meta'], r)),
      new Promise((r) => chrome.runtime.sendMessage({ type: 'GET_LIVE_SESSION_META', sessionId }, (res) => r(chrome.runtime.lastError ? null : res)))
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

    const mime = meta.mimeType || 'video/webm';
    const playableMime = mime.toLowerCase().includes('matroska') ? 'video/webm' : mime;

    if (totalChunks > 0) {
      const maxChunks = Math.min(totalChunks, 32);
      const arrays = [];
      for (let i = 0; i < maxChunks; i++) {
        const chunk = await new Promise((resolve) => {
          chrome.runtime.sendMessage({ type: 'GET_LIVE_SESSION_CHUNK', sessionId, index: i }, (res) => resolve(chrome.runtime.lastError ? null : res));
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
        videoPlayer.addEventListener('loadedmetadata', () => {
          if (trimEndInput && Number.isFinite(videoPlayer.duration) && videoPlayer.duration > 0) {
            trimEndInput.value = String(Math.round(videoPlayer.duration * 10) / 10);
          } else if (trimEndInput && meta.duration) {
            trimEndInput.value = String(meta.duration);
          }
          hideOverlay();
        }, { once: true });
        videoPlayer.addEventListener('loadeddata', hideOverlay, { once: true });
        videoPlayer.addEventListener('canplay', hideOverlay, { once: true });
        videoPlayer.addEventListener('error', () => showDiskFallback(meta), { once: true });
        return;
      }
    }
    showDiskFallback(meta);
  } catch (err) {
    log.warn('Preview load fell back to disk', err);
    showDiskFallback(activeMetadata);
  }
})();
