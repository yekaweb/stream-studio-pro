import { createLogger } from '../shared/logger.js';
import { sanitizeFilename, sanitizeFolderPath, isSafeDownloadUrl } from '../shared/sanitize.js';
import {
  putSessionMeta,
  appendSessionChunk,
  getSessionMeta,
  getSessionChunk,
  pruneExpiredSessions
} from '../shared/idb_store.js';
import {
  recordMediaHistory,
  getMediaHistory,
  removeMediaHistoryItem,
  clearMediaHistory
} from '../shared/history_store.js';
import { WATCHLIST_STORAGE_KEY, checkChannelLiveStatus } from '../shared/watchlist.js';

const log = createLogger('background');

const SESSION_KEY_ACTIVE = 'ssp_active_recordings';
const SESSION_KEY_FOLDERS = 'ssp_pending_folders';

const activeLiveRecordings = new Map();
const pendingDownloadFolders = new Map(); // rawFileName -> { folder, targetPath, expiresAt }
const pendingDownloadByUrl = new Map();   // downloadUrl -> { targetPath, expiresAt }
const pendingDownloadById = new Map();    // downloadId -> { targetPath, expiresAt }
let redgifsTokenCache = { token: '', expiresAt: 0 };
let hydrated = false;

async function resolveRedgifsHdMp4(slug) {
  const cleanSlug = String(slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!cleanSlug) return null;

  const fetchToken = async () => {
    const resp = await fetch('https://api.redgifs.com/v2/auth/temporary');
    if (!resp.ok) throw new Error(`RedGIFs auth HTTP ${resp.status}`);
    const data = await resp.json();
    if (!data?.token) throw new Error('RedGIFs token missing');
    redgifsTokenCache = { token: data.token, expiresAt: Date.now() + 20 * 60 * 1000 };
    return data.token;
  };

  let token = (redgifsTokenCache.token && redgifsTokenCache.expiresAt > Date.now())
    ? redgifsTokenCache.token
    : await fetchToken();

  let resp = await fetch(`https://api.redgifs.com/v2/gifs/${encodeURIComponent(cleanSlug)}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (resp.status === 401) {
    token = await fetchToken();
    resp = await fetch(`https://api.redgifs.com/v2/gifs/${encodeURIComponent(cleanSlug)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
  }
  if (!resp.ok) throw new Error(`RedGIFs gif HTTP ${resp.status}`);
  const json = await resp.json();
  const gif = json?.gif;
  const mp4Url = gif?.urls?.hd || gif?.urls?.sd || '';
  if (!mp4Url || !mp4Url.startsWith('https://')) return null;

  return {
    url: mp4Url,
    thumb: gif?.urls?.poster || gif?.urls?.thumbnail || '',
    username: gif?.userName || '',
    takenAt: Number(gif?.createDate || 0) || 0
  };
}

async function hydrateState() {
  if (hydrated) return;
  hydrated = true;
  try {
    const store = chrome.storage.session || chrome.storage.local;
    const data = await store.get([SESSION_KEY_ACTIVE, SESSION_KEY_FOLDERS]);
    const savedActive = data?.[SESSION_KEY_ACTIVE];
    if (Array.isArray(savedActive)) {
      for (const item of savedActive) {
        if (item?.sessionId) activeLiveRecordings.set(item.sessionId, item);
      }
    }
    const savedFolders = data?.[SESSION_KEY_FOLDERS];
    const now = Date.now();
    if (Array.isArray(savedFolders)) {
      for (const [k, v] of savedFolders) {
        if (k && v && v.expiresAt > now) pendingDownloadFolders.set(k, v);
      }
    }
  } catch (err) {
    log.warn('Failed to hydrate session state', err);
  }
}

