import { createLogger } from './logger.js';

const log = createLogger('idb');
const DB_NAME = 'StreamStudioPreviewDB';
const DB_VERSION = 1;
const STORE_META = 'sessions';
const STORE_CHUNKS = 'chunks';
const MAX_SESSIONS = 3;
const SESSION_TTL_MS = 30 * 60 * 1000;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'sessionId' });
      }
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORE_CHUNKS, { keyPath: 'key' });
        chunkStore.createIndex('bySession', 'sessionId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

export async function pruneExpiredSessions() {
  try {
    const db = await openDb();
    const tx = db.transaction([STORE_META, STORE_CHUNKS], 'readwrite');
    const metaStore = tx.objectStore(STORE_META);
    const chunkStore = tx.objectStore(STORE_CHUNKS);
    const allMeta = await new Promise((resolve, reject) => {
      const r = metaStore.getAll();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => reject(r.error);
    });

    const now = Date.now();
    allMeta.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const toDelete = allMeta.filter((m, idx) => idx >= MAX_SESSIONS || (now - (m.updatedAt || 0)) > SESSION_TTL_MS);

    for (const item of toDelete) {
      metaStore.delete(item.sessionId);
      const idxReq = chunkStore.index('bySession').openKeyCursor(IDBKeyRange.only(item.sessionId));
      await new Promise((resolve) => {
        idxReq.onsuccess = () => {
          const cursor = idxReq.result;
          if (!cursor) { resolve(); return; }
          chunkStore.delete(cursor.primaryKey);
          cursor.continue();
        };
        idxReq.onerror = () => resolve();
      });
    }
    await txDone(tx);
    db.close();
  } catch (err) {
    log.warn('Failed to prune expired preview sessions', err);
  }
}

export async function putSessionMeta(sessionId, metadata) {
  const db = await openDb();
  const tx = db.transaction(STORE_META, 'readwrite');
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

export async function appendSessionChunk(sessionId, chunk) {
  const db = await openDb();
  const tx = db.transaction([STORE_META, STORE_CHUNKS], 'readwrite');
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

export async function getSessionMeta(sessionId) {
  const db = await openDb();
  const tx = db.transaction(STORE_META, 'readonly');
  const rec = await new Promise((resolve, reject) => {
    const r = tx.objectStore(STORE_META).get(sessionId);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => reject(r.error);
  });
  db.close();
  return rec;
}

export async function getSessionChunk(sessionId, index) {
  const db = await openDb();
  const tx = db.transaction(STORE_CHUNKS, 'readonly');
  const rec = await new Promise((resolve, reject) => {
    const r = tx.objectStore(STORE_CHUNKS).get(`${sessionId}#${index}`);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => reject(r.error);
  });
  db.close();
  return rec ? rec.chunk : null;
}
