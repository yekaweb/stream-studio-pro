import { createLogger } from './logger.js';
import { formatDuration, formatBytes } from './format.js';
import { stripTrackingParams } from './frame_snapper.js';

const log = createLogger('floating-bar');
const MINIMIZE_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="6" y1="12" x2="18" y2="12"/></svg>';
const EXPAND_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';

const posCache = new Map();
let cachedMinimalDefault = null;
let cachedBarSkin = 'flat';
let cachedSafeBlur = false;

function getPosKey() {
  const host = String(window.location.hostname || 'web').toLowerCase().replace(/^www\./, '');
  return `ssp_bar_pos:${host}`;
}

function getCollapseKey() {
  const host = String(window.location.hostname || 'web').toLowerCase().replace(/^www\./, '');
  return `ssp_bar_min:${host}`;
}

function applyBarSkin(bar, skin) {
  bar.classList.remove('dig-skin-flat', 'dig-skin-stealth', 'dig-skin-dot');
  const safe = ['flat', 'stealth', 'dot'].includes(skin) ? skin : 'flat';
  bar.classList.add(`dig-skin-${safe}`);
}

export function applyContentSafeBlur(enabled) {
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('ssp-safe-blur', Boolean(enabled));
  }
}

export function syncRuntimePrefs(s = {}, target = {}) {
  if (s.socialFolder) target.mediaFolder = s.socialFolder;
  if (s.socialSubfolderByUser !== undefined) target.subfolderByUser = s.socialSubfolderByUser !== false;
  if (s.videoFormat) target.videoFormat = s.videoFormat;
  target.filenameTemplate = s.filenameTemplate || '';
  target.enableChatLogger = s.enableChatLogger !== false;
  target.enableWatchlistAlerts = s.enableWatchlistAlerts !== false;
  target.enableSnapAndCleanLink = s.enableSnapAndCleanLink !== false;
  target.safeBlurMode = Boolean(s.safeBlurMode);
  target.barSkin = s.barSkin || 'flat';

  cachedBarSkin = target.barSkin;
  cachedSafeBlur = target.safeBlurMode;
  applyContentSafeBlur(target.safeBlurMode);
  const existingBar = typeof document !== 'undefined' ? document.getElementById('desivdoIgFloatingBar') : null;
  if (existingBar && !existingBar.querySelector('#digLiveTimer')) {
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
  if (!pos || typeof pos.left !== 'number' || typeof pos.bottom !== 'number') return;
  const clamped = clampPosition(pos.left, pos.bottom, bar);
  bar.style.setProperty('left', `${Math.round(clamped.left)}px`, 'important');
  bar.style.setProperty('bottom', `${Math.round(clamped.bottom)}px`, 'important');
  bar.style.setProperty('right', 'auto', 'important');
  bar.style.setProperty('top', 'auto', 'important');
}

function loadStoredBarState(bar) {
  const posKey = getPosKey();
  const colKey = getCollapseKey();
  if (posCache.has(posKey)) applySavedPosition(bar, posCache.get(posKey));

  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  chrome.storage.local.get([posKey, colKey, 'userSettings'], (res) => {
    if (chrome.runtime?.lastError) return;
    if (res?.[posKey]) {
      posCache.set(posKey, res[posKey]);
      applySavedPosition(bar, res[posKey]);
    }
    const minDefault = Boolean(res?.userSettings?.floatingBarMinimal);
    cachedMinimalDefault = minDefault;
    cachedBarSkin = res?.userSettings?.barSkin || 'flat';
    cachedSafeBlur = Boolean(res?.userSettings?.safeBlurMode);
    applyBarSkin(bar, cachedBarSkin);
    applyContentSafeBlur(cachedSafeBlur);
    const isCollapsed = res?.[colKey] !== undefined ? Boolean(res[colKey]) : (minDefault || cachedBarSkin === 'dot');
    posCache.set(colKey, isCollapsed);
    bar.classList.toggle('dig-bar-collapsed', isCollapsed);
    updateMinButton(bar, isCollapsed);
  });
}

function updateMinButton(bar, isCollapsed) {
  const btn = bar.querySelector('.dig-pill-min');
  if (!btn) return;
  btn.title = isCollapsed ? 'Expand controls' : 'Minimize bar';
  btn.innerHTML = isCollapsed ? EXPAND_SVG : MINIMIZE_SVG;
}

/**
 * Adds collapse/minimal toggle and persisted per-host drag repositioning to the floating bar.
 */
export function attachFloatingBarEnhancements(bar, { allowMinimize = true, forceExpanded = false } = {}) {
  if (!bar) return;

  const posKey = getPosKey();
  const colKey = getCollapseKey();

  const initialCollapsed = forceExpanded
    ? false
    : (posCache.has(colKey) ? Boolean(posCache.get(colKey)) : (Boolean(cachedMinimalDefault) || cachedBarSkin === 'dot'));

  bar.classList.toggle('dig-bar-collapsed', initialCollapsed);
  applyBarSkin(bar, forceExpanded ? 'flat' : cachedBarSkin);
  applyContentSafeBlur(cachedSafeBlur);

  const brand = bar.querySelector('.dig-float-brand');
  if (brand) {
    brand.title = 'Drag to reposition';
    brand.style.cursor = 'grab';
  }

  if (allowMinimize && !bar.querySelector('.dig-pill-min')) {
    const minBtn = document.createElement('button');
    minBtn.type = 'button';
    minBtn.className = 'dig-pill-btn dig-pill-min';
    minBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = !bar.classList.contains('dig-bar-collapsed');
      bar.classList.toggle('dig-bar-collapsed', next);
      posCache.set(colKey, next);
      updateMinButton(bar, next);
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ [colKey]: next }).catch((err) => log.debug('Collapse save skipped', err));
      }
      requestAnimationFrame(() => applySavedPosition(bar, posCache.get(posKey)));
    });
    bar.appendChild(minBtn);
  }
  updateMinButton(bar, bar.classList.contains('dig-bar-collapsed'));

  if (!bar.dataset.sspDragBound) {
    bar.dataset.sspDragBound = '1';

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 20;
    let startBottom = 20;

    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, a, input, select')) return;
      dragging = true;
      moved = false;
      const rect = bar.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      startLeft = rect.left;
      startBottom = (window.innerHeight || 800) - rect.bottom;
      bar.classList.add('dig-bar-dragging');
      if (bar.setPointerCapture) bar.setPointerCapture(e.pointerId);
    });

    bar.addEventListener('pointermove', (e) => {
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
      bar.classList.remove('dig-bar-dragging');
      if (moved && posCache.has(posKey) && typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ [posKey]: posCache.get(posKey) }).catch((err) => log.debug('Pos save skipped', err));
      }
    };

    bar.addEventListener('pointerup', endDrag);
    bar.addEventListener('pointercancel', endDrag);
    loadStoredBarState(bar);
  } else {
    applySavedPosition(bar, posCache.get(posKey));
  }
}