function persistActiveState() {
  const activeList = Array.from(activeLiveRecordings.values());
  const store = chrome.storage.session || chrome.storage.local;
  store.set({ [SESSION_KEY_ACTIVE]: activeList }).catch((err) => {
    log.warn('Failed to persist active recordings', err);
  });
  chrome.storage.local.set({ activeLiveStreams: activeList }).catch((err) => {
    log.warn('Failed to sync activeLiveStreams to local storage', err);
  });
}

function pruneMapByExpiry(map) {
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (!v || v.expiresAt < now) map.delete(k);
  }
}

function persistPendingFolders() {
  pruneMapByExpiry(pendingDownloadFolders);
  const store = chrome.storage.session || chrome.storage.local;
  store.set({ [SESSION_KEY_FOLDERS]: Array.from(pendingDownloadFolders.entries()) }).catch((err) => {
    log.warn('Failed to persist pending download folders', err);
  });
}

function broadcastLiveStatus() {
  const activeList = Array.from(activeLiveRecordings.values());
  persistActiveState();

  const managerUrl = chrome.runtime.getURL('manager/live_manager.html');
  chrome.tabs.query({ url: `${managerUrl}*` }, (tabs) => {
    if (chrome.runtime.lastError || !Array.isArray(tabs)) return;
    for (const tab of tabs) {
      if (tab.id && tab.id > 0) {
        chrome.tabs.sendMessage(tab.id, {
          type: 'LIVE_STATUS_BROADCAST',
          activeRecordings: activeList
        }).catch((err) => log.debug('Manager tab broadcast skipped', err));
      }
    }
  });
}

// Enforce descriptive filename + subfolder even when CDNs send hash Content-Disposition headers
chrome.downloads.onDeterminingFilename.addListener((downloadItem, suggest) => {
  try {
    pruneMapByExpiry(pendingDownloadFolders);
    pruneMapByExpiry(pendingDownloadByUrl);
    pruneMapByExpiry(pendingDownloadById);

    // 1. Exact match by Chrome downloadId (strongest guarantee for DOWNLOAD_MEDIA_DIRECT)
    if (downloadItem.id && pendingDownloadById.has(downloadItem.id)) {
      const entry = pendingDownloadById.get(downloadItem.id);
      pendingDownloadById.delete(downloadItem.id);
      if (entry?.targetPath) {
        suggest({ filename: entry.targetPath, conflictAction: 'uniquify' });
        return;
      }
    }

    // 2. Exact match by download URL or finalUrl (fires even if onDeterminingFilename races before download() callback)
    const urlsToCheck = [downloadItem.url, downloadItem.finalUrl].filter(Boolean);
    for (const u of urlsToCheck) {
      if (pendingDownloadByUrl.has(u)) {
        const entry = pendingDownloadByUrl.get(u);
        pendingDownloadByUrl.delete(u);
        if (entry?.targetPath) {
          suggest({ filename: entry.targetPath, conflictAction: 'uniquify' });
          return;
        }
      }
    }

    // 3. Match by anchor-triggered Blob filename
    const rawName = (downloadItem.filename || '').split(/[\\/]/).pop();
    if (rawName && pendingDownloadFolders.has(rawName)) {
      const entry = pendingDownloadFolders.get(rawName);
      pendingDownloadFolders.delete(rawName);
      persistPendingFolders();
      if (entry.targetPath) {
        suggest({ filename: entry.targetPath, conflictAction: 'uniquify' });
        return;
      }
      const cleanFolder = sanitizeFolderPath(entry.folder, '');
      const cleanFile = sanitizeFilename(rawName, rawName, 180);
      if (cleanFolder) {
        suggest({ filename: `${cleanFolder}/${cleanFile}`, conflictAction: 'uniquify' });
        return;
      }
    }

    // 4. Emergency auto-save fallback route
    if (rawName && rawName.startsWith('SSP_') && rawName.includes('EmergencySaved')) {
      suggest({ filename: `StreamStudio_Sessions/${sanitizeFilename(rawName, rawName, 180)}`, conflictAction: 'uniquify' });
      return;
    }
  } catch (err) {
    log.warn('Filename routing error', err);
  }
  suggest();
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await hydrateState();
  let changed = false;
  for (const [sId, rec] of activeLiveRecordings.entries()) {
    if (rec.tabId === tabId) {
      activeLiveRecordings.delete(sId);
      changed = true;
    }
  }
  if (changed) broadcastLiveStatus();
});

