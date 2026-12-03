import { formatDuration, formatBytes } from '../shared/format.js';
import { escapeHtml, sanitizeFilename } from '../shared/sanitize.js';
import { buildDescriptiveFilename, buildMediaTargetFolder } from '../shared/filename_builder.js';
import { createLiveStreamRecorder } from '../shared/live_recorder.js';
import {
  attachFloatingBarEnhancements,
  syncRuntimePrefs,
  mountActiveRecBar,
  updateLiveVuMeter,
  appendVideoUtilityButtons
} from '../shared/floating_bar.js';
import { showRichToast } from '../shared/toast_ui.js';
import { bindCommandPaletteShortcut } from '../shared/command_palette.js';
import { createLogger } from '../shared/logger.js';
import { openPickerModal } from '../social/picker_modal.js';

const log = createLogger('universal-ui');

if (!window.__sspUniversalInitialized) {
  window.__sspUniversalInitialized = true;

  const DOWNLOAD_SVG = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>';
  const STACK_SVG = '<svg viewBox="0 0 24 24"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9h-4v4h-2v-4H9V9h4V5h2v4h4v2z"/></svg>';
  const CLOSE_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

  const domainTag = sanitizeFilename(window.location.hostname.replace(/^www\./, ''), 'web', 24);
  let prefs = {
    mediaFolder: 'StreamStudio_Media',
    subfolderByUser: true,
    videoFormat: 'mp4',
    filenameTemplate: '',
    enableChatLogger: true,
    enableWatchlistAlerts: true,
    enableSnapAndCleanLink: true,
    safeBlurMode: false,
    barSkin: 'flat'
  };
  let barVisible = true;

  function sendBg(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (resp) => {
          if (chrome.runtime.lastError) { resolve(null); return; }
          resolve(resp);
        });
      } catch (err) {
        log.debug('sendBg skipped', err);
        resolve(null);
      }
    });
  }

  function loadPrefs() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['userSettings'], (res) => {
        syncRuntimePrefs(res?.userSettings || {}, prefs);
        resolve(prefs);
      });
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.userSettings?.newValue) return;
    syncRuntimePrefs(changes.userSettings.newValue, prefs);
    renderBar();
  });

  function showToast(message, level = 'info', actionText = '', actionCb = null) {
    showRichToast(message, level, actionText, actionCb);
  }

  const liveRecorder = createLiveStreamRecorder({
    platformCode: 'WEB',
    platformName: domainTag,
    platformFolder: 'Web_Streams',
    getPrefs: () => prefs,
    getUsername: () => domainTag,
    sendBg,
    onToast: showToast,
    onStateChange: (recState) => {
      if ((recState.state === 'RECORDING' || recState.state === 'PAUSED') && document.getElementById('digLiveVu')) {
        updateLiveVuMeter(recState);
        return;
      }
      renderBar();
    }
  });

  function scanPageMedia() {
    const items = [];
    const seen = new Set();

    for (const v of document.querySelectorAll('video')) {
      const src = v.currentSrc || v.src || v.querySelector('source')?.src || '';
      if (!src || seen.has(src)) continue;
      if (!src.startsWith('http') && !src.startsWith('blob:')) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `v_${items.length + 1}`, kind: 'video', url: src, thumb: v.poster || '', takenAt: 0 });
    }

    for (const img of document.querySelectorAll('img')) {
      const src = img.currentSrc || img.src || '';
      if (!src || seen.has(src) || !src.startsWith('http')) continue;
      const r = img.getBoundingClientRect();
      if (r.width < 180 || r.height < 140) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `i_${items.length + 1}`, kind: 'image', url: src, thumb: src, takenAt: 0 });
    }
    return items;
  }

  function buildFolder() {
    return buildMediaTargetFolder({
      baseFolder: prefs.mediaFolder || 'StreamStudio_Media',
      platformFolder: 'Web_Streams',
      username: domainTag,
      subfolderByUser: prefs.subfolderByUser
    });
  }

  async function downloadUniversalItem(item, meta) {
    const folder = buildFolder();
    const filename = buildDescriptiveFilename({
      platform: 'WEB',
      username: domainTag,
      contentType: meta.totalCount > 1 ? 'carousel' : (item.kind === 'video' ? 'video' : 'post'),
      slideIndex: item.index || 0,
      totalSlides: meta.totalCount || 1,
      mediaKind: item.kind || 'video',
      postedAt: Date.now(),
      code: item.pk || '',
      ext: item.kind === 'video' ? 'mp4' : 'jpg',
      template: prefs.filenameTemplate
    });

    if (String(item.url).startsWith('blob:')) {
      try {
        const r = await fetch(item.url);
        const blob = await r.blob();
        await sendBg({ type: 'REGISTER_PENDING_DOWNLOAD_FOLDER', fileName: filename, folder });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl; a.download = filename; a.style.display = 'none';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 35000);
        return { ok: true, filename, folder };
      } catch (err) {
        log.warn('Universal blob download failed', err);
      }
    }

    const res = await sendBg({ type: 'DOWNLOAD_MEDIA_DIRECT', url: item.url, folder, filename });
    if (res?.success) return { ok: true, filename, folder };
    return { ok: false, error: res?.error || 'Download failed', filename, folder };
  }

  function openUniversalPicker() {
    const items = scanPageMedia();
    if (!items.length) {
      showToast('No direct video/image URLs found. Click "Record Live" to capture the active stream.', 'warn');
      return;
    }
    openPickerModal({
      title: `Page Media: ${domainTag}`,
      subtitle: `${items.length} detected videos and HD images`,
      username: domainTag,
      typeTag: 'post',
      code: domainTag,
      items,
      folderPreview: buildFolder(),
      onDownloadItem: downloadUniversalItem,
      onToast: showToast,
      onShowFile: (fileName) => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName })
    });
  }

  function renderBar() {
    let bar = document.getElementById('desivdoIgFloatingBar');
    if (!barVisible) {
      bar?.remove();
      return;
    }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'desivdoIgFloatingBar';
      document.body.appendChild(bar);
    }

    const recState = liveRecorder.getPublicState();
    if (recState.state === 'SAVING') {
      bar.innerHTML = '<span style="color:#ffffff;font-size:12px;font-weight:600;padding:2px 8px;">Saving recording...</span>';
      return;
    }

    if (recState.state === 'RECORDING' || recState.state === 'PAUSED') {
      mountActiveRecBar(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
      attachFloatingBarEnhancements(bar, { allowMinimize: false, forceExpanded: true });
      return;
    }

    bar.innerHTML = '';
    const brand = document.createElement('div');
    brand.className = 'dig-float-brand';
    brand.innerHTML = DOWNLOAD_SVG;
    bar.appendChild(brand);

    const bRec = document.createElement('button');
    bRec.type = 'button'; bRec.className = 'dig-pill-btn dig-pill-carousel';
    bRec.innerHTML = '<span class="dig-live-dot"></span><span>Record Stream</span>';
    bRec.addEventListener('click', (e) => { e.stopPropagation(); liveRecorder.start(); });
    bar.appendChild(bRec);

    const bTab = document.createElement('button');
    bTab.type = 'button'; bTab.className = 'dig-pill-btn';
    bTab.innerHTML = '<span>Tab Capture</span>';
    bTab.addEventListener('click', (e) => { e.stopPropagation(); liveRecorder.start({ useTabCapture: true }); });
    bar.appendChild(bTab);

    const bPick = document.createElement('button');
    bPick.type = 'button'; bPick.className = 'dig-pill-btn';
    bPick.innerHTML = `${STACK_SVG}<span>Page Media</span>`;
    bPick.addEventListener('click', (e) => { e.stopPropagation(); openUniversalPicker(); });
    bar.appendChild(bPick);

    appendVideoUtilityButtons(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });

    const bClose = document.createElement('button');
    bClose.type = 'button'; bClose.className = 'dig-pill-btn';
    bClose.title = 'Hide bar';
    bClose.innerHTML = CLOSE_SVG;
    bClose.addEventListener('click', (e) => { e.stopPropagation(); barVisible = false; renderBar(); });
    bar.appendChild(bClose);
    attachFloatingBarEnhancements(bar, { allowMinimize: true, forceExpanded: false });
  }

  bindCommandPaletteShortcut(() => [
    { id: 'rec', title: 'Record Stream', subtitle: 'Capture active web stream', shortcut: 'REC', run: () => liveRecorder.start() },
    { id: 'tab', title: 'Tab Capture', subtitle: 'Record current browser tab with audio', shortcut: 'TAB', run: () => liveRecorder.start({ useTabCapture: true }) },
    { id: 'snap', title: 'Snap HD Video Frame', subtitle: 'Save raw video PNG frame', shortcut: 'PNG', run: () => liveRecorder.snapActiveFrame() },
    { id: 'pick', title: 'Scan Page Media', subtitle: 'Pick images/videos and export ZIP', shortcut: 'ZIP', run: () => openUniversalPicker() }
  ]);

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const recState = liveRecorder.getPublicState();
    if (message.type === 'SSP_GET_PAGE_STATUS') {
      sendResponse({
        success: true,
        kind: 'social',
        platform: `Universal (${domainTag})`,
        postCount: scanPageMedia().length,
        storyTrayCount: 0,
        liveRecState: recState.state,
        prefs
      });
      return true;
    }
    if (message.type === 'SSP_TRIGGER_SOCIAL_ACTION') {
      barVisible = true;
      renderBar();
      if (message.mode === 'picker') openUniversalPicker();
      else if (message.mode === 'tab') liveRecorder.start({ useTabCapture: true });
      else if (recState.state === 'IDLE') liveRecorder.start();
      else liveRecorder.stop('');
      sendResponse({ success: true });
      return true;
    }
    if (message.type === 'REMOTE_STOP_LIVE_RECORDING' && (recState.state === 'RECORDING' || recState.state === 'PAUSED')) {
      if (!message.sessionId || message.sessionId === recState.sessionId) {
        liveRecorder.stop('Stopped from Studio Manager');
        sendResponse({ success: true });
        return true;
      }
    }
    if (message.type === 'REMOTE_PAUSE_RESUME_LIVE_RECORDING' && (recState.state === 'RECORDING' || recState.state === 'PAUSED')) {
      if (!message.sessionId || message.sessionId === recState.sessionId) {
        liveRecorder.togglePause();
        sendResponse({ success: true });
        return true;
      }
    }
  });

  window.addEventListener('beforeunload', () => liveRecorder.handleBeforeUnload());
  window.addEventListener('pagehide', () => liveRecorder.handleBeforeUnload());
  loadPrefs().then(() => renderBar());
}