/**
 * Attaches a Pre-Flight Resolution Pill badge on hover over a media card action button.
 */
export function attachResolutionHoverBadge(btn, container) {
  if (!btn || !container || btn.dataset.sspResBound) return;
  btn.dataset.sspResBound = '1';
  btn.addEventListener('mouseenter', () => {
    const v = container.querySelector('video');
    if (v && v.videoWidth > 0 && v.videoHeight > 0) {
      btn.title = `Ready: ${v.videoWidth}x${v.videoHeight} Video`;
      btn.dataset.resBadge = `${v.videoHeight}p`;
      return;
    }
    const imgs = Array.from(container.querySelectorAll('img')).filter((im) => im.naturalWidth >= 180);
    if (imgs.length > 0) {
      imgs.sort((a, b) => (b.naturalWidth * b.naturalHeight) - (a.naturalWidth * a.naturalHeight));
      const top = imgs[0];
      btn.title = `Ready: ${top.naturalWidth}x${top.naturalHeight} Photo`;
      btn.dataset.resBadge = `${Math.max(top.naturalWidth, top.naturalHeight)}px`;
    }
  });
}

export function updateLiveVuMeter(recState) {
  const tEl = document.getElementById('digLiveTimer');
  if (tEl) tEl.innerText = formatDuration(recState.elapsedSec);
  const sEl = document.getElementById('digLiveSize');
  if (sEl) sEl.innerText = formatBytes(recState.bytesRecorded);
  const aEl = document.getElementById('digLiveAudio');
  if (aEl) {
    aEl.innerText = recState.muted ? 'Muted' : 'Audio On';
    aEl.style.color = recState.muted ? '#e5566f' : '#34d399';
  }
  const vu = document.getElementById('digLiveVu');
  if (vu) {
    const lvl = Number(recState.audioLevel) || 0;
    const bars = vu.querySelectorAll('i');
    bars.forEach((b, idx) => {
      const h = Math.max(3, Math.round(3 + lvl * (idx + 1) * 3.5));
      b.style.height = `${Math.min(14, h)}px`;
      b.classList.toggle('silent', recState.muted || lvl < 0.02);
    });
  }
  const mEl = document.getElementById('digLiveMarkBtn');
  if (mEl && recState.bookmarkCount > 0) {
    mEl.innerText = `Mark (${recState.bookmarkCount})`;
  }
}