async function handleMessage(message, sender) {
  await hydrateState();
  const tabId = sender.tab ? sender.tab.id : null;

  switch (message.type) {
    case 'REGISTER_ACTIVE_LIVE': {
      const sId = message.sessionId || `ssp_${Date.now()}`;
      const resolvedTabId = tabId || message.tabId || null;

      if (resolvedTabId) {
        for (const [oldId, oldRec] of activeLiveRecordings.entries()) {
          if (oldRec.tabId === resolvedTabId && oldRec.siteName === message.siteName) {
            activeLiveRecordings.delete(oldId);
          }
        }
      }

      activeLiveRecordings.set(sId, {
        sessionId: sId,
        modelName: message.modelName || 'Live Session',
        avatarUrl: message.avatarUrl || '',
        siteName: message.siteName || 'Stream Studio Pro',
        startTime: message.startTime || Date.now(),
        elapsedSeconds: 0,
        bytesRecorded: 0,
        formattedSize: '0.0 MB',
        formattedDuration: '00:00:00',
        status: 'RECORDING',
        tabId: resolvedTabId,
        pageUrl: message.pageUrl || ''
      });
      broadcastLiveStatus();
      return { success: true, sessionId: sId };
    }

    case 'UPDATE_ACTIVE_LIVE_PROGRESS': {
      const rec = activeLiveRecordings.get(message.sessionId);
      if (!rec) return { success: false };
      if (message.elapsedSeconds !== undefined) rec.elapsedSeconds = message.elapsedSeconds;
      if (message.bytesRecorded !== undefined) rec.bytesRecorded = message.bytesRecorded;
      if (message.formattedSize) rec.formattedSize = message.formattedSize;
      if (message.formattedDuration) rec.formattedDuration = message.formattedDuration;
      if (message.status) rec.status = message.status;
      broadcastLiveStatus();
      return { success: true };
    }

    case 'UNREGISTER_ACTIVE_LIVE': {
      if (activeLiveRecordings.has(message.sessionId)) {
        activeLiveRecordings.delete(message.sessionId);
        broadcastLiveStatus();
      }
      return { success: true };
    }

    case 'STOP_LIVE_SESSION_COMMAND': {
      const sId = message.sessionId;
      const rec = activeLiveRecordings.get(sId);
      if (rec?.tabId) {
        chrome.tabs.sendMessage(rec.tabId, { type: 'REMOTE_STOP_LIVE_RECORDING', sessionId: sId })
          .catch((err) => log.debug('Direct stop message failed', err));
      } else {
        chrome.tabs.query({}, (tabs) => {
          for (const t of tabs || []) {
            if (t.id && t.id > 0) {
              chrome.tabs.sendMessage(t.id, { type: 'REMOTE_STOP_LIVE_RECORDING', sessionId: sId })
                .catch((err) => log.debug('Fallback stop skipped', err));
            }
          }
        });
      }
      setTimeout(() => {
        if (activeLiveRecordings.has(sId)) {
          activeLiveRecordings.delete(sId);
          broadcastLiveStatus();
        }
      }, 3500);
      return { success: true };
    }

    case 'PAUSE_RESUME_LIVE_SESSION_COMMAND': {
      const sId = message.sessionId;
      const rec = activeLiveRecordings.get(sId);
      if (rec?.tabId) {
        chrome.tabs.sendMessage(rec.tabId, { type: 'REMOTE_PAUSE_RESUME_LIVE_RECORDING', sessionId: sId })
          .catch((err) => log.debug('Pause/resume message failed', err));
      }
      return { success: true };
    }

    case 'GET_ACTIVE_LIVE_SESSIONS': {
      return { success: true, recordings: Array.from(activeLiveRecordings.values()) };
    }

    case 'OPEN_SIDE_PANEL': {
      const targetWin = Number(message.windowId) || sender?.tab?.windowId;
      if (chrome.sidePanel?.open && targetWin) {
        try {
          await chrome.sidePanel.open({ windowId: targetWin });
          return { success: true };
        } catch (err) {
          log.warn('Failed to open side panel', err);
          return { success: false, error: err?.message || 'Side panel unavailable' };
        }
      }
      return { success: false, error: 'Side panel API unavailable' };
    }

    case 'OPEN_WELCOME_PAGE': {
      const url = chrome.runtime.getURL('welcome/welcome.html');
      await chrome.tabs.create({ url });
      return { success: true };
    }

    case 'GET_MEDIA_HISTORY': {
      const items = await getMediaHistory();
      return { success: true, items };
    }

    case 'RECORD_MEDIA_HISTORY': {
      if (!message.entry) return { success: false };
      const saved = await recordMediaHistory(message.entry);
      return { success: true, item: saved };
    }

    case 'REMOVE_MEDIA_HISTORY': {
      const items = await removeMediaHistoryItem(message.id);
      return { success: true, items };
    }

    case 'CLEAR_MEDIA_HISTORY': {
      await clearMediaHistory();
      return { success: true, items: [] };
    }

    case 'CHECK_WATCHLIST_NOW': {
      const updated = await runWatchlistCheck({ notifyOfflineSuppressed: true });
      return { success: true, items: updated };
    }

    case 'OPEN_LIVE_MANAGER': {
      const managerUrl = chrome.runtime.getURL('manager/live_manager.html');
      const matching = await chrome.tabs.query({ url: `${managerUrl}*` });
      if (matching?.length > 0) {
        await chrome.tabs.update(matching[0].id, { active: true });
        if (matching[0].windowId) await chrome.windows.update(matching[0].windowId, { focused: true });
      } else {
        await chrome.tabs.create({ url: managerUrl });
      }
      return { success: true };
    }

    case 'CREATE_LIVE_SESSION': {
      if (message.metadata) {
        await chrome.storage.local.set({
          [`live_meta_${message.sessionId}`]: message.metadata,
          latest_live_meta: message.metadata
        });
      }
      await putSessionMeta(message.sessionId, message.metadata || null);
      return { success: true };
    }

    case 'APPEND_LIVE_BASE64_CHUNK': {
      if (!message.sessionId || !message.chunk) return { success: false };
      const count = await appendSessionChunk(message.sessionId, message.chunk);
      return { success: true, count };
    }

    case 'FINALIZE_LIVE_SESSION': {
      activeLiveRecordings.delete(message.sessionId);
      broadcastLiveStatus();
      const rec = await getSessionMeta(message.sessionId);
      if (rec?.metadata) {
        await chrome.storage.local.set({
          [`live_meta_${message.sessionId}`]: rec.metadata,
          latest_live_meta: rec.metadata
        });
      }
      const previewUrl = chrome.runtime.getURL(`manager/live_preview.html?sessionId=${encodeURIComponent(message.sessionId)}`);
      await chrome.tabs.create({ url: previewUrl });
      return { success: true, previewUrl };
    }

    case 'OPEN_LIVE_PREVIEW_TAB': {
      if (!message.sessionId) return { success: false };
      const previewUrl = chrome.runtime.getURL(`manager/live_preview.html?sessionId=${encodeURIComponent(message.sessionId)}`);
      await chrome.tabs.create({ url: previewUrl });
      return { success: true };
    }

    case 'GET_LIVE_SESSION_META': {
      const rec = await getSessionMeta(message.sessionId);
      if (rec?.metadata) {
        return { success: true, metadata: rec.metadata, chunkCount: rec.chunkCount || 0 };
      }
      const fallback = await chrome.storage.local.get([`live_meta_${message.sessionId}`, 'latest_live_meta']);
      const meta = fallback[`live_meta_${message.sessionId}`] || fallback.latest_live_meta;
      return meta ? { success: true, metadata: meta, chunkCount: 0 } : { success: false };
    }

    case 'GET_LIVE_SESSION_CHUNK': {
      const chunk = await getSessionChunk(message.sessionId, message.index);
      if (chunk === null) return { success: false };
      return { success: true, chunk, index: message.index };
    }

    case 'REGISTER_PENDING_DOWNLOAD_FOLDER': {
      if (message.fileName && message.folder) {
        const cleanFolder = sanitizeFolderPath(message.folder, 'StreamStudio_Sessions');
        const cleanFile = sanitizeFilename(message.fileName, message.fileName, 180);
        const targetPath = `${cleanFolder}/${cleanFile}`;
        pendingDownloadFolders.set(message.fileName, {
          folder: cleanFolder,
          targetPath,
          expiresAt: Date.now() + 90000
        });
        if (cleanFile !== message.fileName) {
          pendingDownloadFolders.set(cleanFile, {
            folder: cleanFolder,
            targetPath,
            expiresAt: Date.now() + 90000
          });
        }
        persistPendingFolders();
      }
      return { success: true };
    }

    case 'SHOW_LAST_DOWNLOAD_BY_NAME': {
      const q = message.fileName || '';
      if (!q) {
        chrome.downloads.showDefaultFolder();
        return { success: true };
      }
      const items = await chrome.downloads.search({ query: [q], limit: 3, orderBy: ['-startTime'] });
      if (items?.length > 0) chrome.downloads.show(items[0].id);
      else chrome.downloads.showDefaultFolder();
      return { success: true };
    }

    case 'RESOLVE_REDGIFS_MP4': {
      try {
        const resolved = await resolveRedgifsHdMp4(message.slug);
        if (!resolved) return { success: false, error: 'RedGIFs HD stream not found' };
        return { success: true, data: resolved };
      } catch (err) {
        log.warn('RedGIFs resolver failed', err);
        return { success: false, error: err?.message || 'RedGIFs resolve failed' };
      }
    }

    case 'DOWNLOAD_MEDIA_DIRECT': {
      if (!isSafeDownloadUrl(message.url) || String(message.url).startsWith('blob:')) {
        log.warn('Blocked unsafe or non-fetchable download URL', message.url);
        return { success: false, error: 'Cannot directly download blob/unsafe URL from worker' };
      }
      const cleanFolder = sanitizeFolderPath(message.folder, 'StreamStudio_Media');
      const cleanFile = sanitizeFilename(message.filename, `media_${Date.now()}.mp4`, 180);
      const targetPath = `${cleanFolder}/${cleanFile}`;
      const expiresAt = Date.now() + 90000;

      // Register by URL BEFORE starting download so onDeterminingFilename ALWAYS enforces our exact name
      pendingDownloadByUrl.set(message.url, { targetPath, expiresAt });

      return await new Promise((resolve) => {
        chrome.downloads.download({
          url: message.url,
          filename: targetPath,
          conflictAction: 'uniquify',
          saveAs: false
        }, (dlId) => {
          if (chrome.runtime.lastError || !dlId) {
            pendingDownloadByUrl.delete(message.url);
            resolve({ success: false, error: chrome.runtime.lastError?.message || 'Download failed' });
          } else {
            pendingDownloadById.set(dlId, { targetPath, expiresAt });
            const folderParts = cleanFolder.split('/');
            recordMediaHistory({
              id: `dl_${dlId}_${Date.now()}`,
              filename: cleanFile,
              folder: cleanFolder,
              platform: message.platform || folderParts[1] || 'Media',
              username: message.username || folderParts[2] || 'creator',
              kind: /\.(jpg|jpeg|png|webp|gif)$/i.test(cleanFile) ? 'photo' : 'video',
              sourceUrl: message.url,
              downloadId: dlId,
              timestamp: Date.now()
            }).catch((err) => log.debug('History log skipped', err));
            resolve({ success: true, downloadId: dlId, filename: cleanFile, targetPath });
          }
        });
      });
    }

    case 'FETCH_MEDIA_BYTES_FOR_ZIP': {
      if (!isSafeDownloadUrl(message.url) || String(message.url).startsWith('blob:')) {
        return { success: false, error: 'Unsafe URL for ZIP fetch' };
      }
      try {
        const resp = await fetch(message.url, { credentials: 'omit' });
        if (!resp.ok) return { success: false, error: `HTTP ${resp.status}` };
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('xml') || ct.includes('html')) {
          return { success: false, error: 'Invalid media response' };
        }
        const buf = new Uint8Array(await resp.arrayBuffer());
        if (buf.byteLength < 64) return { success: false, error: 'Empty payload' };
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < buf.length; i += chunk) {
          binary += String.fromCharCode(...buf.subarray(i, i + chunk));
        }
        return { success: true, base64: btoa(binary) };
      } catch (err) {
        return { success: false, error: err?.message || 'Background fetch failed' };
      }
    }

    case 'INJECT_UNIVERSAL_STUDIO': {
      const targetTabId = Number(message.tabId) || tabId;
      if (!targetTabId) return { success: false, error: 'Missing target tab' };
      try {
        await chrome.scripting.insertCSS({
          target: { tabId: targetTabId },
          files: ['content/social/social_overlay.css']
        });
        await chrome.scripting.executeScript({
          target: { tabId: targetTabId },
          files: ['content/universal/universal_ui.js']
        });
        if (message.actionMode) {
          await chrome.tabs.sendMessage(targetTabId, {
            type: 'SSP_TRIGGER_SOCIAL_ACTION',
            mode: message.actionMode
          }).catch((err) => log.debug('Universal post-inject trigger notice', err));
        }
        return { success: true };
      } catch (err) {
        log.warn('Universal injection failed', err);
        return { success: false, error: err?.message || 'Cannot attach to this page' };
      }
    }

    default:
      return { success: false, error: 'Unknown message type' };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message || {}, sender)
    .then((resp) => sendResponse(resp))
    .catch((err) => {
      log.error(`Handler failed for ${message?.type}`, err);
      sendResponse({ success: false, error: err?.message || 'Internal error' });
    });
  return true;
});

