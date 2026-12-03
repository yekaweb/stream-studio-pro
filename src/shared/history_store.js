import { createLogger } from './logger.js';
import { sanitizeFilename, sanitizeFolderPath } from './sanitize.js';

const log = createLogger('history');
const STORAGE_KEY = 'ssp_media_history';
const MAX_HISTORY_ITEMS = 250;

function readRawHistory() {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      resolve([]);
      return;
    }
    chrome.storage.local.get([STORAGE_KEY], (res) => {
      if (chrome.runtime?.lastError) {
        log.debug('Failed to read media history', chrome.runtime.lastError);
        resolve([]);
        return;
      }
      resolve(Array.isArray(res?.[STORAGE_KEY]) ? res[STORAGE_KEY] : []);
    });
  });
}

function writeRawHistory(list) {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      resolve(false);
      return;
    }
    chrome.storage.local.set({ [STORAGE_KEY]: list }, () => {
      if (chrome.runtime?.lastError) {
        log.warn('Failed to write media history', chrome.runtime.lastError);
        resolve(false);
        return;
      }
      resolve(true);
    });
  });
}

export function normalizeHistoryEntry(entry = {}) {
  const timestamp = Number(entry.timestamp) || Date.now();
  const filename = sanitizeFilename(entry.filename || 'media_file', 'media_file', 180);
  const folder = sanitizeFolderPath(entry.folder || 'StreamStudio_Media', 'StreamStudio_Media');
  const id = String(entry.id || `${timestamp}_${filename}`).slice(0, 96);

  return {
    id,
    filename,
    folder,
    platform: sanitizeFilename(entry.platform || 'Media', 'Media', 32),
    username: sanitizeFilename(entry.username || 'creator', 'creator', 48),
    kind: ['video', 'photo', 'audio', 'live'].includes(String(entry.kind || '').toLowerCase())
      ? String(entry.kind).toLowerCase()
      : 'video',
    bytes: Math.max(0, Number(entry.bytes) || 0),
    durationSec: Math.max(0, Number(entry.durationSec) || 0),
    sourceUrl: /^https?:\/\//i.test(String(entry.sourceUrl || '')) ? String(entry.sourceUrl).slice(0, 1200) : '',
    downloadId: Number(entry.downloadId) || 0,
    timestamp
  };
}

export async function getMediaHistory() {
  const list = await readRawHistory();
  return list.sort((a, b) => (Number(b?.timestamp) || 0) - (Number(a?.timestamp) || 0));
}

export async function recordMediaHistory(entry) {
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

export async function removeMediaHistoryItem(id) {
  const current = await readRawHistory();
  const next = current.filter((x) => x && x.id !== id);
  await writeRawHistory(next);
  return next;
}

export async function clearMediaHistory() {
  await writeRawHistory([]);
  return [];
}