export function mountActiveRecBar(bar, liveRecorder, { enableSnap = true, onToast = null } = {}) {
  const recState = liveRecorder.getPublicState();
  const isPaused = recState.state === 'PAUSED';
  bar.innerHTML = `
    <span class="dig-live-dot ${isPaused ? 'paused' : ''}"></span>
    <span style="color:${isPaused ? '#e5a93b' : '#f38896'};font-size:11px;font-weight:700;">${isPaused ? 'PAUSED' : 'REC'}</span>
    <span class="dig-live-timer" id="digLiveTimer">${formatDuration(recState.elapsedSec)}</span>
    <span class="dig-live-size" id="digLiveSize">${formatBytes(recState.bytesRecorded)}</span>
    <span class="dig-live-vu" id="digLiveVu" title="Audio signal meter"><i></i><i></i><i></i><i></i></span>
    <span class="dig-live-audio" id="digLiveAudio">${recState.muted ? 'Muted' : 'Audio On'}</span>
  `;

  const bMark = document.createElement('button');
  bMark.type = 'button';
  bMark.id = 'digLiveMarkBtn';
  bMark.className = 'dig-pill-btn';
  bMark.title = 'Bookmark highlight timestamp for quick trimming';
  bMark.textContent = recState.bookmarkCount > 0 ? `Mark (${recState.bookmarkCount})` : 'Mark';
  bMark.addEventListener('click', (e) => {
    e.stopPropagation();
    const bm = liveRecorder.markBookmark();
    if (bm && onToast) onToast(`Highlight marked at ${formatDuration(bm.sec)}`, 'success');
  });
  bar.appendChild(bMark);

  if (enableSnap) {
    const bSnap = document.createElement('button');
    bSnap.type = 'button';
    bSnap.className = 'dig-pill-btn';
    bSnap.title = 'Save HD PNG frame snapshot';
    bSnap.textContent = 'Snap';
    bSnap.addEventListener('click', (e) => {
      e.stopPropagation();
      liveRecorder.snapActiveFrame();
    });
    bar.appendChild(bSnap);
  }

  const bP = document.createElement('button');
  bP.type = 'button';
  bP.className = 'dig-pill-btn';
  bP.textContent = isPaused ? 'Resume' : 'Pause';
  bP.addEventListener('click', (e) => {
    e.stopPropagation();
    liveRecorder.togglePause();
  });
  bar.appendChild(bP);

  const bS = document.createElement('button');
  bS.type = 'button';
  bS.className = 'dig-pill-btn dig-pill-carousel';
  bS.textContent = 'Stop & Save';
  bS.addEventListener('click', (e) => {
    e.stopPropagation();
    liveRecorder.stop('');
  });
  bar.appendChild(bS);

  updateLiveVuMeter(recState);
}