function setupContextMenus() {
  if (!chrome.contextMenus?.create) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'ssp-save-media',
      title: 'Save HD Media with Stream Studio',
      contexts: ['image', 'video']
    });
    chrome.contextMenus.create({
      id: 'ssp-open-studio',
      title: 'Record or Scan Page with Stream Studio',
      contexts: ['page']
    });
    chrome.contextMenus.create({
      id: 'ssp-open-sidepanel',
      title: 'Open Stream Studio Side Panel',
      contexts: ['page']
    });
  });
}

async function runWatchlistCheck() {
  try {
    const data = await chrome.storage.local.get(['userSettings', WATCHLIST_STORAGE_KEY]);
    const list = Array.isArray(data?.[WATCHLIST_STORAGE_KEY]) ? data[WATCHLIST_STORAGE_KEY] : [];
    if (data?.userSettings?.enableWatchlistAlerts === false || !list.length) return list;

    const now = Date.now();
    const updated = [];
    for (const item of list) {
      const status = await checkChannelLiveStatus(item);
      const transitionedLive = status.isLive && (!item.isLive || (now - (item.lastNotified || 0) > 30 * 60 * 1000));
      let lastNotified = item.lastNotified || 0;
      if (transitionedLive && chrome.notifications?.create) {
        lastNotified = now;
        chrome.notifications.create(`ssp_live_${item.url}`, {
          type: 'basic',
          iconUrl: 'icons/icon128.png',
          title: `${item.channel} is LIVE on ${item.platform.toUpperCase()}`,
          message: status.title || 'Click to open stream and record with Stream Studio Pro.'
        });
      }
      updated.push({
        ...item,
        isLive: status.isLive,
        title: status.title || '',
        lastChecked: now,
        lastNotified
      });
    }
    await chrome.storage.local.set({ [WATCHLIST_STORAGE_KEY]: updated });
    return updated;
  } catch (err) {
    log.warn('Watchlist check failed', err);
    return [];
  }
}

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'ssp-save-media' && info.srcUrl && isSafeDownloadUrl(info.srcUrl) && !info.srcUrl.startsWith('blob:')) {
      const isVid = info.mediaType === 'video' || /\.(mp4|webm|mov)(\?|$)/i.test(info.srcUrl);
      const ext = isVid ? 'mp4' : 'jpg';
      const file = sanitizeFilename(`ContextSave_${Date.now()}.${ext}`, `ContextSave.${ext}`, 100);
      const targetPath = `StreamStudio_Media/Context_Saves/${file}`;
      chrome.downloads.download({ url: info.srcUrl, filename: targetPath, conflictAction: 'uniquify', saveAs: false }, (dlId) => {
        if (dlId) {
          recordMediaHistory({
            id: `ctx_${dlId}`,
            filename: file,
            folder: 'StreamStudio_Media/Context_Saves',
            platform: 'ContextMenu',
            username: 'web',
            kind: isVid ? 'video' : 'photo',
            sourceUrl: info.srcUrl,
            downloadId: dlId,
            timestamp: Date.now()
          }).catch((err) => log.debug('Context history log skipped', err));
        }
      });
      return;
    }

    if (info.menuItemId === 'ssp-open-sidepanel' && chrome.sidePanel?.open && tab?.windowId) {
      chrome.sidePanel.open({ windowId: tab.windowId }).catch((err) => log.debug('Context side panel skipped', err));
      return;
    }

    if (info.menuItemId === 'ssp-open-studio' && tab?.id) {
      chrome.tabs.sendMessage(tab.id, { type: 'SSP_TRIGGER_SOCIAL_ACTION', mode: 'picker' }, () => {
        if (chrome.runtime.lastError) {
          handleMessage({ type: 'INJECT_UNIVERSAL_STUDIO', tabId: tab.id, actionMode: 'picker' }, { tab })
            .catch((err) => log.debug('Universal context fallback skipped', err));
        }
      });
    }
  });
}

if (chrome.notifications?.onClicked) {
  chrome.notifications.onClicked.addListener((notifId) => {
    if (String(notifId).startsWith('ssp_live_')) {
      const targetUrl = String(notifId).slice('ssp_live_'.length);
      if (/^https:\/\//i.test(targetUrl)) {
        chrome.tabs.create({ url: targetUrl }).catch((err) => log.debug('Notification open failed', err));
      }
      chrome.notifications.clear(notifId);
    }
  });
}

if (chrome.alarms?.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm?.name === 'ssp_watchlist_poll') runWatchlistCheck();
  });
  chrome.alarms.create('ssp_watchlist_poll', { periodInMinutes: 3 });
}

if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false })
    .catch((err) => log.debug('Side panel behavior setup skipped', err));
}

chrome.runtime.onInstalled.addListener((details) => {
  setupContextMenus();
  if (details?.reason === 'install') {
    const welcomeUrl = chrome.runtime.getURL('welcome/welcome.html');
    chrome.tabs.create({ url: welcomeUrl }).catch((err) => log.debug('Welcome tab skipped', err));
  }
});

setupContextMenus();
hydrateState().then(() => pruneExpiredSessions());
