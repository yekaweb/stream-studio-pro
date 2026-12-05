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

  // src/shared/sanitize.js
  function sanitizeFilename(str, fallback = "Session", maxLen = 48) {
    const cleaned = String(str ?? "").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/\.{2,}/g, "_").replace(/\s+/g, "_").replace(/_+/g, "_").replace(/^[._]+|[._]+$/g, "").slice(0, maxLen);
    return cleaned || fallback;
  }
  function sanitizeFolderPath(folder, fallback = "StreamStudio_Sessions") {
    const raw = String(folder ?? "").replace(/\\/g, "/");
    const segments = raw.split("/").map((seg) => seg.trim()).filter((seg) => seg.length > 0 && seg !== "." && seg !== "..").map((seg) => seg.replace(/[^a-zA-Z0-9_\-]/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "")).filter((seg) => seg.length > 0).slice(0, 4);
    return segments.length > 0 ? segments.join("/") : fallback;
  }
  function isSafeDownloadUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
    try {
      const parsed = new URL(rawUrl);
      return parsed.protocol === "https:" || parsed.protocol === "blob:";
    } catch (err) {
      return false;
    }
  }

  // src/shared/idb_store.js
  var log = createLogger("idb");
  var DB_NAME = "StreamStudioPreviewDB";
  var DB_VERSION = 1;
  var STORE_META = "sessions";
  var STORE_CHUNKS = "chunks";
  var MAX_SESSIONS = 3;
  var SESSION_TTL_MS = 30 * 60 * 1e3;
  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: "sessionId" });
        }
        if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
          const chunkStore = db.createObjectStore(STORE_CHUNKS, { keyPath: "key" });
          chunkStore.createIndex("bySession", "sessionId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    });
  }
  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  }
  async function pruneExpiredSessions() {
    try {
      const db = await openDb();
      const tx = db.transaction([STORE_META, STORE_CHUNKS], "readwrite");
      const metaStore = tx.objectStore(STORE_META);
      const chunkStore = tx.objectStore(STORE_CHUNKS);
      const allMeta = await new Promise((resolve, reject) => {
        const r = metaStore.getAll();
        r.onsuccess = () => resolve(r.result || []);
        r.onerror = () => reject(r.error);
      });
      const now = Date.now();
      allMeta.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const toDelete = allMeta.filter((m, idx) => idx >= MAX_SESSIONS || now - (m.updatedAt || 0) > SESSION_TTL_MS);
      for (const item of toDelete) {
        metaStore.delete(item.sessionId);
        const idxReq = chunkStore.index("bySession").openKeyCursor(IDBKeyRange.only(item.sessionId));
        await new Promise((resolve) => {
          idxReq.onsuccess = () => {
            const cursor = idxReq.result;
            if (!cursor) {
              resolve();
              return;
            }
            chunkStore.delete(cursor.primaryKey);
            cursor.continue();
          };
          idxReq.onerror = () => resolve();
        });
      }
      await txDone(tx);
      db.close();
    } catch (err) {
      log.warn("Failed to prune expired preview sessions", err);
    }
  }
  async function putSessionMeta(sessionId, metadata) {
    const db = await openDb();
    const tx = db.transaction(STORE_META, "readwrite");
    tx.objectStore(STORE_META).put({
      sessionId,
      metadata,
      chunkCount: 0,
      updatedAt: Date.now()
    });
    await txDone(tx);
    db.close();
    await pruneExpiredSessions();
  }
  async function appendSessionChunk(sessionId, chunk) {
    const db = await openDb();
    const tx = db.transaction([STORE_META, STORE_CHUNKS], "readwrite");
    const metaStore = tx.objectStore(STORE_META);
    const chunkStore = tx.objectStore(STORE_CHUNKS);
    const existing = await new Promise((resolve, reject) => {
      const r = metaStore.get(sessionId);
      r.onsuccess = () => resolve(r.result || { sessionId, metadata: null, chunkCount: 0 });
      r.onerror = () => reject(r.error);
    });
    const index = existing.chunkCount || 0;
    chunkStore.put({ key: `${sessionId}#${index}`, sessionId, index, chunk });
    existing.chunkCount = index + 1;
    existing.updatedAt = Date.now();
    metaStore.put(existing);
    await txDone(tx);
    db.close();
    return existing.chunkCount;
  }
  async function getSessionMeta(sessionId) {
    const db = await openDb();
    const tx = db.transaction(STORE_META, "readonly");
    const rec = await new Promise((resolve, reject) => {
      const r = tx.objectStore(STORE_META).get(sessionId);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error);
    });
    db.close();
    return rec;
  }
  async function getSessionChunk(sessionId, index) {
    const db = await openDb();
    const tx = db.transaction(STORE_CHUNKS, "readonly");
    const rec = await new Promise((resolve, reject) => {
      const r = tx.objectStore(STORE_CHUNKS).get(`${sessionId}#${index}`);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error);
    });
    db.close();
    return rec ? rec.chunk : null;
  }

  // src/shared/history_store.js
  var log2 = createLogger("history");
  var STORAGE_KEY = "ssp_media_history";
  var MAX_HISTORY_ITEMS = 250;
  function readRawHistory() {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.storage?.local) {
        resolve([]);
        return;
      }
      chrome.storage.local.get([STORAGE_KEY], (res) => {
        if (chrome.runtime?.lastError) {
          log2.debug("Failed to read media history", chrome.runtime.lastError);
          resolve([]);
          return;
        }
        resolve(Array.isArray(res?.[STORAGE_KEY]) ? res[STORAGE_KEY] : []);
      });
    });
  }
  function writeRawHistory(list) {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.storage?.local) {
        resolve(false);
        return;
      }
      chrome.storage.local.set({ [STORAGE_KEY]: list }, () => {
        if (chrome.runtime?.lastError) {
          log2.warn("Failed to write media history", chrome.runtime.lastError);
          resolve(false);
          return;
        }
        resolve(true);
      });
    });
  }
  function normalizeHistoryEntry(entry = {}) {
    const timestamp = Number(entry.timestamp) || Date.now();
    const filename = sanitizeFilename(entry.filename || "media_file", "media_file", 180);
    const folder = sanitizeFolderPath(entry.folder || "StreamStudio_Media", "StreamStudio_Media");
    const id = String(entry.id || `${timestamp}_${filename}`).slice(0, 96);
    return {
      id,
      filename,
      folder,
      platform: sanitizeFilename(entry.platform || "Media", "Media", 32),
      username: sanitizeFilename(entry.username || "creator", "creator", 48),
      kind: ["video", "photo", "audio", "live"].includes(String(entry.kind || "").toLowerCase()) ? String(entry.kind).toLowerCase() : "video",
      bytes: Math.max(0, Number(entry.bytes) || 0),
      durationSec: Math.max(0, Number(entry.durationSec) || 0),
      sourceUrl: /^https?:\/\//i.test(String(entry.sourceUrl || "")) ? String(entry.sourceUrl).slice(0, 1200) : "",
      downloadId: Number(entry.downloadId) || 0,
      timestamp
    };
  }
  async function getMediaHistory() {
    const list = await readRawHistory();
    return list.sort((a, b) => (Number(b?.timestamp) || 0) - (Number(a?.timestamp) || 0));
  }
  async function recordMediaHistory(entry) {
    const item = normalizeHistoryEntry(entry);
    const current = await readRawHistory();
    const deduped = current.filter((x) => {
      if (!x) return false;
      if (item.sourceUrl && x.sourceUrl === item.sourceUrl && x.filename === item.filename) return false;
      if (x.id === item.id) return false;
      return true;
    });
    const next = [item, ...deduped].slice(0, MAX_HISTORY_ITEMS);
    await writeRawHistory(next);
    return item;
  }
  async function removeMediaHistoryItem(id) {
    const current = await readRawHistory();
    const next = current.filter((x) => x && x.id !== id);
    await writeRawHistory(next);
    return next;
  }
  async function clearMediaHistory() {
    await writeRawHistory([]);
    return [];
  }

  // src/shared/watchlist.js
  var log3 = createLogger("watchlist");
  var WATCHLIST_STORAGE_KEY = "ssp_streamer_watchlist";
  async function checkChannelLiveStatus(item) {
    if (!item?.platform || !item?.channel) return { isLive: false, title: "" };
    const signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(7e3) : void 0;
    try {
      if (item.platform === "twitch") {
        const resp = await fetch(`https://www.twitch.tv/${encodeURIComponent(item.channel)}`, { signal });
        if (!resp.ok) return { isLive: false, title: "" };
        const html = await resp.text();
        const isLive = /"isLiveBroadcast"\s*:\s*true/i.test(html);
        const titleMatch = html.match(/"description"\s*:\s*"([^"]{1,90})"/i);
        return { isLive, title: titleMatch?.[1] || "" };
      }
      if (item.platform === "kick") {
        const resp = await fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(item.channel)}`, { signal });
        if (!resp.ok) return { isLive: false, title: "" };
        const json = await resp.json();
        return {
          isLive: Boolean(json?.livestream?.is_live),
          title: String(json?.livestream?.session_title || "").slice(0, 90)
        };
      }
      if (item.platform === "chzzk") {
        const resp = await fetch(`https://api.chzzk.naver.com/service/v2/channels/${encodeURIComponent(item.channel)}/live-detail`, { signal });
        if (!resp.ok) return { isLive: false, title: "" };
        const json = await resp.json();
        const content = json?.content;
        return {
          isLive: content?.status === "OPEN",
          title: String(content?.liveTitle || "").slice(0, 90)
        };
      }
      if (item.platform === "trovo") {
        const resp = await fetch(`https://trovo.live/s/${encodeURIComponent(item.channel)}`, { signal });
        if (!resp.ok) return { isLive: false, title: "" };
        const html = await resp.text();
        return { isLive: /"isLive"\s*:\s*true/i.test(html), title: "" };
      }
      if (item.platform === "youtube") {
        const resp = await fetch(`https://www.youtube.com/@${encodeURIComponent(item.channel)}/live`, { signal });
        if (!resp.ok) return { isLive: false, title: "" };
        const html = await resp.text();
        const isLive = /"isLive"\s*:\s*true/i.test(html) && /"isLiveContent"\s*:\s*true/i.test(html);
        const titleMatch = html.match(/<title>([^<]{1,90})<\/title>/i);
        return { isLive, title: (titleMatch?.[1] || "").replace(/\s*-\s*YouTube$/i, "") };
      }
    } catch (err) {
      log3.debug(`Watchlist poll skipped for ${item.id}`, err);
    }
    return { isLive: false, title: "" };
  }

  // src/background/index.js
  var log4 = createLogger("background");
  var SESSION_KEY_ACTIVE = "ssp_active_recordings";
  var SESSION_KEY_FOLDERS = "ssp_pending_folders";
  var activeLiveRecordings = /* @__PURE__ */ new Map();
  var pendingDownloadFolders = /* @__PURE__ */ new Map();
  var pendingDownloadByUrl = /* @__PURE__ */ new Map();
  var pendingDownloadById = /* @__PURE__ */ new Map();
  var redgifsTokenCache = { token: "", expiresAt: 0 };
  var hydrated = false;
  async function resolveRedgifsHdMp4(slug) {
    const cleanSlug = String(slug || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!cleanSlug) return null;
    const fetchToken = async () => {
      const resp2 = await fetch("https://api.redgifs.com/v2/auth/temporary");
      if (!resp2.ok) throw new Error(`RedGIFs auth HTTP ${resp2.status}`);
      const data = await resp2.json();
      if (!data?.token) throw new Error("RedGIFs token missing");
      redgifsTokenCache = { token: data.token, expiresAt: Date.now() + 20 * 60 * 1e3 };
      return data.token;
    };
    let token = redgifsTokenCache.token && redgifsTokenCache.expiresAt > Date.now() ? redgifsTokenCache.token : await fetchToken();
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
    const mp4Url = gif?.urls?.hd || gif?.urls?.sd || "";
    if (!mp4Url || !mp4Url.startsWith("https://")) return null;
    return {
      url: mp4Url,
      thumb: gif?.urls?.poster || gif?.urls?.thumbnail || "",
      username: gif?.userName || "",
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
      log4.warn("Failed to hydrate session state", err);
    }
  }
  function persistActiveState() {
    const activeList = Array.from(activeLiveRecordings.values());
    const store = chrome.storage.session || chrome.storage.local;
    store.set({ [SESSION_KEY_ACTIVE]: activeList }).catch((err) => {
      log4.warn("Failed to persist active recordings", err);
    });
    chrome.storage.local.set({ activeLiveStreams: activeList }).catch((err) => {
      log4.warn("Failed to sync activeLiveStreams to local storage", err);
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
      log4.warn("Failed to persist pending download folders", err);
    });
  }
  function broadcastLiveStatus() {
    const activeList = Array.from(activeLiveRecordings.values());
    persistActiveState();
    const managerUrl = chrome.runtime.getURL("manager/live_manager.html");
    chrome.tabs.query({ url: `${managerUrl}*` }, (tabs) => {
      if (chrome.runtime.lastError || !Array.isArray(tabs)) return;
      for (const tab of tabs) {
        if (tab.id && tab.id > 0) {
          chrome.tabs.sendMessage(tab.id, {
            type: "LIVE_STATUS_BROADCAST",
            activeRecordings: activeList
          }).catch((err) => log4.debug("Manager tab broadcast skipped", err));
        }
      }
    });
  }
  chrome.downloads.onDeterminingFilename.addListener((downloadItem, suggest) => {
    try {
      pruneMapByExpiry(pendingDownloadFolders);
      pruneMapByExpiry(pendingDownloadByUrl);
      pruneMapByExpiry(pendingDownloadById);
      if (downloadItem.id && pendingDownloadById.has(downloadItem.id)) {
        const entry = pendingDownloadById.get(downloadItem.id);
        pendingDownloadById.delete(downloadItem.id);
        if (entry?.targetPath) {
          suggest({ filename: entry.targetPath, conflictAction: "uniquify" });
          return;
        }
      }
      const urlsToCheck = [downloadItem.url, downloadItem.finalUrl].filter(Boolean);
      for (const u of urlsToCheck) {
        if (pendingDownloadByUrl.has(u)) {
          const entry = pendingDownloadByUrl.get(u);
          pendingDownloadByUrl.delete(u);
          if (entry?.targetPath) {
            suggest({ filename: entry.targetPath, conflictAction: "uniquify" });
            return;
          }
        }
      }
      const rawName = (downloadItem.filename || "").split(/[\\/]/).pop();
      if (rawName && pendingDownloadFolders.has(rawName)) {
        const entry = pendingDownloadFolders.get(rawName);
        pendingDownloadFolders.delete(rawName);
        persistPendingFolders();
        if (entry.targetPath) {
          suggest({ filename: entry.targetPath, conflictAction: "uniquify" });
          return;
        }
        const cleanFolder = sanitizeFolderPath(entry.folder, "");
        const cleanFile = sanitizeFilename(rawName, rawName, 180);
        if (cleanFolder) {
          suggest({ filename: `${cleanFolder}/${cleanFile}`, conflictAction: "uniquify" });
          return;
        }
      }
      if (rawName && rawName.startsWith("SSP_") && rawName.includes("EmergencySaved")) {
        suggest({ filename: `StreamStudio_Sessions/${sanitizeFilename(rawName, rawName, 180)}`, conflictAction: "uniquify" });
        return;
      }
    } catch (err) {
      log4.warn("Filename routing error", err);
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
      case "REGISTER_ACTIVE_LIVE": {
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
          modelName: message.modelName || "Live Session",
          avatarUrl: message.avatarUrl || "",
          siteName: message.siteName || "Stream Studio Pro",
          startTime: message.startTime || Date.now(),
          elapsedSeconds: 0,
          bytesRecorded: 0,
          formattedSize: "0.0 MB",
          formattedDuration: "00:00:00",
          status: "RECORDING",
          tabId: resolvedTabId,
          pageUrl: message.pageUrl || ""
        });
        broadcastLiveStatus();
        return { success: true, sessionId: sId };
      }
      case "UPDATE_ACTIVE_LIVE_PROGRESS": {
        const rec = activeLiveRecordings.get(message.sessionId);
        if (!rec) return { success: false };
        if (message.elapsedSeconds !== void 0) rec.elapsedSeconds = message.elapsedSeconds;
        if (message.bytesRecorded !== void 0) rec.bytesRecorded = message.bytesRecorded;
        if (message.formattedSize) rec.formattedSize = message.formattedSize;
        if (message.formattedDuration) rec.formattedDuration = message.formattedDuration;
        if (message.status) rec.status = message.status;
        broadcastLiveStatus();
        return { success: true };
      }
      case "UNREGISTER_ACTIVE_LIVE": {
        if (activeLiveRecordings.has(message.sessionId)) {
          activeLiveRecordings.delete(message.sessionId);
          broadcastLiveStatus();
        }
        return { success: true };
      }
      case "STOP_LIVE_SESSION_COMMAND": {
        const sId = message.sessionId;
        const rec = activeLiveRecordings.get(sId);
        if (rec?.tabId) {
          chrome.tabs.sendMessage(rec.tabId, { type: "REMOTE_STOP_LIVE_RECORDING", sessionId: sId }).catch((err) => log4.debug("Direct stop message failed", err));
        } else {
          chrome.tabs.query({}, (tabs) => {
            for (const t of tabs || []) {
              if (t.id && t.id > 0) {
                chrome.tabs.sendMessage(t.id, { type: "REMOTE_STOP_LIVE_RECORDING", sessionId: sId }).catch((err) => log4.debug("Fallback stop skipped", err));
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
      case "PAUSE_RESUME_LIVE_SESSION_COMMAND": {
        const sId = message.sessionId;
        const rec = activeLiveRecordings.get(sId);
        if (rec?.tabId) {
          chrome.tabs.sendMessage(rec.tabId, { type: "REMOTE_PAUSE_RESUME_LIVE_RECORDING", sessionId: sId }).catch((err) => log4.debug("Pause/resume message failed", err));
        }
        return { success: true };
      }
      case "GET_ACTIVE_LIVE_SESSIONS": {
        return { success: true, recordings: Array.from(activeLiveRecordings.values()) };
      }
      case "OPEN_SIDE_PANEL": {
        const targetWin = Number(message.windowId) || sender?.tab?.windowId;
        if (chrome.sidePanel?.open && targetWin) {
          try {
            await chrome.sidePanel.open({ windowId: targetWin });
            return { success: true };
          } catch (err) {
            log4.warn("Failed to open side panel", err);
            return { success: false, error: err?.message || "Side panel unavailable" };
          }
        }
        return { success: false, error: "Side panel API unavailable" };
      }
      case "OPEN_WELCOME_PAGE": {
        const url = chrome.runtime.getURL("welcome/welcome.html");
        await chrome.tabs.create({ url });
        return { success: true };
      }
      case "GET_MEDIA_HISTORY": {
        const items = await getMediaHistory();
        return { success: true, items };
      }
      case "RECORD_MEDIA_HISTORY": {
        if (!message.entry) return { success: false };
        const saved = await recordMediaHistory(message.entry);
        return { success: true, item: saved };
      }
      case "REMOVE_MEDIA_HISTORY": {
        const items = await removeMediaHistoryItem(message.id);
        return { success: true, items };
      }
      case "CLEAR_MEDIA_HISTORY": {
        await clearMediaHistory();
        return { success: true, items: [] };
      }
      case "CHECK_WATCHLIST_NOW": {
        const updated = await runWatchlistCheck({ notifyOfflineSuppressed: true });
        return { success: true, items: updated };
      }
      case "OPEN_LIVE_MANAGER": {
        const managerUrl = chrome.runtime.getURL("manager/live_manager.html");
        const matching = await chrome.tabs.query({ url: `${managerUrl}*` });
        if (matching?.length > 0) {
          await chrome.tabs.update(matching[0].id, { active: true });
          if (matching[0].windowId) await chrome.windows.update(matching[0].windowId, { focused: true });
        } else {
          await chrome.tabs.create({ url: managerUrl });
        }
        return { success: true };
      }
      case "CREATE_LIVE_SESSION": {
        if (message.metadata) {
          await chrome.storage.local.set({
            [`live_meta_${message.sessionId}`]: message.metadata,
            latest_live_meta: message.metadata
          });
        }
        await putSessionMeta(message.sessionId, message.metadata || null);
        return { success: true };
      }
      case "APPEND_LIVE_BASE64_CHUNK": {
        if (!message.sessionId || !message.chunk) return { success: false };
        const count = await appendSessionChunk(message.sessionId, message.chunk);
        return { success: true, count };
      }
      case "FINALIZE_LIVE_SESSION": {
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
      case "OPEN_LIVE_PREVIEW_TAB": {
        if (!message.sessionId) return { success: false };
        const previewUrl = chrome.runtime.getURL(`manager/live_preview.html?sessionId=${encodeURIComponent(message.sessionId)}`);
        await chrome.tabs.create({ url: previewUrl });
        return { success: true };
      }
      case "GET_LIVE_SESSION_META": {
        const rec = await getSessionMeta(message.sessionId);
        if (rec?.metadata) {
          return { success: true, metadata: rec.metadata, chunkCount: rec.chunkCount || 0 };
        }
        const fallback = await chrome.storage.local.get([`live_meta_${message.sessionId}`, "latest_live_meta"]);
        const meta = fallback[`live_meta_${message.sessionId}`] || fallback.latest_live_meta;
        return meta ? { success: true, metadata: meta, chunkCount: 0 } : { success: false };
      }
      case "GET_LIVE_SESSION_CHUNK": {
        const chunk = await getSessionChunk(message.sessionId, message.index);
        if (chunk === null) return { success: false };
        return { success: true, chunk, index: message.index };
      }
      case "REGISTER_PENDING_DOWNLOAD_FOLDER": {
        if (message.fileName && message.folder) {
          const cleanFolder = sanitizeFolderPath(message.folder, "StreamStudio_Sessions");
          const cleanFile = sanitizeFilename(message.fileName, message.fileName, 180);
          const targetPath = `${cleanFolder}/${cleanFile}`;
          pendingDownloadFolders.set(message.fileName, {
            folder: cleanFolder,
            targetPath,
            expiresAt: Date.now() + 9e4
          });
          if (cleanFile !== message.fileName) {
            pendingDownloadFolders.set(cleanFile, {
              folder: cleanFolder,
              targetPath,
              expiresAt: Date.now() + 9e4
            });
          }
          persistPendingFolders();
        }
        return { success: true };
      }
      case "SHOW_LAST_DOWNLOAD_BY_NAME": {
        const q = message.fileName || "";
        if (!q) {
          chrome.downloads.showDefaultFolder();
          return { success: true };
        }
        const items = await chrome.downloads.search({ query: [q], limit: 3, orderBy: ["-startTime"] });
        if (items?.length > 0) chrome.downloads.show(items[0].id);
        else chrome.downloads.showDefaultFolder();
        return { success: true };
      }
      case "RESOLVE_REDGIFS_MP4": {
        try {
          const resolved = await resolveRedgifsHdMp4(message.slug);
          if (!resolved) return { success: false, error: "RedGIFs HD stream not found" };
          return { success: true, data: resolved };
        } catch (err) {
          log4.warn("RedGIFs resolver failed", err);
          return { success: false, error: err?.message || "RedGIFs resolve failed" };
        }
      }
      case "DOWNLOAD_MEDIA_DIRECT": {
        if (!isSafeDownloadUrl(message.url) || String(message.url).startsWith("blob:")) {
          log4.warn("Blocked unsafe or non-fetchable download URL", message.url);
          return { success: false, error: "Cannot directly download blob/unsafe URL from worker" };
        }
        const cleanFolder = sanitizeFolderPath(message.folder, "StreamStudio_Media");
        const cleanFile = sanitizeFilename(message.filename, `media_${Date.now()}.mp4`, 180);
        const targetPath = `${cleanFolder}/${cleanFile}`;
        const expiresAt = Date.now() + 9e4;
        pendingDownloadByUrl.set(message.url, { targetPath, expiresAt });
        return await new Promise((resolve) => {
          chrome.downloads.download({
            url: message.url,
            filename: targetPath,
            conflictAction: "uniquify",
            saveAs: false
          }, (dlId) => {
            if (chrome.runtime.lastError || !dlId) {
              pendingDownloadByUrl.delete(message.url);
              resolve({ success: false, error: chrome.runtime.lastError?.message || "Download failed" });
            } else {
              pendingDownloadById.set(dlId, { targetPath, expiresAt });
              const folderParts = cleanFolder.split("/");
              recordMediaHistory({
                id: `dl_${dlId}_${Date.now()}`,
                filename: cleanFile,
                folder: cleanFolder,
                platform: message.platform || folderParts[1] || "Media",
                username: message.username || folderParts[2] || "creator",
                kind: /\.(jpg|jpeg|png|webp|gif)$/i.test(cleanFile) ? "photo" : "video",
                sourceUrl: message.url,
                downloadId: dlId,
                timestamp: Date.now()
              }).catch((err) => log4.debug("History log skipped", err));
              resolve({ success: true, downloadId: dlId, filename: cleanFile, targetPath });
            }
          });
        });
      }
      case "FETCH_MEDIA_BYTES_FOR_ZIP": {
        if (!isSafeDownloadUrl(message.url) || String(message.url).startsWith("blob:")) {
          return { success: false, error: "Unsafe URL for ZIP fetch" };
        }
        try {
          const resp = await fetch(message.url, { credentials: "omit" });
          if (!resp.ok) return { success: false, error: `HTTP ${resp.status}` };
          const ct = (resp.headers.get("content-type") || "").toLowerCase();
          if (ct.includes("xml") || ct.includes("html")) {
            return { success: false, error: "Invalid media response" };
          }
          const buf = new Uint8Array(await resp.arrayBuffer());
          if (buf.byteLength < 64) return { success: false, error: "Empty payload" };
          let binary = "";
          const chunk = 32768;
          for (let i = 0; i < buf.length; i += chunk) {
            binary += String.fromCharCode(...buf.subarray(i, i + chunk));
          }
          return { success: true, base64: btoa(binary) };
        } catch (err) {
          return { success: false, error: err?.message || "Background fetch failed" };
        }
      }
      case "INJECT_UNIVERSAL_STUDIO": {
        const targetTabId = Number(message.tabId) || tabId;
        if (!targetTabId) return { success: false, error: "Missing target tab" };
        try {
          await chrome.scripting.insertCSS({
            target: { tabId: targetTabId },
            files: ["content/social/social_overlay.css"]
          });
          await chrome.scripting.executeScript({
            target: { tabId: targetTabId },
            files: ["content/universal/universal_ui.js"]
          });
          if (message.actionMode) {
            await chrome.tabs.sendMessage(targetTabId, {
              type: "SSP_TRIGGER_SOCIAL_ACTION",
              mode: message.actionMode
            }).catch((err) => log4.debug("Universal post-inject trigger notice", err));
          }
          return { success: true };
        } catch (err) {
          log4.warn("Universal injection failed", err);
          return { success: false, error: err?.message || "Cannot attach to this page" };
        }
      }
      default:
        return { success: false, error: "Unknown message type" };
    }
  }
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handleMessage(message || {}, sender).then((resp) => sendResponse(resp)).catch((err) => {
      log4.error(`Handler failed for ${message?.type}`, err);
      sendResponse({ success: false, error: err?.message || "Internal error" });
    });
    return true;
  });
  function setupContextMenus() {
    if (!chrome.contextMenus?.create) return;
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: "ssp-save-media",
        title: "Save HD Media with Stream Studio",
        contexts: ["image", "video"]
      });
      chrome.contextMenus.create({
        id: "ssp-open-studio",
        title: "Record or Scan Page with Stream Studio",
        contexts: ["page"]
      });
      chrome.contextMenus.create({
        id: "ssp-open-sidepanel",
        title: "Open Stream Studio Side Panel",
        contexts: ["page"]
      });
    });
  }
  async function runWatchlistCheck() {
    try {
      const data = await chrome.storage.local.get(["userSettings", WATCHLIST_STORAGE_KEY]);
      const list = Array.isArray(data?.[WATCHLIST_STORAGE_KEY]) ? data[WATCHLIST_STORAGE_KEY] : [];
      if (data?.userSettings?.enableWatchlistAlerts === false || !list.length) return list;
      const now = Date.now();
      const updated = [];
      for (const item of list) {
        const status = await checkChannelLiveStatus(item);
        const transitionedLive = status.isLive && (!item.isLive || now - (item.lastNotified || 0) > 30 * 60 * 1e3);
        let lastNotified = item.lastNotified || 0;
        if (transitionedLive && chrome.notifications?.create) {
          lastNotified = now;
          chrome.notifications.create(`ssp_live_${item.url}`, {
            type: "basic",
            iconUrl: "icons/icon128.png",
            title: `${item.channel} is LIVE on ${item.platform.toUpperCase()}`,
            message: status.title || "Click to open stream and record with Stream Studio Pro."
          });
        }
        updated.push({
          ...item,
          isLive: status.isLive,
          title: status.title || "",
          lastChecked: now,
          lastNotified
        });
      }
      await chrome.storage.local.set({ [WATCHLIST_STORAGE_KEY]: updated });
      return updated;
    } catch (err) {
      log4.warn("Watchlist check failed", err);
      return [];
    }
  }
  if (chrome.contextMenus?.onClicked) {
    chrome.contextMenus.onClicked.addListener((info, tab) => {
      if (info.menuItemId === "ssp-save-media" && info.srcUrl && isSafeDownloadUrl(info.srcUrl) && !info.srcUrl.startsWith("blob:")) {
        const isVid = info.mediaType === "video" || /\.(mp4|webm|mov)(\?|$)/i.test(info.srcUrl);
        const ext = isVid ? "mp4" : "jpg";
        const file = sanitizeFilename(`ContextSave_${Date.now()}.${ext}`, `ContextSave.${ext}`, 100);
        const targetPath = `StreamStudio_Media/Context_Saves/${file}`;
        chrome.downloads.download({ url: info.srcUrl, filename: targetPath, conflictAction: "uniquify", saveAs: false }, (dlId) => {
          if (dlId) {
            recordMediaHistory({
              id: `ctx_${dlId}`,
              filename: file,
              folder: "StreamStudio_Media/Context_Saves",
              platform: "ContextMenu",
              username: "web",
              kind: isVid ? "video" : "photo",
              sourceUrl: info.srcUrl,
              downloadId: dlId,
              timestamp: Date.now()
            }).catch((err) => log4.debug("Context history log skipped", err));
          }
        });
        return;
      }
      if (info.menuItemId === "ssp-open-sidepanel" && chrome.sidePanel?.open && tab?.windowId) {
        chrome.sidePanel.open({ windowId: tab.windowId }).catch((err) => log4.debug("Context side panel skipped", err));
        return;
      }
      if (info.menuItemId === "ssp-open-studio" && tab?.id) {
        chrome.tabs.sendMessage(tab.id, { type: "SSP_TRIGGER_SOCIAL_ACTION", mode: "picker" }, () => {
          if (chrome.runtime.lastError) {
            handleMessage({ type: "INJECT_UNIVERSAL_STUDIO", tabId: tab.id, actionMode: "picker" }, { tab }).catch((err) => log4.debug("Universal context fallback skipped", err));
          }
        });
      }
    });
  }
  if (chrome.notifications?.onClicked) {
    chrome.notifications.onClicked.addListener((notifId) => {
      if (String(notifId).startsWith("ssp_live_")) {
        const targetUrl = String(notifId).slice("ssp_live_".length);
        if (/^https:\/\//i.test(targetUrl)) {
          chrome.tabs.create({ url: targetUrl }).catch((err) => log4.debug("Notification open failed", err));
        }
        chrome.notifications.clear(notifId);
      }
    });
  }
  if (chrome.alarms?.onAlarm) {
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm?.name === "ssp_watchlist_poll") runWatchlistCheck();
    });
    chrome.alarms.create("ssp_watchlist_poll", { periodInMinutes: 3 });
  }
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch((err) => log4.debug("Side panel behavior setup skipped", err));
  }
  chrome.runtime.onInstalled.addListener((details) => {
    setupContextMenus();
    if (details?.reason === "install") {
      const welcomeUrl = chrome.runtime.getURL("welcome/welcome.html");
      chrome.tabs.create({ url: welcomeUrl }).catch((err) => log4.debug("Welcome tab skipped", err));
    }
  });
  setupContextMenus();
  hydrateState().then(() => pruneExpiredSessions());
})();