function pickBestPiPVideo() {
  if (document.pictureInPictureElement && document.pictureInPictureElement.tagName === 'VIDEO') {
    return document.pictureInPictureElement;
  }
  const vh = window.innerHeight || 800;
  const videos = Array.from(document.querySelectorAll('video')).filter((v) => v.readyState >= 1 || v.videoWidth > 0);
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
    return (br.width * br.height) - (ar.width * ar.height);
  });
  return videos[0];
}

function attachPiPKeepPlayingGuard(video, onLeave) {
  let lastScrollOrHideAt = 0;
  const markAutoContext = () => { lastScrollOrHideAt = Date.now(); };

  const onPause = () => {
    if (document.pictureInPictureElement !== video) return;
    if (video.dataset?.sspAllowPause === '1') return;
    const rect = video.getBoundingClientRect();
    const offscreen = rect.bottom < 0 || rect.top > (window.innerHeight || 800);
    if (document.hidden || offscreen || (Date.now() - lastScrollOrHideAt) < 700) {
      Promise.resolve().then(() => {
        if (document.pictureInPictureElement === video && video.paused) {
          video.play().catch((err) => log.debug('PiP auto-resume skipped', err));
        }
      });
    }
  };

  const onVolumeChange = () => {
    if (document.pictureInPictureElement !== video) return;
    if (video.dataset?.sspAllowMute === '1') return;
    const rect = video.getBoundingClientRect();
    const offscreen = rect.bottom < 0 || rect.top > (window.innerHeight || 800);
    if (video.muted && (document.hidden || offscreen || (Date.now() - lastScrollOrHideAt) < 700)) {
      video.muted = false;
    }
  };

  const cleanup = () => {
    window.removeEventListener('scroll', markAutoContext, true);
    document.removeEventListener('visibilitychange', markAutoContext);
    video.removeEventListener('pause', onPause);
    video.removeEventListener('volumechange', onVolumeChange);
    video.removeEventListener('leavepictureinpicture', cleanup);
    onLeave?.();
  };

  window.addEventListener('scroll', markAutoContext, { passive: true, capture: true });
  document.addEventListener('visibilitychange', markAutoContext);
  video.addEventListener('pause', onPause);
  video.addEventListener('volumechange', onVolumeChange);
  video.addEventListener('leavepictureinpicture', cleanup);
}

export async function toggleVideoPiP(onToast = null, btnEl = null) {
  if (!document.pictureInPictureEnabled) {
    if (onToast) onToast('Picture-in-Picture is disabled in this browser.', 'warn');
    return false;
  }
  try {
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
      if (btnEl) btnEl.classList.remove('dig-pill-carousel');
      return false;
    }
    const video = pickBestPiPVideo();
    if (!video) {
      if (onToast) onToast('No playing video found on this page yet.', 'warn');
      return false;
    }
    video.disablePictureInPicture = false;
    video.removeAttribute('disablepictureinpicture');
    video.muted = false;
    if (!(video.volume > 0)) video.volume = 1;
    if (video.paused) {
      await video.play().catch((err) => log.debug('PiP pre-play skipped', err));
    }
    await video.requestPictureInPicture();
    if (btnEl) btnEl.classList.add('dig-pill-carousel');
    attachPiPKeepPlayingGuard(video, () => {
      if (btnEl && document.contains(btnEl)) btnEl.classList.remove('dig-pill-carousel');
    });
    if (onToast) onToast('Picture-in-Picture active — keeps playing across scroll & other tabs', 'success');
    return true;
  } catch (err) {
    log.warn('PiP toggle failed', err);
    if (onToast) onToast(`Could not open PiP: ${err?.message || 'Play the video briefly first'}`, 'warn');
    return false;
  }
}

