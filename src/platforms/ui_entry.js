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
  initCardHoverOverlay
} from '../shared/floating_bar.js';
import { showRichToast } from '../shared/toast_ui.js';
import { bindCommandPaletteShortcut } from '../shared/command_palette.js';
import { stripTrackingParams } from '../shared/frame_snapper.js';
import { createLogger } from '../shared/logger.js';
import { openPickerModal } from '../social/picker_modal.js';
import { resolveAdapterForHost } from './registry.js';
import { buildSunoAudioCandidates, extractSunoUuid } from './adapters/suno.js';

const log = createLogger('platform-ui');
const adapter = resolveAdapterForHost(window.location.hostname);

if (adapter && !window.__sspPlatformUiInitialized) {
  window.__sspPlatformUiInitialized = true;

  const bridge = createWindowBridge('SSP_PLATFORM_BRIDGE', 'ISOLATED', 'data-ssp-platform-nonce');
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
  let indexedCount = 0;
  let lastFloatingSignature = '';
  let reqSeq = 1;
  const pendingResolvers = new Map();
  const origMetaCache = new Map();
  const inflightResolveById = new Map();
  const pinSlideCountById = new Map();

  function resolveItemCached(itemId, { preferMulti = false, forceResolve = false } = {}) {
    const timeoutMs = (preferMulti || forceResolve) ? 12000 : 7000;
    if (!itemId) return requestMain('PL_CMD_RESOLVE_ITEM', { itemId: '', preferMulti, forceResolve }, timeoutMs);
    if (!preferMulti && !forceResolve && inflightResolveById.has(itemId)) return inflightResolveById.get(itemId);
    const p = requestMain('PL_CMD_RESOLVE_ITEM', { itemId, preferMulti, forceResolve }, timeoutMs)
      .then((res) => {
        const count = res?.ok ? (res.data?.items?.length || 0) : 0;
        if (count > 0) pinSlideCountById.set(itemId, count);
        return res;
      })
      .finally(() => {
        inflightResolveById.delete(itemId);
      });
    inflightResolveById.set(itemId, p);
    return p;
  }

  function probeImageDimensions(url, timeoutMs = 4500) {
    return new Promise((resolve) => {
      if (!url) { resolve(null); return; }
      const probe = new Image();
      const timer = setTimeout(() => { probe.src = ''; resolve(null); }, timeoutMs);
      probe.onload = () => {
        clearTimeout(timer);
        if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
          resolve({ width: probe.naturalWidth, height: probe.naturalHeight });
        } else {
          resolve(null);
        }
      };
      probe.onerror = () => { clearTimeout(timer); resolve(null); };
      probe.src = url;
    });
  }

  async function resolveOriginalHoverBadge(btn, card, itemId) {
    if (!btn || btn.disabled) return;
    const key = itemId || card?.querySelector('img[src*="i.pinimg.com"]')?.src || '';
    if (!key) return;
    const cached = origMetaCache.get(key);
    if (cached) {
      btn.dataset.resBadge = cached.badge;
      btn.title = cached.title;
      return;
    }

    if (btn.dataset.resLoading === key) return;
    btn.dataset.resLoading = key;
    btn.dataset.resBadge = 'Loading...';

    try {
      const res = await resolveItemCached(itemId);
      const item = res?.ok ? res.data?.items?.[0] : null;
      let w = Number(item?.width) || 0;
      let h = Number(item?.height) || 0;
      let origUrl = item?.url || '';

      if ((!w || !h) && !origUrl) {
        const fb = adapter.extractDomFallback(card || document, itemId, 'pinterest');
        origUrl = fb?.items?.[0]?.url || '';
      }
      if ((!w || !h) && origUrl && item?.kind !== 'video') {
        const dims = await probeImageDimensions(origUrl);
        if (dims) { w = dims.width; h = dims.height; }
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
      log.debug('Original hover resolve skipped', err);
      if (!btn.disabled && document.contains(btn)) delete btn.dataset.resBadge;
    } finally {
      if (btn.dataset.resLoading === key) delete btn.dataset.resLoading;
    }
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
    syncFloatingBar();
  });

  function showToast(message, level = 'info', actionText = '', actionCb = null) {
    showRichToast(message, level, actionText, actionCb);
  }

  function requestMain(type, payload = {}, timeoutMs = 7000) {
    return new Promise((resolve) => {
      const requestId = `plreq_${Date.now()}_${reqSeq++}`;
      const timer = setTimeout(() => { pendingResolvers.delete(requestId); resolve(null); }, timeoutMs);
      pendingResolvers.set(requestId, (data) => { clearTimeout(timer); pendingResolvers.delete(requestId); resolve(data); });
      bridge.post(type, { ...payload, requestId });
    });
  }

  bridge.onMessage((type, payload) => {
    if (type === 'PL_VAULT_UPDATED') {
      indexedCount = payload.count || indexedCount;
      return;
    }
    if (type === 'PL_MEDIA_RESOLVED' && payload.requestId && pendingResolvers.has(payload.requestId)) {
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

  function buildTargetFolder(username) {
    return buildMediaTargetFolder({
      baseFolder: prefs.mediaFolder || 'StreamStudio_Media',
      platformFolder: adapter.folderName,
      username,
      subfolderByUser: prefs.subfolderByUser
    });
  }

  function inferImageExt(url) {
    const m = String(url || '').match(/\.(png|webp|gif|jpeg|jpg)(?:[?#]|$)/i);
    if (!m) return 'jpg';
    const raw = m[1].toLowerCase();
    return raw === 'jpeg' ? 'jpg' : raw;
  }

  function inferAudioExt(url) {
    const m = String(url || '').match(/\.(mp3|wav|m4a|ogg|aac|flac|opus)(?:[?#]|$)/i);
    return m ? m[1].toLowerCase() : 'mp3';
  }

  async function downloadPlatformItem(item, meta) {
    const folder = buildTargetFolder(meta.username);
    const filename = buildDescriptiveFilename({
      platform: adapter.code,
      username: meta.username || adapter.id,
      contentType: meta.typeTag || 'post',
      slideIndex: item.index || 0,
      totalSlides: meta.totalCount || 1,
      mediaKind: item.kind || 'video',
      postedAt: item.takenAt || meta.postedAt || 0,
      code: meta.code || item.pk || '',
      ext: item.ext || (item.kind === 'video' ? 'mp4' : (item.kind === 'audio' ? inferAudioExt(item.url) : inferImageExt(item.url))),
      template: prefs.filenameTemplate
    });

    const tryBlobDownload = async (targetUrl = item.url, overrideFilename = filename) => {
      let fetchHost = '';
      try { fetchHost = new URL(targetUrl, window.location.href).hostname; } catch (err) { log.debug('URL parse skipped', err); }
      const isCdn = /(^|\.)(pinimg\.com|googlevideo\.com|ytimg\.com|suno\.ai)$/i.test(fetchHost);
      const r = await fetch(targetUrl, { credentials: isCdn ? 'omit' : 'include' });
      if (!r.ok) return null;
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('xml') || ct.includes('html') || ct.includes('text/plain') || ct.includes('json')) return null;
      const blob = await r.blob();
      if (!blob || blob.size < (item.kind === 'audio' ? 4096 : 256)) return null;
      await sendBg({ type: 'REGISTER_PENDING_DOWNLOAD_FOLDER', fileName: overrideFilename, folder });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl; a.download = overrideFilename; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 35000);
      sendBg({
        type: 'RECORD_MEDIA_HISTORY',
        entry: {
          filename: overrideFilename,
          folder,
          platform: adapter.name,
          username: meta.username || adapter.id,
          kind: item.kind === 'image' ? 'photo' : (item.kind === 'audio' ? 'audio' : 'video'),
          bytes: blob.size,
          sourceUrl: targetUrl
        }
      });
      return { ok: true, filename: overrideFilename, folder };
    };

    if (adapter.id === 'pinterest' && item.kind === 'image') {
      const candidates = [item.url];
      if (item.url.includes('i.pinimg.com/originals/') && /\.(jpg|jpeg)(?:[?#]|$)/i.test(item.url)) {
        candidates.push(item.url.replace(/\.(jpg|jpeg)((?:[?#]|$))/i, '.png$2'));
        candidates.push(item.url.replace(/\.(jpg|jpeg)((?:[?#]|$))/i, '.webp$2'));
      }
      if (item.thumb && !candidates.includes(item.thumb)) candidates.push(item.thumb);
      for (const cand of candidates) {
        try {
          const ext = inferImageExt(cand);
          const candName = filename.replace(/\.[a-z0-9]+$/i, `.${ext}`);
          const resBlob = await tryBlobDownload(cand, candName);
          if (resBlob) return resBlob;
        } catch (err) {
          log.debug('Pinterest image probe failed', err);
        }
      }
    }

    if (adapter.id === 'suno' && item.kind === 'audio') {
      const sunoCandidates = buildSunoAudioCandidates(item, meta.code);
      for (const cand of sunoCandidates) {
        try {
          const candExt = inferAudioExt(cand);
          const candName = filename.replace(/\.[a-z0-9]+$/i, `.${candExt}`);
          const resBlob = await tryBlobDownload(cand, candName);
          if (resBlob) return resBlob;
        } catch (err) {
          log.debug('Suno audio candidate failed', cand, err);
        }
      }
      return { ok: false, error: 'Audio stream unavailable or still processing. Play the track once and try again.', filename, folder };
    }

    if (adapter.preferInPageBlobFetch || String(item.url).startsWith('blob:')) {
      try {
        const resBlob = await tryBlobDownload();
        if (resBlob) return resBlob;
      } catch (err) {
        log.debug('In-page blob download fell back to downloads API', err);
      }
      if (/\.googlevideo\.com\//i.test(String(item.url || ''))) {
        return { ok: false, error: 'YouTube blocked direct download for this stream. Try another quality or use Record Stream.', filename, folder };
      }
    }

    const res = await sendBg({ type: 'DOWNLOAD_MEDIA_DIRECT', url: item.url, folder, filename });
    if (res?.success) return { ok: true, filename, folder };

    try {
      const resBlob = await tryBlobDownload();
      if (resBlob) return resBlob;
    } catch (err) {
      log.warn('Fallback blob fetch failed', err);
    }
    if (!res && !chrome.runtime?.id) {
      return { ok: false, error: 'Extension was reloaded. Refresh this page and try again.', filename, folder };
    }
    return { ok: false, error: res?.error || 'Download failed', filename, folder };
  }

  function findBestVisibleCard() {
    if (!adapter.cardSelector) return null;
    const cards = Array.from(document.querySelectorAll(adapter.cardSelector));
    const vh = window.innerHeight || 800;
    let best = null;
    let bestScore = 0;
    for (const el of cards) {
      const r = el.getBoundingClientRect();
      if (r.width < 140 || r.height < 120) continue;
      const visibleH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      if (visibleH > bestScore) { bestScore = visibleH; best = el; }
    }
    return best;
  }

  async function handleMediaSave(cardEl, itemIdHint = '', actionMode = 'single', btnEl = null) {
    const route = adapter.parseRoute(window.location.pathname, window.location.search);
    const targetCard = cardEl || (route.itemId ? null : findBestVisibleCard());
    const itemId = itemIdHint || (targetCard ? adapter.extractIdFromCard(targetCard) : '') || route.itemId || '';
    const fallbackUser = (targetCard ? adapter.extractUserFromCard(targetCard) : '') || route.username || adapter.id;
    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) { btnEl.disabled = true; btnEl.innerText = 'Loading...'; }

    try {
      if (actionMode === 'thumb' && targetCard) {
        const thumbImg = targetCard.querySelector('img[src*="i.pinimg.com"], img[src]');
        if (!thumbImg?.src) {
          showToast('No visible thumbnail found on this card.', 'warn');
          return;
        }
        const dl = await downloadPlatformItem(
          { index: 0, pk: itemId || String(Date.now()), kind: 'image', url: thumbImg.src, thumb: thumbImg.src, takenAt: 0 },
          { username: fallbackUser, typeTag: 'thumb', code: itemId || '', postedAt: 0, totalCount: 1 }
        );
        if (dl.ok) {
          showToast(`Saved thumbnail ${dl.filename}`, 'success', 'Show File', () => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName: dl.filename }));
        } else {
          showToast(`Thumbnail save failed: ${dl.error || ''}`, 'warn');
        }
        return;
      }

      if (actionMode === 'picker' && adapter.alwaysResolveMulti) {
        const modal = openPickerModal({
          title: `${adapter.name}: ${fallbackUser}`,
          subtitle: 'Scanning all available qualities...',
          username: fallbackUser,
          typeTag: 'video',
          code: itemId,
          postedAt: 0,
          items: [],
          folderPreview: buildTargetFolder(fallbackUser),
          onDownloadItem: downloadPlatformItem,
          onToast: showToast,
          onShowFile: (fileName) => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName }),
          isLoading: true,
          loadingText: 'Searching all available qualities for this video...',
          defaultSelectRecommended: true
        });

        if (adapter.id === 'suno' && actionMode === 'picker' && !itemId) {
        const allRes = await requestMain('PL_CMD_GET_ALL', {}, 5000);
        const allRecs = Array.isArray(allRes?.data) ? allRes.data : [];
        const songItems = [];
        allRecs.forEach((r) => {
          const audioItem = r?.items?.find((it) => it.kind === 'audio') || r?.items?.[0];
          if (audioItem?.url) {
            songItems.push({
              ...audioItem,
              index: songItems.length,
              label: r.title || audioItem.label || `Track ${songItems.length + 1}`
            });
          }
        });
        if (songItems.length === 0) {
          const domRec = adapter.extractDomFallback(document, '', fallbackUser);
          if (domRec?.items?.length) songItems.push(...domRec.items);
        }
        if (songItems.length > 0) {
          openPickerModal({
            title: `Suno Library (${songItems.length} Tracks)`,
            subtitle: 'Select tracks to download as MP3 or ZIP',
            username: fallbackUser,
            typeTag: 'audio',
            code: 'library',
            postedAt: 0,
            items: songItems,
            folderPreview: buildTargetFolder(fallbackUser),
            onDownloadItem: downloadPlatformItem,
            onToast: showToast,
            onShowFile: (fileName) => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName })
          });
          return;
        }
      }

      if (adapter.id === 'suno' && actionMode === 'single' && !itemId) {
        const playingAudio = Array.from(document.querySelectorAll('audio')).find((a) => !a.paused && (a.currentSrc || a.src));
        if (playingAudio) {
          const domPlaying = adapter.extractDomFallback(playingAudio.parentElement || document, '', fallbackUser);
          if (domPlaying?.items?.length) {
            const dlPlaying = await downloadPlatformItem(domPlaying.items[0], {
              username: domPlaying.username || fallbackUser,
              typeTag: 'audio',
              code: domPlaying.id,
              postedAt: domPlaying.takenAt || 0,
              totalCount: 1
            });
            if (dlPlaying.ok) {
              showToast(`Saved ${dlPlaying.filename}`, 'success', 'Show File', () => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName: dlPlaying.filename }));
              return;
            }
          }
        }
      }

      let rec = null;
        if (adapter.apiPatterns?.length > 0 || typeof adapter.resolveOnDemand === 'function') {
          const res = await resolveItemCached(itemId, { preferMulti: true, forceResolve: true });
          if (res?.ok && res.data) rec = res.data;
        }
        if (!rec?.items?.length) {
          rec = adapter.extractDomFallback(targetCard || document, itemId, fallbackUser);
        }
        const items = rec?.items || [];
        const resolvedUser = rec?.username || fallbackUser;
        const resolvedTag = items.length > 1 ? 'carousel' : (rec?.postType || items[0]?.kind || 'video');
        modal?.updateItems(items, {
          isLoading: false,
          subtitle: items.length > 0 ? `${items.length} available qualities & media` : 'No qualities found',
          username: resolvedUser,
          code: rec?.id || itemId,
          typeTag: resolvedTag
        });
        return;
      }

      if (adapter.id === 'suno' && actionMode === 'picker' && !itemId) {
        const allRes = await requestMain('PL_CMD_GET_ALL', {}, 5000);
        const allRecs = Array.isArray(allRes?.data) ? allRes.data : [];
        const songItems = [];
        allRecs.forEach((r) => {
          const audioItem = r?.items?.find((it) => it.kind === 'audio') || r?.items?.[0];
          if (audioItem?.url) {
            songItems.push({
              ...audioItem,
              index: songItems.length,
              label: r.title || audioItem.label || `Track ${songItems.length + 1}`
            });
          }
        });
        if (songItems.length === 0) {
          const domRec = adapter.extractDomFallback(document, '', fallbackUser);
          if (domRec?.items?.length) songItems.push(...domRec.items);
        }
        if (songItems.length > 0) {
          openPickerModal({
            title: `Suno Library (${songItems.length} Tracks)`,
            subtitle: 'Select tracks to download as MP3 or ZIP',
            username: fallbackUser,
            typeTag: 'audio',
            code: 'library',
            postedAt: 0,
            items: songItems,
            folderPreview: buildTargetFolder(fallbackUser),
            onDownloadItem: downloadPlatformItem,
            onToast: showToast,
            onShowFile: (fileName) => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName })
          });
          return;
        }
      }

      if (adapter.id === 'suno' && actionMode === 'single' && !itemId) {
        const playingAudio = Array.from(document.querySelectorAll('audio')).find((a) => !a.paused && (a.currentSrc || a.src));
        if (playingAudio) {
          const domPlaying = adapter.extractDomFallback(playingAudio.parentElement || document, '', fallbackUser);
          if (domPlaying?.items?.length) {
            const dlPlaying = await downloadPlatformItem(domPlaying.items[0], {
              username: domPlaying.username || fallbackUser,
              typeTag: 'audio',
              code: domPlaying.id,
              postedAt: domPlaying.takenAt || 0,
              totalCount: 1
            });
            if (dlPlaying.ok) {
              showToast(`Saved ${dlPlaying.filename}`, 'success', 'Show File', () => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName: dlPlaying.filename }));
              return;
            }
          }
        }
      }

      let rec = null;
      if (adapter.apiPatterns?.length > 0 || typeof adapter.resolveOnDemand === 'function') {
        const res = await resolveItemCached(itemId, { preferMulti: actionMode === 'picker' });
        if (res?.ok && res.data) rec = res.data;
      }
      if (!rec) {
        rec = adapter.extractDomFallback(targetCard || document, itemId, fallbackUser);
      } else if (actionMode === 'picker' && rec.items?.length <= 1) {
        const domMulti = adapter.extractDomFallback(targetCard || document, itemId, fallbackUser);
        if (domMulti?.items?.length > 1) rec = domMulti;
      } else if (targetCard?.querySelector('video') && rec.items?.[0]?.kind === 'image') {
        const domVid = adapter.extractDomFallback(targetCard, itemId, fallbackUser);
        if (domVid?.items?.[0]?.kind === 'video') rec = domVid;
      }

      // Resolve RedGIFs HD MP4 via background Service Worker when post embeds RedGIFs
      if (rec?.redgifsSlug && (!rec.items || rec.items.length === 0)) {
        const rg = await sendBg({ type: 'RESOLVE_REDGIFS_MP4', slug: rec.redgifsSlug });
        if (rg?.success && rg.data?.url) {
          rec = {
            ...rec,
            username: rec.username && rec.username !== 'reddit_user' ? rec.username : (rg.data.username || 'redgifs'),
            takenAt: rec.takenAt || rg.data.takenAt || 0,
            postType: 'video',
            items: [{
              index: 0,
              pk: rec.redgifsSlug,
              kind: 'video',
              url: rg.data.url,
              thumb: rg.data.thumb || '',
              takenAt: rec.takenAt || rg.data.takenAt || 0
            }]
          };
        }
      }

      if (!rec?.items?.length) {
        showToast('No direct MP4/image found on this post. Click "Record Stream" to capture it cleanly.', 'warn');
        return;
      }

      const typeTag = rec.items.length > 1 ? 'carousel' : (rec.postType || rec.items[0].kind || 'post');
      if (actionMode === 'picker' && (rec.items.length > 1 || adapter.id === 'youtube')) {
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
          onShowFile: (fileName) => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName }),
          defaultSelectRecommended: adapter.id === 'youtube'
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
          showToast(`Saved slide 1/${rec.items.length}`, 'success', `Pick Slides (${rec.items.length})`, () => openPickerModal({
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
            onShowFile: (fileName) => sendBg({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName })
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

  function initPlatformHoverOverlay() {
    if (!adapter.cardSelector) return;
    initCardHoverOverlay({
      selector: adapter.cardSelector,
      downloadSvg: DOWNLOAD_SVG,
      stackSvg: STACK_SVG,
      getCardMeta: (card) => {
        if (!card.querySelector('video, audio, img, a[href*="/song/"], shreddit-player, shreddit-player-2, gallery-carousel')) return null;
        if (adapter.id === 'suno' && card.querySelectorAll('a[href*="/song/"]').length > 2) return null;
        const itemId = adapter.extractIdFromCard(card);
        if (adapter.id === 'suno') {
          if (!itemId && !card.querySelector('audio[src]')) return null;
          return {
            itemId,
            isMulti: false,
            placement: 'bottom-right',
            singleLabel: 'Save Audio',
            singleTitle: 'Download this Suno track directly'
          };
        }
        if (adapter.id === 'pinterest') {
          const pinImg = card.querySelector('img[src*="i.pinimg.com"]');
          const hasVideo = Boolean(card.querySelector('video'));
          const knownSlides = itemId ? (pinSlideCountById.get(itemId) || 0) : 0;
          const closeupScope = card.closest?.('[data-test-id="closeup-container"]') || card;
          const domSlideTabs = closeupScope.querySelectorAll('[role="tablist"] [role="tab"], [data-test-id*="carousel" i] img[src*="i.pinimg.com"]').length;
          const isMulti = knownSlides > 1 || domSlideTabs > 1;
          const multiLabel = knownSlides > 1 ? `All Slides (${knownSlides})` : 'All Slides';
          const isThumbFeed = Boolean(!hasVideo && pinImg?.src && !pinImg.src.includes('/originals/'));
          if (isThumbFeed) {
            return {
              itemId,
              isMulti,
              placement: 'bottom-center',
              singleLabel: 'Original HD',
              singleTitle: 'Fetch & download full-size original from Pinterest',
              skipHoverBadge: true,
              onSingleHover: resolveOriginalHoverBadge,
              secondaryLabel: 'Thumb',
              secondaryMode: 'thumb',
              secondaryTitle: 'Download visible thumbnail',
              multiLabel
            };
          }
          return {
            itemId,
            isMulti,
            placement: 'bottom-left',
            singleLabel: 'Save HD',
            multiLabel
          };
        }
        if (adapter.id === 'youtube') {
          const isBackstage = card.matches?.('ytd-backstage-post-thread-renderer');
          if (!isBackstage) {
            const isShortsPlayer = Boolean(
              card.matches?.('ytd-reel-video-renderer') ||
              card.closest?.('ytd-reel-video-renderer') ||
              (card.id === 'movie_player' && window.location.pathname.startsWith('/shorts/'))
            );
            const isWatchPlayer = Boolean(card.id === 'movie_player' && !isShortsPlayer);
            return {
              itemId,
              isMulti: true,
              placement: 'bottom-center',
              bottomOffset: isShortsPlayer ? 148 : (isWatchPlayer ? 82 : 24),
              singleLabel: 'Save HD',
              singleTitle: 'Download best available video/cover',
              multiLabel: 'Qualities'
            };
          }
        }
        const mediaCount = card.querySelectorAll('img[src*="pbs.twimg.com/media"], img[src*="i.redd.it"], img[src*="preview.redd.it"], gallery-carousel li, ytd-backstage-image-renderer').length;
        return {
          itemId,
          isMulti: mediaCount > 1,
          singleLabel: 'Save HD',
          multiLabel: 'All Slides'
        };
      },
      onAction: (card, itemId, mode, btn) => handleMediaSave(card, itemId, mode, btn)
    });
  }

  function syncFloatingBar() {
    const route = adapter.parseRoute(window.location.pathname, window.location.search);
    if (adapter.id === 'pinterest' && route.kind === 'post' && route.itemId && !pinSlideCountById.has(route.itemId)) {
      void resolveItemCached(route.itemId);
    }
    const recState = liveRecorder.getPublicState();
    const hasVid = Boolean(document.querySelector('video'));
    const sig = `${route.kind}:${route.itemId || route.username || ''}:${recState.state}:${hasVid ? 'v1' : 'v0'}`;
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

    if (recState.state === 'SAVING') {
      bar.innerHTML = '<span style="color:#ffffff;font-size:12px;font-weight:600;padding:2px 8px;">Saving recording...</span>';
      document.body.appendChild(bar);
      return;
    }

    if (recState.state === 'RECORDING' || recState.state === 'PAUSED') {
      mountActiveRecBar(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
      document.body.appendChild(bar);
      attachFloatingBarEnhancements(bar, { allowMinimize: false, forceExpanded: true });
      return;
    }

    const brand = document.createElement('div');
    brand.className = 'dig-float-brand';
    brand.innerHTML = DOWNLOAD_SVG;
    bar.appendChild(brand);

    if (route.kind === 'live') {
      const bRec = document.createElement('button');
      bRec.type = 'button'; bRec.className = 'dig-pill-btn dig-pill-carousel';
      bRec.innerHTML = `<span class="dig-live-dot"></span><span>Record ${escapeHtml(adapter.name)} Live</span>`;
      bRec.addEventListener('click', (e) => { e.stopPropagation(); liveRecorder.start(); });
      bar.appendChild(bRec);

      const bTab = document.createElement('button');
      bTab.type = 'button'; bTab.className = 'dig-pill-btn';
      bTab.innerHTML = '<span>Tab Capture</span>';
      bTab.addEventListener('click', (e) => { e.stopPropagation(); liveRecorder.start({ useTabCapture: true }); });
      bar.appendChild(bTab);
    } else {
      const bSave = document.createElement('button');
      bSave.type = 'button'; bSave.className = 'dig-pill-btn';
      bSave.innerHTML = `${DOWNLOAD_SVG}<span>Save ${escapeHtml(adapter.name)}</span>`;
      bSave.addEventListener('click', (e) => { e.stopPropagation(); handleMediaSave(null, route.itemId, 'single', bSave); });
      bar.appendChild(bSave);

      const bPick = document.createElement('button');
      bPick.type = 'button'; bPick.className = 'dig-pill-btn dig-pill-carousel';
      bPick.innerHTML = `${STACK_SVG}<span>Pick Media</span>`;
      bPick.addEventListener('click', (e) => { e.stopPropagation(); handleMediaSave(null, route.itemId, 'picker', bPick); });
      bar.appendChild(bPick);

      if (document.querySelector('video')) {
        const bRec = document.createElement('button');
        bRec.type = 'button'; bRec.className = 'dig-pill-btn';
        bRec.innerHTML = '<span class="dig-live-dot"></span><span>Record Stream</span>';
        bRec.addEventListener('click', (e) => { e.stopPropagation(); liveRecorder.start(); });
        bar.appendChild(bRec);

        const bTab = document.createElement('button');
        bTab.type = 'button'; bTab.className = 'dig-pill-btn';
        bTab.innerHTML = '<span>Tab Capture</span>';
        bTab.addEventListener('click', (e) => { e.stopPropagation(); liveRecorder.start({ useTabCapture: true }); });
        bar.appendChild(bTab);
      }
    }
    appendVideoUtilityButtons(bar, liveRecorder, { enableSnap: prefs.enableSnapAndCleanLink !== false, onToast: showToast });
    document.body.appendChild(bar);
    attachFloatingBarEnhancements(bar, { allowMinimize: true, forceExpanded: false });
  }

  bindCommandPaletteShortcut(() => [
    { id: 'rec', title: `Record ${adapter.name} Live / Stream`, subtitle: 'Capture active video stream', shortcut: 'REC', run: () => liveRecorder.start() },
    { id: 'tab', title: 'Tab Capture (Audio + Video)', subtitle: 'Record full current browser tab', shortcut: 'TAB', run: () => liveRecorder.start({ useTabCapture: true }) },
    { id: 'snap', title: 'Snap HD Video Frame', subtitle: 'Save full-resolution PNG snapshot', shortcut: 'PNG', run: () => liveRecorder.snapActiveFrame() },
    { id: 'mark', title: 'Mark Highlight Timestamp', subtitle: 'Bookmark active live recording point', shortcut: 'MARK', run: () => liveRecorder.markBookmark() },
    { id: 'clean', title: 'Copy Clean URL', subtitle: 'Strip tracking query parameters', shortcut: 'URL', run: () => navigator.clipboard?.writeText(stripTrackingParams(window.location.href)) },
    { id: 'pick', title: 'Open Media Picker', subtitle: 'Select slides and export ZIP', shortcut: 'ZIP', run: () => handleMediaSave(null, adapter.parseRoute(window.location.pathname, window.location.search).itemId, 'picker') },
    { id: 'mgr', title: 'Open Live Studio Manager', subtitle: 'View all active recordings', run: () => sendBg({ type: 'OPEN_LIVE_MANAGER' }) }
  ]);

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const recState = liveRecorder.getPublicState();
    if (message.type === 'SSP_GET_PAGE_STATUS') {
      sendResponse({
        success: true,
        kind: 'social',
        platform: adapter.name,
        route: adapter.parseRoute(window.location.pathname, window.location.search),
        postCount: indexedCount,
        storyTrayCount: 0,
        liveRecState: recState.state,
        prefs
      });
      return true;
    }
    if (message.type === 'SSP_TRIGGER_SOCIAL_ACTION') {
      const route = adapter.parseRoute(window.location.pathname, window.location.search);
      if (message.mode === 'live' || route.kind === 'live') {
        if (recState.state === 'IDLE') liveRecorder.start();
        else liveRecorder.stop('');
      } else {
        handleMediaSave(null, route.itemId, message.mode || 'single');
      }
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

  function mountSunoRowDownloadButtons() {
    if (adapter.id !== 'suno') return;
    const links = document.querySelectorAll('a[href*="/song/"]');
    for (const link of links) {
      const uuid = extractSunoUuid(link.getAttribute('href') || link.href);
      if (!uuid) continue;
      let row = link.parentElement;
      let foundRow = null;
      for (let depth = 0; depth < 7 && row && row !== document.body; depth++) {
        const rect = row.getBoundingClientRect();
        if (rect.width >= 260 && rect.height >= 42 && rect.height <= 190) {
          const songLinks = Array.from(row.querySelectorAll('a[href*="/song/"]'));
          const uniqueIds = new Set(songLinks.map((a) => extractSunoUuid(a.getAttribute('href') || a.href)).filter(Boolean));
          if (uniqueIds.size === 1) {
            foundRow = row;
          } else if (uniqueIds.size > 1) {
            break;
          }
        }
        row = row.parentElement;
      }
      if (!foundRow || foundRow.querySelector(`[data-ssp-suno-dl-btn="${uuid}"]`)) continue;

      const songTitle = String(link.textContent || '').trim();
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'dig-suno-row-dl';
      dlBtn.dataset.sspSunoDlBtn = uuid;
      dlBtn.title = songTitle ? `Download ${songTitle} (MP3)` : 'Download Suno MP3';
      dlBtn.innerHTML = `${DOWNLOAD_SVG}<span>MP3</span>`;
      dlBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        void handleMediaSave(foundRow, uuid, 'single', dlBtn);
      });

      const moreBtn = foundRow.querySelector('button[aria-label*="more" i], button[aria-haspopup="menu"]');
      if (moreBtn && moreBtn.parentElement) {
        moreBtn.parentElement.insertBefore(dlBtn, moreBtn);
      } else {
        foundRow.appendChild(dlBtn);
      }
    }
  }

  let lastHref = window.location.href;
  async function init() {
    await loadPrefs();
    initPlatformHoverOverlay();
    syncFloatingBar();
    if (adapter.id === 'suno') {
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
    window.addEventListener('popstate', () => { syncFloatingBar(); mountSunoRowDownloadButtons(); });
    window.addEventListener('yt-navigate-finish', () => syncFloatingBar());
    setInterval(() => {
      if (window.location.href !== lastHref) { lastHref = window.location.href; syncFloatingBar(); mountSunoRowDownloadButtons(); }
    }, 800);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
}
