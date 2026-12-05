import { createWindowBridge } from '../shared/bridge.js';
import { formatDuration, formatBytes } from '../shared/format.js';
import { escapeHtml } from '../shared/sanitize.js';
import { buildDescriptiveFilename, buildMediaTargetFolder } from '../shared/filename_builder.js';
import { createLiveStreamRecorder } from '../shared/live_recorder.js';
import {
  attachFloatingBarEnhancements,
  syncRuntimePrefs,
  mountActiveRecBar,
  updateLiveVuMeter,
  appendVideoUtilityButtons,
  initCardHoverOverlay,
  initVideoPlayerScrubber
} from '../shared/floating_bar.js';
import { showRichToast } from '../shared/toast_ui.js';
import { bindCommandPaletteShortcut } from '../shared/command_palette.js';
import { createLogger } from '../shared/logger.js';
import { parseTikTokRoute } from './media_extractor.js';
import { openPickerModal } from '../social/picker_modal.js';

const log = createLogger('tiktok-ui');

if (!window.__sspTikTokUiInitialized) {
  window.__sspTikTokUiInitialized = true;

  const bridge = createWindowBridge('SSP_TIKTOK_BRIDGE', 'ISOLATED', 'data-ssp-tiktok-nonce');
  const DOWNLOAD_SVG = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>';
  const STACK_SVG = '<svg viewBox="0 0 24 24"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9h-4v4h-2v-4H9V9h4V5h2v4h4v2z"/></svg>';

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
  let vaultCounts = { itemCount: 0, storyCount: 0 };
  const pendingResolvers = new Map();
  let reqSeq = 1;
  let lastFloatingSignature = '';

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
    lastFloatingSignature = '';
    syncFloatingRouteBar();
  });

  function requestMain(type, payload = {}, timeoutMs = 8000) {
    return new Promise((resolve) => {
      const requestId = `ttreq_${Date.now()}_${reqSeq++}`;
      const timer = setTimeout(() => { pendingResolvers.delete(requestId); resolve(null); }, timeoutMs);
      pendingResolvers.set(requestId, (data) => { clearTimeout(timer); pendingResolvers.delete(requestId); resolve(data); });
      bridge.post(type, { ...payload, requestId });
    });
  }

  bridge.onMessage((type, payload) => {
    if (type === 'TT_VAULT_UPDATED') {
      vaultCounts.itemCount = payload.itemCount || vaultCounts.itemCount;
      vaultCounts.storyCount = payload.storyCount || vaultCounts.storyCount;
      return;
    }
    if (type === 'TT_MEDIA_RESOLVED' && payload.requestId && pendingResolvers.has(payload.requestId)) {
      pendingResolvers.get(payload.requestId)(payload);
    }
  });

  function showToast(message, level = 'info', actionText = '', actionCb = null) {
    showRichToast(message, level, actionText, actionCb);
  }

  function buildTargetFolder(username) {
    return buildMediaTargetFolder({
      baseFolder: prefs.mediaFolder || 'StreamStudio_Media',
      platformFolder: 'TikTok',
      username,
      subfolderByUser: prefs.subfolderByUser
    });
  }

  async function downloadTikTokItem(item, meta) {
    const folder = buildTargetFolder(meta.username);
    const filename = buildDescriptiveFilename({
      platform: 'TT',
      username: meta.username || 'tiktok_user',
      contentType: meta.typeTag || 'video',
      slideIndex: item.index || 0,
      totalSlides: meta.totalCount || 1,
      mediaKind: item.kind || 'video',
      postedAt: item.takenAt || meta.postedAt || 0,
      code: meta.code || item.pk || '',
      ext: item.kind === 'video' ? 'mp4' : 'jpg',
      template: prefs.filenameTemplate
    });

    // Try authenticated in-page fetch FIRST (TikTok CDN checks cookies + Referer!)
    try {
      const r = await fetch(item.url, { credentials: 'include' });
      if (r.ok) {
        const blob = await r.blob();
        if (blob && blob.size > 512) {
          await sendBg({ type: 'REGISTER_PENDING_DOWNLOAD_FOLDER', fileName: filename, folder });
          const blobUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = blobUrl; a.download = filename; a.style.display = 'none';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 35000);
          return { ok: true, filename, folder };
        }
      }
    } catch (err) {
      log.debug('In-page TikTok fetch fallback to downloads API', err);
    }

    const res = await sendBg({ type: 'DOWNLOAD_MEDIA_DIRECT', url: item.url, folder, filename });
    if (res?.success) return { ok: true, filename, folder };
    return { ok: false, error: res?.error || 'Download failed', filename, folder };
  }

  function extractItemIdFromContainer(container) {
    if (container) {
      const links = container.querySelectorAll('a[href*="/video/"], a[href*="/photo/"], a[href*="/story/"]');
      for (const a of links) {
        const m = (a.getAttribute('href') || '').match(/\/(?:video|photo|story)\/(\d{6,})/);
        if (m?.[1]) return m[1];
      }
      const xg = container.querySelector('[id^="xgwrapper-"], video');
      const idAttr = xg?.id || container.dataset?.itemId || '';
      const mId = idAttr.match(/(\d{15,22})/);
      if (mId?.[1]) return mId[1];
    }
    return parseTikTokRoute(window.location.pathname).itemId || '';
  }

  function extractUsernameFromContainer(container) {
    if (container) {
      for (const a of container.querySelectorAll('a[href^="/@"]')) {
        const m = (a.getAttribute('href') || '').match(/^\/@([^/?#]+)/);
        if (m?.[1]) return m[1];
      }
    }
    return parseTikTokRoute(window.location.pathname).username || 'tiktok_user';
  }

  function findBestVisibleContainer() {
    const candidates = Array.from(document.querySelectorAll('article, [data-e2e="recommend-list-item-container"], [data-e2e="browse-video"], [data-e2e="detail-video"], div[class*="DivItemContainer"]'));
    let best = null;
    let bestScore = 0;
    const vh = window.innerHeight || 800;
    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      if (r.width < 160 || r.height < 160) continue;
      const visibleH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      if (visibleH > bestScore) { bestScore = visibleH; best = el; }
    }
    return best || document.body;
  }

  function openTikTokPicker(opts) {
    openPickerModal({
      ...opts,
      folderPreview: buildTargetFolder(opts.username),
      onDownloadItem: downloadTikTokItem,
      onToast: showToast,
      onShowFile: (fileName) => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName })
    });
  }

  async function handleTikTokSave(container, itemIdHint = '', actionMode = 'single', btnEl = null) {
    const targetBox = container || findBestVisibleContainer();
    const itemId = itemIdHint || extractItemIdFromContainer(targetBox);
    const fallbackUser = extractUsernameFromContainer(targetBox);
    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) { btnEl.disabled = true; btnEl.innerText = 'Loading...'; }

    try {
      const linkHref = targetBox?.querySelector?.('a[href*="/video/"], a[href*="/photo/"]')?.href || '';
      if (actionMode === 'thumb' && targetBox) {
        const coverImg = targetBox.querySelector('img[src]')?.src || '';
        let thumbUrl = coverImg;
        if (!thumbUrl && itemId) {
          const res = await requestMain('TT_CMD_RESOLVE_ITEM', { itemId, itemUrl: linkHref });
          thumbUrl = res?.data?.items?.[0]?.thumb || '';
        }
        if (!thumbUrl) {
          showToast('No visible cover image found on this card.', 'warn');
          return;
        }
        const dl = await downloadTikTokItem(
          { index: 0, pk: itemId || String(Date.now()), kind: 'image', url: thumbUrl, thumb: thumbUrl, takenAt: 0 },
          { username: fallbackUser, typeTag: 'cover', code: itemId || String(Date.now()), postedAt: 0, totalCount: 1 }
        );
        if (dl.ok) {
          showToast(`Saved cover ${dl.filename}`, 'success', 'Show File', () => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName: dl.filename }));
        } else {
          showToast(`Cover save failed: ${dl.error || ''}`, 'warn');
        }
        return;
      }

      let rec = null;
      if (itemId) {
        const res = await requestMain('TT_CMD_RESOLVE_ITEM', { itemId, itemUrl: linkHref });
        if (res?.ok && res.data) rec = res.data;
      }

      // DOM <video> direct fallback if API metadata wasn't intercepted yet
      if (!rec && targetBox) {
        const vid = targetBox.querySelector('video');
        const src = vid?.currentSrc || vid?.src || vid?.querySelector('source')?.src || '';
        if (src && (src.startsWith('http') || src.startsWith('blob:'))) {
          rec = {
            id: itemId || String(Date.now()),
            username: fallbackUser,
            postType: 'video',
            takenAt: 0,
            items: [{ index: 0, pk: itemId || String(Date.now()), kind: 'video', url: src, thumb: '', takenAt: 0 }]
          };
        }
      }

      if (!rec?.items?.length) {
        showToast('Play or scroll onto this TikTok briefly, then click Save HD again.', 'warn');
        return;
      }

      const typeTag = rec.items.length > 1 ? 'slideshow' : (rec.postType || 'video');

      if (actionMode === 'picker' && rec.items.length > 1) {
        openTikTokPicker({
          title: `TikTok Slideshow: @${rec.username}`,
          subtitle: `${rec.items.length} slides`,
          username: rec.username,
          typeTag,
          code: rec.id,
          postedAt: rec.takenAt || 0,
          items: rec.items
        });
        return;
      }

      const target = rec.items[0];
      const dl = await downloadTikTokItem(target, {
        username: rec.username,
        typeTag,
        code: rec.id,
        postedAt: target.takenAt || rec.takenAt || 0,
        totalCount: rec.items.length
      });

      if (dl.ok) {
        if (rec.items.length > 1) {
          showToast(`Saved slide 1/${rec.items.length} to ${dl.folder}`, 'success', `Pick Slides (${rec.items.length})`, () => openTikTokPicker({
            title: `TikTok Slideshow: @${rec.username}`,
            subtitle: `${rec.items.length} slides`,
            username: rec.username,
            typeTag,
            code: rec.id,
            postedAt: rec.takenAt || 0,
            items: rec.items
          }));
        } else {
          showToast(`Saved ${dl.filename}`, 'success', 'Show File', () => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName: dl.filename }));
        }
      } else {
        showToast(`Save failed: ${dl.error || ''}`, 'warn');
      }
    } finally {
      if (btnEl) { btnEl.disabled = false; btnEl.innerHTML = origHtml; }
    }
  }

  async function handleTikTokStory(actionMode = 'single', btnEl = null) {
    const route = parseTikTokRoute(window.location.pathname);
    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) { btnEl.disabled = true; btnEl.innerText = 'Loading...'; }
    try {
      const res = await requestMain('TT_CMD_RESOLVE_STORY', { username: route.username || '' });
      const pack = res?.data;
      if (!pack?.items?.length) {
        await handleTikTokSave(findBestVisibleContainer(), route.itemId, actionMode);
        return;
      }
      if (actionMode === 'picker') {
        openTikTokPicker({
          title: `TikTok Stories: @${pack.username}`,
          subtitle: `${pack.items.length} items`,
          username: pack.username,
          typeTag: 'story',
          code: pack.username,
          postedAt: pack.items[0]?.takenAt || 0,
          items: pack.items
        });
        return;
      }
      const dl = await downloadTikTokItem(pack.items[0], {
        username: pack.username,
        typeTag: 'story',
        code: pack.items[0].pk,
        postedAt: pack.items[0].takenAt || 0,
        totalCount: pack.items.length
      });
      if (dl.ok) showToast(`Saved ${dl.filename}`, 'success', 'Show File', () => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName: dl.filename }));
    } finally {
      if (btnEl) { btnEl.disabled = false; btnEl.innerHTML = origHtml; }
    }
  }

  // Unified Hardened Live Stream Recorder (supports CORS/MSE Tab Capture fallback)
  function detectTikTokLiveUsername() {
    const routeUser = parseTikTokRoute(window.location.pathname).username;
    if (routeUser && routeUser !== 'tiktok_live') return routeUser;
    const domEl = document.querySelector('[data-e2e="live-author-name"], [data-e2e="user-profile-live-name"], [class*="SpanNickname"], [class*="AuthorTitle"] a[href^="/@"]');
    const txt = (domEl?.getAttribute?.('href')?.match(/^\/@([^/?#]+)/)?.[1] || domEl?.textContent || '').trim();
    return txt || extractUsernameFromContainer(document.body) || 'tiktok_live';
  }

  const liveRecorder = createLiveStreamRecorder({
    platformCode: 'TT',
    platformName: 'TikTok Live',
    platformFolder: 'TikTok',
    getPrefs: () => prefs,
    getUsername: detectTikTokLiveUsername,
    sendBg,
    onToast: showToast,
    onStateChange: () => {
      syncFloatingRouteBar();
    }
  });

  function initTikTokHoverOverlay() {
    initCardHoverOverlay({
      selector: '[data-e2e="recommend-list-item-container"], [data-e2e="browse-video"], [data-e2e="user-post-item"], [data-e2e="search_video-item"], [data-e2e="search_top-item"], div[class*="DivItemContainer"], div[class*="DivVideoWrapper"]',
      isEnabled: () => parseTikTokRoute(window.location.pathname).kind !== 'live',
      downloadSvg: DOWNLOAD_SVG,
      stackSvg: STACK_SVG,
      getCardMeta: (container) => {
        if (!container.querySelector('video, img')) return null;
        const itemId = extractItemIdFromContainer(container);
        const isPhotoMode = Boolean(container.querySelector('[class*="Photo"], .swiper-wrapper, a[href*="/photo/"]'));
        return {
          itemId,
          isMulti: isPhotoMode,
          placement: 'bottom-center',
          singleLabel: isPhotoMode ? 'Save Slide' : 'Save HD',
          singleTitle: 'Fetch & download full TikTok video without opening',
          secondaryLabel: 'Cover',
          secondaryMode: 'thumb',
          secondaryTitle: 'Download visible cover thumbnail',
          multiLabel: 'All Slides'
        };
      },
      onAction: (card, itemId, mode, btn) => handleTikTokSave(card, itemId, mode, btn)
    });
  }

  function syncFloatingRouteBar() {
    const route = parseTikTokRoute(window.location.pathname);
    const recState = liveRecorder.getPublicState();
    const sig = `${route.kind}:${route.itemId || route.username || ''}:${recState.state}`;
    const existing = document.getElementById('desivdoIgFloatingBar');
    if (existing && lastFloatingSignature === sig) {
      if (recState.state === 'RECORDING' || recState.state === 'PAUSED') {
        updateLiveVuMeter(recState);
      }
      return;
    }
    lastFloatingSignature = sig;
    existing?.remove();

    const bar = document.createElement('div');
    bar.id = 'desivdoIgFloatingBar';

    if (route.kind === 'live' || recState.state !== 'IDLE') {
      if (recState.state === 'SAVING') {
        bar.innerHTML = '<span style="color:#ffffff;font-size:12px;font-weight:600;padding:2px 8px;">Saving TikTok Live...</span>';
      } else if (recState.state === 'RECORDING' || recState.state === 'PAUSED') {
        mountActiveRecBar(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
      } else {
        const brand = document.createElement('div'); brand.className = 'dig-float-brand'; brand.innerHTML = DOWNLOAD_SVG; bar.appendChild(brand);
        const bStart = document.createElement('button'); bStart.type = 'button'; bStart.className = 'dig-pill-btn dig-pill-carousel';
        bStart.innerHTML = `<span class="dig-live-dot"></span><span>Record Live (@${escapeHtml(route.username || 'TikTok')})</span>`;
        bStart.addEventListener('click', (e) => { e.stopPropagation(); liveRecorder.start(); }); bar.appendChild(bStart);

        const bTab = document.createElement('button'); bTab.type = 'button'; bTab.className = 'dig-pill-btn';
        bTab.innerHTML = '<span>Tab Capture</span>';
        bTab.title = 'Capture current browser tab video + audio (recommended for protected live streams)';
        bTab.addEventListener('click', (e) => { e.stopPropagation(); liveRecorder.start({ useTabCapture: true }); }); bar.appendChild(bTab);
      }
      document.body.appendChild(bar);
      attachFloatingBarEnhancements(bar, { allowMinimize: recState.state === 'IDLE', forceExpanded: recState.state !== 'IDLE' });
      return;
    }

    const brand = document.createElement('div'); brand.className = 'dig-float-brand'; brand.innerHTML = DOWNLOAD_SVG; bar.appendChild(brand);
    if (route.kind === 'story') {
      const b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'dig-pill-btn'; b1.innerHTML = `${DOWNLOAD_SVG}<span>Save Story</span>`;
      b1.addEventListener('click', (e) => { e.stopPropagation(); handleTikTokStory('single', b1); }); bar.appendChild(b1);
      const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'dig-pill-btn dig-pill-carousel'; b2.innerHTML = `${STACK_SVG}<span>All Stories</span>`;
      b2.addEventListener('click', (e) => { e.stopPropagation(); handleTikTokStory('picker', b2); }); bar.appendChild(b2);
    } else if (route.kind === 'photo') {
      const b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'dig-pill-btn'; b1.innerHTML = `${DOWNLOAD_SVG}<span>Save Slide</span>`;
      b1.addEventListener('click', (e) => { e.stopPropagation(); handleTikTokSave(findBestVisibleContainer(), route.itemId, 'single', b1); }); bar.appendChild(b1);
      const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'dig-pill-btn dig-pill-carousel'; b2.innerHTML = `${STACK_SVG}<span>All Slides</span>`;
      b2.addEventListener('click', (e) => { e.stopPropagation(); handleTikTokSave(findBestVisibleContainer(), route.itemId, 'picker', b2); }); bar.appendChild(b2);
    } else {
      const b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'dig-pill-btn'; b1.innerHTML = `${DOWNLOAD_SVG}<span>Save TikTok HD</span>`;
      b1.addEventListener('click', (e) => { e.stopPropagation(); handleTikTokSave(findBestVisibleContainer(), route.itemId, 'single', b1); }); bar.appendChild(b1);
      const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'dig-pill-btn dig-pill-carousel'; b2.innerHTML = `${STACK_SVG}<span>Pick Slides</span>`;
      b2.addEventListener('click', (e) => { e.stopPropagation(); handleTikTokSave(findBestVisibleContainer(), route.itemId, 'picker', b2); }); bar.appendChild(b2);
    }
    appendVideoUtilityButtons(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
    document.body.appendChild(bar);
    attachFloatingBarEnhancements(bar, { allowMinimize: true, forceExpanded: false });
  }

  bindCommandPaletteShortcut(() => [
    { id: 'save', title: 'Save Current TikTok Video / Photo Mode', subtitle: 'Download HD watermark-free media', shortcut: 'DL', run: () => handleCurrentRouteAction('single') },
    { id: 'pick', title: 'Pick Slides & Export ZIP', subtitle: 'Choose slideshow photos cleanly', shortcut: 'ZIP', run: () => handleCurrentRouteAction('picker') },
    { id: 'rec', title: 'Record TikTok Live', subtitle: 'Capture active live broadcast', shortcut: 'REC', run: () => liveRecorder.start() },
    { id: 'snap', title: 'Snap HD Video Frame', subtitle: 'Capture raw video PNG frame', shortcut: 'PNG', run: () => liveRecorder.snapActiveFrame() }
  ]);

  function handleCurrentRouteAction(mode = 'single') {
    const route = parseTikTokRoute(window.location.pathname);
    const recState = liveRecorder.getPublicState();
    if (route.kind === 'live') { if (recState.state === 'IDLE') liveRecorder.start(); else liveRecorder.stop(''); return; }
    if (route.kind === 'story') { handleTikTokStory(mode); return; }
    handleTikTokSave(findBestVisibleContainer(), route.itemId, mode);
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const recState = liveRecorder.getPublicState();
    if (message.type === 'SSP_GET_PAGE_STATUS') {
      sendResponse({
        success: true,
        kind: 'social',
        platform: 'TikTok',
        route: parseTikTokRoute(window.location.pathname),
        postCount: vaultCounts.itemCount,
        storyTrayCount: vaultCounts.storyCount,
        liveRecState: recState.state,
        prefs
      });
      return true;
    }
    if (message.type === 'SSP_TRIGGER_SOCIAL_ACTION') { handleCurrentRouteAction(message.mode || 'single'); sendResponse({ success: true }); return true; }
    if (message.type === 'REMOTE_STOP_LIVE_RECORDING' && (recState.state === 'RECORDING' || recState.state === 'PAUSED')) {
      if (!message.sessionId || message.sessionId === recState.sessionId) { liveRecorder.stop('Stopped from Studio Manager'); sendResponse({ success: true }); return true; }
    }
    if (message.type === 'REMOTE_PAUSE_RESUME_LIVE_RECORDING' && (recState.state === 'RECORDING' || recState.state === 'PAUSED')) {
      if (!message.sessionId || message.sessionId === recState.sessionId) { liveRecorder.togglePause(); sendResponse({ success: true, status: recState.state }); return true; }
    }
  });

  window.addEventListener('beforeunload', () => liveRecorder.handleBeforeUnload());
  window.addEventListener('pagehide', () => liveRecorder.handleBeforeUnload());

  let lastHref = window.location.href;
  async function init() {
    await loadPrefs();
    initTikTokHoverOverlay();
    initVideoPlayerScrubber({ isEnabled: () => parseTikTokRoute(window.location.pathname).kind !== 'live', onToast: showToast });
    syncFloatingRouteBar();
    window.addEventListener('popstate', () => syncFloatingRouteBar());
    setInterval(() => {
      if (window.location.href !== lastHref) { lastHref = window.location.href; syncFloatingRouteBar(); }
    }, 800);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
}