export function appendVideoUtilityButtons(bar, liveRecorder, { enableSnap = true, onToast = null } = {}) {
  if (document.querySelector('video') && document.pictureInPictureEnabled !== false) {
    const bPip = document.createElement('button');
    bPip.type = 'button';
    bPip.className = `dig-pill-btn${document.pictureInPictureElement ? ' dig-pill-carousel' : ''}`;
    bPip.title = 'Picture-in-Picture: watch in a floating window while scrolling or switching tabs';
    bPip.textContent = 'PiP';
    bPip.addEventListener('click', (e) => {
      e.stopPropagation();
      void toggleVideoPiP(onToast, bPip);
    });
    bar.appendChild(bPip);
  }

  if (!enableSnap) return;
  if (document.querySelector('video')) {
    const bSnap = document.createElement('button');
    bSnap.type = 'button';
    bSnap.className = 'dig-pill-btn';
    bSnap.title = 'Save pure HD video frame without site overlay';
    bSnap.textContent = 'Snap';
    bSnap.addEventListener('click', (e) => {
      e.stopPropagation();
      liveRecorder.snapActiveFrame();
    });
    bar.appendChild(bSnap);
  }

  const bClean = document.createElement('button');
  bClean.type = 'button';
  bClean.className = 'dig-pill-btn';
  bClean.title = 'Copy clean URL without tracking parameters';
  bClean.textContent = 'Clean URL';
  bClean.addEventListener('click', async (e) => {
    e.stopPropagation();
    const cleaned = stripTrackingParams(window.location.href);
    try {
      await navigator.clipboard.writeText(cleaned);
      if (onToast) onToast('Copied clean URL without tracking parameters', 'success');
    } catch (err) {
      if (onToast) onToast(cleaned, 'info');
    }
  });
  bar.appendChild(bClean);
}

/**
 * Renders hover Save / All Slides buttons inside a single top-level overlay on document.body
 * without ever inserting nodes into site-managed React/Next/Lit card containers (prevents white screens).
 */
