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
import { parseSocialRoute } from './media_extractor.js';
import { openPickerModal } from './picker_modal.js';

const log = createLogger('social-ui');

if (!window.__sspSocialUiInitialized) {
  window.__sspSocialUiInitialized = true;

  const bridge = createWindowBridge('SSP_SOCIAL_BRIDGE', 'ISOLATED', 'data-ssp-social-nonce');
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
  let vaultCounts = { postCount: 0, storyTrayCount: 0 };
  const pendingResolvers = new Map();
  const igPostCache = new Map();
  const igInflightByCode = new Map();
  let hoverOverlayApi = null;
  let reqSeq = 1;
  let lastFloatingSignature = '';

  function resolvePostCached(shortcode, forceFull = false) {
    if (!shortcode) return Promise.resolve(null);
    if (!forceFull && igPostCache.has(shortcode)) return Promise.resolve({ ok: true, data: igPostCache.get(shortcode) });
    if (igInflightByCode.has(shortcode)) return igInflightByCode.get(shortcode);
    const p = requestMain('IG_CMD_RESOLVE_POST', { shortcode, forceFull })
      .then((res) => {
        if (res?.ok && res.data) {
          igPostCache.set(shortcode, res.data);
          hoverOverlayApi?.refreshActiveCard?.();
        }
        return res;
      })
      .finally(() => {
        igInflightByCode.delete(shortcode);
      });
    igInflightByCode.set(shortcode, p);
    return p;
  }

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
      const requestId = `sspreq_${Date.now()}_${reqSeq++}`;
      const timer = setTimeout(() => { pendingResolvers.delete(requestId); resolve(null); }, timeoutMs);
      pendingResolvers.set(requestId, (data) => { clearTimeout(timer); pendingResolvers.delete(requestId); resolve(data); });
      bridge.post(type, { ...payload, requestId });
    });
  }

  bridge.onMessage((type, payload) => {
    if (type === 'IG_VAULT_UPDATED') {
      vaultCounts.postCount = payload.postCount || vaultCounts.postCount;
      vaultCounts.storyTrayCount = payload.storyTrayCount || vaultCounts.storyTrayCount;
      return;
    }
    if ((type === 'IG_MEDIA_RESOLVED' || type === 'IG_VAULT_SNAPSHOT') && payload.requestId && pendingResolvers.has(payload.requestId)) {
      pendingResolvers.get(payload.requestId)(payload);
    }
  });

  function showToast(message, level = 'info', actionText = '', actionCb = null) {
    showRichToast(message, level, actionText, actionCb);
  }

  function buildTargetFolder(username) {
    return buildMediaTargetFolder({
      baseFolder: prefs.mediaFolder || 'StreamStudio_Media',
      platformFolder: 'Instagram',
      username,
      subfolderByUser: prefs.subfolderByUser
    });
  }

  async function downloadMediaItem(item, meta) {
    const folder = buildTargetFolder(meta.username);
    const filename = buildDescriptiveFilename({
      platform: 'IG',
      username: meta.username || 'creator',
      contentType: meta.typeTag || 'post',
      slideIndex: item.index || 0,
      totalSlides: meta.totalCount || 1,
      mediaKind: item.kind || 'video',
      postedAt: item.takenAt || meta.postedAt || 0,
      code: meta.code || item.pk || '',
      ext: item.kind === 'video' ? 'mp4' : 'jpg',
      template: prefs.filenameTemplate
    });

    const res = await sendBg({ type: 'DOWNLOAD_MEDIA_DIRECT', url: item.url, folder, filename });
    if (res?.success) return { ok: true, filename, folder };

    try {
      const r = await fetch(item.url);
      if (r.ok) {
        const blob = await r.blob();
        await sendBg({ type: 'REGISTER_PENDING_DOWNLOAD_FOLDER', fileName: filename, folder });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename; a.style.display = 'none';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        return { ok: true, filename, folder };
      }
    } catch (err) {
      log.warn('Blob download fallback failed', err);
    }
    return { ok: false, error: res?.error || 'Download failed', filename, folder };
  }

  function extractShortcode(container) {
    if (!container) return '';
    const ownHref = container.getAttribute?.('href') || container.closest?.('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]')?.getAttribute?.('href') || '';
    if (ownHref) {
      const m = ownHref.match(/\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/);
      if (m?.[2]) return m[2];
    }
    for (const a of container.querySelectorAll('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]')) {
      const m = (a.getAttribute('href') || '').match(/\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/);
      if (m?.[2]) return m[2];
    }
    return parseSocialRoute(window.location.pathname).shortcode || '';
  }

  function extractUsername(container) {
    if (!container) return 'creator';
    for (const a of container.querySelectorAll('header a[href^="/"], a[role="link"][href^="/"]')) {
      const m = (a.getAttribute('href') || '').trim().match(/^\/([A-Za-z0-9._]{1,30})\/?$/);
      if (m && !['explore', 'reels', 'direct', 'stories', 'accounts', 'p', 'reel', 'tv'].includes(m[1].toLowerCase())) return m[1];
    }
    return 'creator';
  }

  function extractTimeFromDom(container) {
    const tEl = container?.querySelector('time[datetime]');
    if (!tEl) return 0;
    const ms = Date.parse(tEl.getAttribute('datetime') || '');
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
  }

  function detectVisibleSlideIndex(container, totalSlides) {
    if (!container || totalSlides <= 1) return 0;
    for (const dc of container.querySelectorAll('div[role="tablist"], div')) {
      if (dc.children.length === totalSlides && totalSlides >= 2 && totalSlides <= 20) {
        const children = Array.from(dc.children);
        if (children.every((ch) => { const r = ch.getBoundingClientRect(); return r.width >= 3 && r.width <= 12 && r.height >= 3 && r.height <= 12; })) {
          const styles = children.map((ch) => window.getComputedStyle(ch).backgroundColor + '|' + window.getComputedStyle(ch).opacity);
          for (let i = 0; i < styles.length; i++) {
            if (styles.filter((_, j) => j !== i).every((x) => x !== styles[i])) return i;
          }
        }
      }
    }
    return 0;
  }

  function extractHighestSrcsetImage(container) {
    if (!container) return null;
    const imgs = Array.from(container.querySelectorAll('img')).filter((img) => {
      const r = img.getBoundingClientRect();
      return r.width >= 180 && r.height >= 180 && (img.src || img.srcset);
    });
    if (!imgs.length) {
      for (const el of container.querySelectorAll('[style*="background-image"]')) {
        const bg = el.style?.backgroundImage || '';
        const m = bg.match(/url\(["']?(https?:\/\/[^"')]+)["']?\)/i);
        if (m?.[1]) return m[1];
      }
      return null;
    }
    imgs.sort((a, b) => (b.getBoundingClientRect().width * b.getBoundingClientRect().height) - (a.getBoundingClientRect().width * a.getBoundingClientRect().height));
    const bestImg = imgs[0];
    let bestUrl = bestImg.currentSrc || bestImg.src;
    if (bestImg.srcset) {
      let maxW = 0;
      bestImg.srcset.split(',').forEach((part) => {
        const [u, wStr] = part.trim().split(/\s+/);
        const w = parseInt((wStr || '').replace(/[^\d]/g, ''), 10) || 0;
        if (u?.startsWith('http') && w >= maxW) { maxW = w; bestUrl = u; }
      });
    }
    return bestUrl?.startsWith('http') ? bestUrl : null;
  }

  function looksLikeCarousel(container) {
    return Boolean(container && (
      container.querySelector('button[aria-label="Next"], button[aria-label="Go back"]') ||
      container.querySelectorAll('ul > li img, ul > li video').length >= 2
    ));
  }

  function openMediaPicker(opts) {
    openPickerModal({
      ...opts,
      folderPreview: buildTargetFolder(opts.username),
      onDownloadItem: downloadMediaItem,
      onToast: showToast,
      onShowFile: (fileName) => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName })
    });
  }

  async function handlePostSave(container, shortcodeHint, actionMode = 'single', btnEl = null) {
    const shortcode = shortcodeHint || extractShortcode(container);
    const fallbackUser = extractUsername(container);
    const domTime = extractTimeFromDom(container);
    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) { btnEl.disabled = true; btnEl.innerText = 'Loading...'; }

    try {
      if (actionMode === 'thumb' && container) {
        const thumbUrl = extractHighestSrcsetImage(container) || container.querySelector('img')?.src || '';
        if (!thumbUrl) {
          showToast('No visible cover image found on this card.', 'warn');
          return;
        }
        const dl = await downloadMediaItem(
          { index: 0, pk: shortcode || String(Date.now()), kind: 'image', url: thumbUrl, thumb: thumbUrl, takenAt: domTime },
          { username: fallbackUser, typeTag: 'cover', code: shortcode || String(Date.now()), postedAt: domTime, totalCount: 1 }
        );
        if (dl.ok) {
          showToast(`Saved cover ${dl.filename}`, 'success', 'Show File', () => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName: dl.filename }));
        } else {
          showToast(`Cover save failed: ${dl.error || ''}`, 'warn');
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
            postType: 'photo',
            takenAt: domTime,
            items: [{ index: 0, pk: String(Date.now()), kind: 'image', url: imgUrl, thumb: imgUrl, takenAt: domTime }]
          };
        }
      }
      if (!postRec?.items?.length) {
        showToast('Could not resolve HD source yet. Open the post briefly and try again.', 'warn');
        return;
      }

      const route = parseSocialRoute(window.location.pathname);
      const isReel = postRec.postType === 'reel' || route.subType === 'reel' || route.subType === 'reels' || route.kind === 'reels_feed';
      const resolvedType = postRec.items.length > 1 ? 'carousel' : (isReel ? 'reel' : (postRec.postType || 'post'));
      const postedAt = postRec.takenAt || domTime || 0;

      if (actionMode === 'picker' && postRec.items.length > 1) {
        openMediaPicker({
          title: `Carousel Slides: @${postRec.username}`,
          subtitle: `${postRec.items.length} slides (${postRec.items.filter((i) => i.kind === 'video').length} videos, ${postRec.items.filter((i) => i.kind === 'image').length} photos)`,
          username: postRec.username,
          typeTag: 'carousel',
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
          showToast(`Saved slide ${idx + 1}/${postRec.items.length} to ${dl.folder}`, 'success', `Pick Slides (${postRec.items.length})`, () => openMediaPicker({
            title: `Carousel Slides: @${postRec.username}`,
            subtitle: `${postRec.items.length} slides`,
            username: postRec.username,
            typeTag: 'carousel',
            code: postRec.shortcode || postRec.pk,
            postedAt,
            items: postRec.items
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

  async function handleStorySave(actionMode = 'single', btnEl = null) {
    const route = parseSocialRoute(window.location.pathname);
    if (route.kind !== 'story' && route.kind !== 'highlight') return;
    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) { btnEl.disabled = true; btnEl.innerText = 'Loading...'; }

    try {
      const res = await requestMain('IG_CMD_RESOLVE_STORY', { username: route.username || '', storyId: route.storyId || '', highlightId: route.highlightId || '' });
      const tray = res?.data?.tray;
      if (!tray?.items?.length) {
        showToast('Story data still loading. Please wait a second and try again.', 'warn');
        return;
      }
      const typeTag = tray.isHighlight ? 'highlight' : 'story';
      if (actionMode === 'picker') {
        openMediaPicker({
          title: tray.isHighlight ? `Highlight "${tray.title}" (@${tray.username})` : `Stories: @${tray.username}`,
          subtitle: `${tray.items.length} items (${tray.items.filter((i) => i.kind === 'video').length} videos, ${tray.items.filter((i) => i.kind === 'image').length} photos)`,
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
      if (dl.ok) showToast(`Saved ${dl.filename}`, 'success', 'Show File', () => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName: dl.filename }));
    } finally {
      if (btnEl) { btnEl.disabled = false; btnEl.innerHTML = origHtml; }
    }
  }

  const liveRecorder = createLiveStreamRecorder({
    platformCode: 'IG',
    platformName: 'Instagram Live',
    platformFolder: 'Instagram',
    getPrefs: () => prefs,
    getUsername: () => parseSocialRoute(window.location.pathname).username || extractUsername(document.body) || 'live_stream',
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
        btn.dataset.resBadge = it.kind === 'video' ? 'Video HD' : 'Photo HD';
        btn.title = `Ready: ${it.kind === 'video' ? 'HD Video' : 'HD Photo'}`;
      }
    };

    const cached = igPostCache.get(shortcode);
    if (cached) {
      applyMeta(cached);
      return;
    }

    btn.dataset.resBadge = 'Loading...';
    try {
      const res = await resolvePostCached(shortcode);
      if (res?.ok && res.data) {
        applyMeta(res.data);
      } else if (!btn.disabled && document.contains(btn)) {
        delete btn.dataset.resBadge;
      }
    } catch (err) {
      log.debug('IG hover preload skipped', err);
      if (!btn.disabled && document.contains(btn)) delete btn.dataset.resBadge;
    }
  }

  function initSocialHoverOverlay() {
    hoverOverlayApi = initCardHoverOverlay({
      selector: 'article, div[role="dialog"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"], a[href*="/tv/"]',
      downloadSvg: DOWNLOAD_SVG,
      stackSvg: STACK_SVG,
      getCardMeta: (container) => {
        if (container.tagName === 'A' && container.closest('article, div[role="dialog"]')) return null;
        const hasVisual = container.querySelector('video, img, [style*="background-image"]') || (container.style?.backgroundImage || '').includes('http');
        if (!hasVisual) return null;
        const shortcode = extractShortcode(container);
        const hasGridBadge = Boolean(container.querySelector('svg[aria-label*="Clip" i], svg[aria-label*="Reel" i], svg[aria-label*="Video" i], svg[aria-label*="Carousel" i], a[href*="/reel/"]'));
        if (shortcode && !igPostCache.has(shortcode)) {
          void resolvePostCached(shortcode, hasGridBadge);
        }
        const cached = shortcode ? igPostCache.get(shortcode) : null;
        const knownSlides = cached?.items?.length || 0;
        const isCarousel = looksLikeCarousel(container) || knownSlides > 1;
        const multiLabel = knownSlides > 1 ? `All Slides (${knownSlides})` : 'All Slides';
        const isGridTile = container.tagName === 'A' || !container.closest('article, div[role="dialog"]');
        if (isGridTile && container.tagName === 'A') {
          return {
            itemId: shortcode,
            isMulti: isCarousel,
            placement: 'bottom-center',
            singleLabel: isCarousel ? 'This Slide' : 'Save HD',
            singleTitle: 'Fetch & download full video/photo without opening',
            skipHoverBadge: true,
            onSingleHover: resolveIgHoverBadge,
            secondaryLabel: 'Cover',
            secondaryMode: 'thumb',
            secondaryTitle: 'Download visible cover thumbnail',
            multiLabel
          };
        }
        return {
          itemId: shortcode,
          isMulti: isCarousel,
          placement: 'bottom-center',
          singleLabel: isCarousel ? 'This Slide' : 'Save HD',
          multiLabel
        };
      },
      onAction: (card, itemId, mode, btn) => handlePostSave(card, itemId, mode, btn)
    });
  }

  function syncFloatingRouteBar() {
    const route = parseSocialRoute(window.location.pathname);
    const recState = liveRecorder.getPublicState();
    const hasVid = Boolean(document.querySelector('video'));
    const sig = `${route.kind}:${route.shortcode || route.username || route.highlightId || ''}:${recState.state}:${hasVid ? 'v1' : 'v0'}`;
    const existing = document.getElementById('desivdoIgFloatingBar');

    if (route.kind === 'feed' && recState.state === 'IDLE' && !document.pictureInPictureElement) {
      existing?.remove(); lastFloatingSignature = ''; return;
    }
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
        bar.innerHTML = '<span style="color:#ffffff;font-size:12px;font-weight:600;padding:2px 8px;">Saving live recording...</span>';
      } else if (recState.state === 'RECORDING' || recState.state === 'PAUSED') {
        mountActiveRecBar(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
      } else {
        const brand = document.createElement('div'); brand.className = 'dig-float-brand'; brand.innerHTML = DOWNLOAD_SVG; bar.appendChild(brand);
        const bStart = document.createElement('button'); bStart.type = 'button'; bStart.className = 'dig-pill-btn dig-pill-carousel';
        bStart.innerHTML = `<span class="dig-live-dot"></span><span>Record Live (@${escapeHtml(route.username || 'Live')})</span>`;
        bStart.addEventListener('click', (e) => { e.stopPropagation(); liveRecorder.start(); }); bar.appendChild(bStart);

        const bTab = document.createElement('button'); bTab.type = 'button'; bTab.className = 'dig-pill-btn';
        bTab.innerHTML = '<span>Tab Capture</span>';
        bTab.title = 'Capture current browser tab video + audio';
        bTab.addEventListener('click', (e) => { e.stopPropagation(); liveRecorder.start({ useTabCapture: true }); }); bar.appendChild(bTab);
      }
      document.body.appendChild(bar);
      attachFloatingBarEnhancements(bar, { allowMinimize: recState.state === 'IDLE', forceExpanded: recState.state !== 'IDLE' });
      return;
    }

    const brand = document.createElement('div'); brand.className = 'dig-float-brand'; brand.innerHTML = DOWNLOAD_SVG; bar.appendChild(brand);
    if (route.kind === 'story' || route.kind === 'highlight') {
      const b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'dig-pill-btn'; b1.innerHTML = `${DOWNLOAD_SVG}<span>Save Story</span>`;
      b1.addEventListener('click', (e) => { e.stopPropagation(); handleStorySave('single', b1); }); bar.appendChild(b1);
      const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'dig-pill-btn dig-pill-carousel'; b2.innerHTML = `${STACK_SVG}<span>All Stories</span>`;
      b2.addEventListener('click', (e) => { e.stopPropagation(); handleStorySave('picker', b2); }); bar.appendChild(b2);
    } else if (route.kind === 'post' || route.kind === 'reels_feed') {
      const isReel = route.subType === 'reel' || route.subType === 'reels' || route.kind === 'reels_feed';
      const b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'dig-pill-btn'; b1.innerHTML = `${DOWNLOAD_SVG}<span>${isReel ? 'Save Reel HD' : 'Save Post'}</span>`;
      b1.addEventListener('click', (e) => { e.stopPropagation(); handlePostSave(document.querySelector('div[role="dialog"] article, article, main'), parseSocialRoute(window.location.pathname).shortcode, 'single', b1); }); bar.appendChild(b1);
      if (!isReel) {
        const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'dig-pill-btn dig-pill-carousel'; b2.innerHTML = `${STACK_SVG}<span>Pick Slides</span>`;
        b2.addEventListener('click', (e) => { e.stopPropagation(); handlePostSave(document.querySelector('div[role="dialog"] article, article, main'), parseSocialRoute(window.location.pathname).shortcode, 'picker', b2); }); bar.appendChild(b2);
      }
    }
    appendVideoUtilityButtons(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
    document.body.appendChild(bar);
    attachFloatingBarEnhancements(bar, { allowMinimize: true, forceExpanded: false });
  }

  bindCommandPaletteShortcut(() => [
    { id: 'save', title: 'Save Current Instagram Post / Story', subtitle: 'Download HD media', shortcut: 'DL', run: () => handleCurrentRouteAction('single') },
    { id: 'pick', title: 'Pick Slides & Export ZIP', subtitle: 'Choose carousel or story slides', shortcut: 'ZIP', run: () => handleCurrentRouteAction('picker') },
    { id: 'rec', title: 'Record Live Stream', subtitle: 'Capture active Instagram Live', shortcut: 'REC', run: () => liveRecorder.start() },
    { id: 'snap', title: 'Snap HD Video Frame', subtitle: 'Capture raw video PNG frame', shortcut: 'PNG', run: () => liveRecorder.snapActiveFrame() }
  ]);

  function handleCurrentRouteAction(mode = 'single') {
    const route = parseSocialRoute(window.location.pathname);
    const recState = liveRecorder.getPublicState();
    if (route.kind === 'live') { if (recState.state === 'IDLE') liveRecorder.start(); else liveRecorder.stop(''); return; }
    if (route.kind === 'story' || route.kind === 'highlight') { handleStorySave(mode); return; }
    if (route.kind === 'post' && route.shortcode) { handlePostSave(document.querySelector('div[role="dialog"] article, article, main'), route.shortcode, mode); return; }
    showToast('Click "Save HD" on any post, reel, story, or live stream.', 'info');
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const recState = liveRecorder.getPublicState();
    if (message.type === 'SSP_GET_PAGE_STATUS') {
      sendResponse({ success: true, kind: 'social', platform: 'Instagram', route: parseSocialRoute(window.location.pathname), postCount: vaultCounts.postCount, storyTrayCount: vaultCounts.storyTrayCount, liveRecState: recState.state, prefs });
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
    initSocialHoverOverlay();
    initVideoPlayerScrubber({ isEnabled: () => parseSocialRoute(window.location.pathname).kind !== 'live', onToast: showToast });
    syncFloatingRouteBar();
    window.addEventListener('popstate', () => syncFloatingRouteBar());
    setInterval(() => {
      if (window.location.href !== lastHref) { lastHref = window.location.href; syncFloatingRouteBar(); }
    }, 800);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
}