export function initCardHoverOverlay({
  selector,
  isEnabled = () => true,
  getCardMeta,
  onAction,
  downloadSvg = '',
  stackSvg = ''
}) {
  if (typeof document === 'undefined' || !selector || document.body?.dataset?.sspHoverOverlayBound) return;
  if (document.body) document.body.dataset.sspHoverOverlayBound = '1';

  let overlay = null;
  let activeCard = null;
  let activeMeta = null;
  let hideTimer = null;

  function ensureOverlay() {
    if (!overlay || !document.body.contains(overlay)) {
      overlay = document.createElement('div');
      overlay.id = 'sspCardHoverBar';
      overlay.className = 'dig-post-bar';
      overlay.addEventListener('pointerenter', () => clearTimeout(hideTimer));
      overlay.addEventListener('pointerleave', () => scheduleHide());
      document.body.appendChild(overlay);
    }
    return overlay;
  }

  function hideOverlay() {
    clearTimeout(hideTimer);
    activeCard = null;
    activeMeta = null;
    if (overlay) {
      overlay.classList.remove('visible');
    }
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (overlay && overlay.matches(':hover')) return;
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
      return (br.width * br.height) - (ar.width * ar.height);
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
    const isMiddleLeft = activeMeta?.placement === 'middle-left';
    const isBottomLeft = activeMeta?.placement === 'bottom-left';
    const isBottomCenter = activeMeta?.placement === 'bottom-center';
    const useMediaBox = isMiddleLeft || isBottomLeft || isBottomCenter;
    const box = useMediaBox ? getMediaBounds(activeCard) : r;
    if (isBottomCenter) {
      overlay.style.setProperty('max-width', `${Math.max(150, Math.round(box.width - 24))}px`, 'important');
      overlay.style.setProperty('justify-content', 'center', 'important');
    } else if (useMediaBox) {
      overlay.style.setProperty('max-width', `${Math.max(150, Math.round(box.width - 54))}px`, 'important');
      overlay.style.removeProperty('justify-content');
    } else {
      overlay.style.removeProperty('max-width');
      overlay.style.removeProperty('justify-content');
    }
    const barH = overlay.offsetHeight || 32;
    const barW = overlay.offsetWidth || 160;
    const vcBar = document.getElementById('sspVideoControlBar');
    const hasActiveScrubber = Boolean(vcBar && vcBar.classList.contains('visible') && activeCard?.querySelector?.('video'));
    const bottomOffset = hasActiveScrubber ? ((vcBar.offsetHeight || 58) + 60) : 14;
    const rawTop = isMiddleLeft
      ? (box.top + (box.height - barH) / 2)
      : ((isBottomLeft || isBottomCenter) ? (box.bottom - barH - bottomOffset) : (box.top + 10));
    const rawLeft = isBottomCenter
      ? (box.left + (box.width - barW) / 2)
      : (box.left + 10);
    const top = Math.max(8, Math.min((window.innerHeight || 800) - barH - 8, rawTop));
    const left = Math.max(8, Math.min((window.innerWidth || 1280) - barW - 8, rawLeft));
    overlay.style.setProperty('top', `${Math.round(top)}px`, 'important');
    overlay.style.setProperty('left', `${Math.round(left)}px`, 'important');
    overlay.style.setProperty('right', 'auto', 'important');
    overlay.style.setProperty('bottom', 'auto', 'important');
  }

  function showForCard(card, meta) {
    clearTimeout(hideTimer);
    const bar = ensureOverlay();
    const sameCard = activeCard === card && activeMeta?.itemId === meta.itemId && Boolean(activeMeta?.isMulti) === Boolean(meta.isMulti) && (activeMeta?.secondaryLabel || '') === (meta.secondaryLabel || '');
    activeCard = card;
    activeMeta = meta;

    if (!sameCard) {
      bar.innerHTML = '';
      const bSingle = document.createElement('button');
      bSingle.type = 'button';
      bSingle.className = 'dig-pill-btn';
      bSingle.innerHTML = `${downloadSvg}<span>${meta.singleLabel || 'Save HD'}</span>`;
      if (meta.singleTitle) bSingle.title = meta.singleTitle;
      bSingle.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        onAction(card, meta.itemId, 'single', bSingle);
      });
      if (typeof meta.onSingleHover === 'function') {
        bSingle.addEventListener('mouseenter', () => {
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
        const bSec = document.createElement('button');
        bSec.type = 'button';
        bSec.className = 'dig-pill-btn dig-pill-carousel';
        bSec.innerHTML = `${downloadSvg}<span>${meta.secondaryLabel}</span>`;
        if (meta.secondaryTitle) bSec.title = meta.secondaryTitle;
        bSec.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          onAction(card, meta.itemId, meta.secondaryMode || 'thumb', bSec);
        });
        attachResolutionHoverBadge(bSec, card);
        bar.appendChild(bSec);
      }

      if (meta.isMulti) {
        const bAll = document.createElement('button');
        bAll.type = 'button';
        bAll.className = 'dig-pill-btn dig-pill-carousel';
        bAll.innerHTML = `${stackSvg}<span>${meta.multiLabel || 'All Slides'}</span>`;
        bAll.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          onAction(card, meta.itemId, 'picker', bAll);
        });
        bar.appendChild(bAll);
      }
    }

    bar.classList.add('visible');
    positionOverlay();
  }

  function isPointInsideRect(x, y, rect, pad = 2) {
    return x >= (rect.left - pad) && x <= (rect.right + pad) && y >= (rect.top - pad) && y <= (rect.bottom + pad);
  }

  document.addEventListener('pointerover', (e) => {
    if (!isEnabled()) return;
    const t = e.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('#sspCardHoverBar') || t.closest('#desivdoIgPickerBackdrop') || t.closest('#desivdoIgFloatingBar')) return;
    const card = t.closest(selector);
    if (!card) return;
    const meta = getCardMeta(card);
    if (!meta) return;
    showForCard(card, meta);
  }, true);

  let lastMoveCheck = 0;
  document.addEventListener('pointermove', (e) => {
    if (!isEnabled()) return;
    const now = Date.now();
    if (now - lastMoveCheck < 90) return;
    lastMoveCheck = now;
    if (activeCard && document.contains(activeCard)) {
      const r = activeCard.getBoundingClientRect();
      if (isPointInsideRect(e.clientX, e.clientY, r)) {
        clearTimeout(hideTimer);
        if (overlay && !overlay.classList.contains('visible')) {
          overlay.classList.add('visible');
          positionOverlay();
        }
        return;
      }
      if (overlay && overlay.matches(':hover')) return;
    }
    const t = e.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('#sspCardHoverBar') || t.closest('#desivdoIgPickerBackdrop') || t.closest('#desivdoIgFloatingBar')) return;
    const card = t.closest(selector);
    if (!card) return;
    const meta = getCardMeta(card);
    if (meta) showForCard(card, meta);
  }, true);

  document.addEventListener('pointerout', (e) => {
    if (!activeCard) return;
    const rel = e.relatedTarget;
    if (rel && (rel.closest?.('#sspCardHoverBar') || activeCard.contains(rel))) return;
    if (typeof e.clientX === 'number' && typeof e.clientY === 'number' && document.contains(activeCard)) {
      const r = activeCard.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && isPointInsideRect(e.clientX, e.clientY, r, -2)) {
        return;
      }
    }
    if (e.target === activeCard || activeCard.contains(e.target)) {
      scheduleHide();
    }
  }, true);

  window.addEventListener('scroll', () => {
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

/**
 * Floating bottom playback & seekbar overlay for video players without native scrubbing (Instagram, TikTok).
 * Anchored directly on document.body to stay 100% safe from site React DOM reconciliation.
 */
export function initVideoPlayerScrubber({ isEnabled = () => true, onToast = null } = {}) {
  if (typeof document === 'undefined' || document.body?.dataset?.sspVideoScrubberBound) return;
  if (document.body) document.body.dataset.sspVideoScrubberBound = '1';

  let bar = null;
  let activeVideo = null;
  let hideTimer = null;
  let dragging = false;
  const speeds = [1, 1.25, 1.5, 2];

  function ensureBar() {
    if (!bar || !document.body.contains(bar)) {
      bar = document.createElement('div');
      bar.id = 'sspVideoControlBar';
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

      const rangeEl = bar.querySelector('.ssp-vc-range');
      bar.addEventListener('pointerenter', () => clearTimeout(hideTimer));
      bar.addEventListener('pointerleave', () => scheduleHide());

      bar.querySelector('[data-vc="play"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!activeVideo) return;
        if (activeVideo.paused) {
          activeVideo.play().catch((err) => log.debug('play skipped', err));
        } else {
          activeVideo.dataset.sspAllowPause = '1';
          activeVideo.pause();
          setTimeout(() => { if (activeVideo) delete activeVideo.dataset.sspAllowPause; }, 100);
        }
        syncUi();
      });

      bar.querySelector('[data-vc="back"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!activeVideo) return;
        activeVideo.currentTime = Math.max(0, (activeVideo.currentTime || 0) - 5);
        syncUi();
      });

      bar.querySelector('[data-vc="fwd"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!activeVideo) return;
        const dur = Number.isFinite(activeVideo.duration) ? activeVideo.duration : Infinity;
        activeVideo.currentTime = Math.min(dur, (activeVideo.currentTime || 0) + 5);
        syncUi();
      });

      bar.querySelector('[data-vc="speed"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!activeVideo) return;
        const idx = speeds.indexOf(activeVideo.playbackRate);
        activeVideo.playbackRate = speeds[(idx + 1) % speeds.length];
        syncUi();
      });

      bar.querySelector('[data-vc="mute"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!activeVideo) return;
        activeVideo.dataset.sspAllowMute = '1';
        activeVideo.muted = !activeVideo.muted;
        setTimeout(() => { if (activeVideo) delete activeVideo.dataset.sspAllowMute; }, 100);
        syncUi();
      });

      bar.querySelector('[data-vc="pip"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        void toggleVideoPiP(onToast);
      });

      rangeEl?.addEventListener('pointerdown', () => { dragging = true; });
      rangeEl?.addEventListener('pointerup', () => { dragging = false; });
      rangeEl?.addEventListener('input', () => {
        if (!activeVideo || !Number.isFinite(activeVideo.duration) || activeVideo.duration <= 0) return;
        activeVideo.currentTime = (Number(rangeEl.value) / 1000) * activeVideo.duration;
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
    const timeEl = bar.querySelector('.ssp-vc-time');
    const rangeEl = bar.querySelector('.ssp-vc-range');

    if (playBtn) playBtn.innerHTML = activeVideo.paused ? '&#9654;' : '&#10074;&#10074;';
    if (speedBtn) speedBtn.textContent = `${activeVideo.playbackRate || 1}x`;
    if (muteBtn) muteBtn.innerHTML = activeVideo.muted ? '&#128263;' : '&#128266;';

    const cur = Number.isFinite(activeVideo.currentTime) ? activeVideo.currentTime : 0;
    const dur = Number.isFinite(activeVideo.duration) && activeVideo.duration > 0 ? activeVideo.duration : 0;
    if (timeEl) timeEl.textContent = `${formatDuration(cur)} / ${formatDuration(dur)}`;
    if (rangeEl && !dragging) {
      rangeEl.value = dur > 0 ? String(Math.round((cur / dur) * 1000)) : '0';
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
    bar.style.setProperty('width', `${fullW}px`, 'important');
    bar.style.setProperty('max-width', `${fullW}px`, 'important');
    const barW = Math.min(fullW, bar.offsetWidth || fullW);
    const barH = bar.offsetHeight || 56;
    const top = Math.max(8, Math.min((window.innerHeight || 800) - barH - 8, r.bottom - barH - 48));
    const left = Math.max(8, Math.min((window.innerWidth || 1280) - barW - 8, r.left + (r.width - barW) / 2));
    bar.style.setProperty('top', `${Math.round(top)}px`, 'important');
    bar.style.setProperty('left', `${Math.round(left)}px`, 'important');
  }

  function hideBar() {
    clearTimeout(hideTimer);
    if (bar) bar.classList.remove('visible');
    activeVideo = null;
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (bar && bar.matches(':hover')) return;
      hideBar();
    }, 380);
  }

  function bindVideo(v) {
    if (!v || v.dataset.sspVcBound) return;
    v.dataset.sspVcBound = '1';
    v.addEventListener('timeupdate', () => { if (activeVideo === v) syncUi(); });
    v.addEventListener('play', () => { if (activeVideo === v) syncUi(); });
    v.addEventListener('pause', () => { if (activeVideo === v) syncUi(); });
    v.addEventListener('ratechange', () => { if (activeVideo === v) syncUi(); });
    v.addEventListener('volumechange', () => { if (activeVideo === v) syncUi(); });
  }

  function showForVideo(v) {
    if (!v || !isEnabled()) return;
    const r = v.getBoundingClientRect();
    if (r.width < 180 || r.height < 140) return;
    clearTimeout(hideTimer);
    activeVideo = v;
    bindVideo(v);
    const el = ensureBar();
    el.classList.add('visible');
    syncUi();
    positionBar();
  }

  function findVideoAtPoint(x, y) {
    const videos = Array.from(document.querySelectorAll('video')).filter((v) => {
      const r = v.getBoundingClientRect();
      return r.width >= 180 && r.height >= 140 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
    if (!videos.length) return null;
    videos.sort((a, b) => (a.paused ? 1 : 0) - (b.paused ? 1 : 0));
    return videos[0];
  }

  let lastCheck = 0;
  document.addEventListener('pointermove', (e) => {
    if (!isEnabled()) return;
    const now = Date.now();
    if (now - lastCheck < 90) return;
    lastCheck = now;
    if (bar && bar.matches(':hover')) {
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

  window.addEventListener('scroll', () => { if (activeVideo) positionBar(); }, { passive: true, capture: true });
  window.addEventListener('resize', () => { if (activeVideo) positionBar(); }, { passive: true });
}
