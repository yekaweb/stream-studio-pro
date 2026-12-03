import { LruMap } from '../shared/lru_map.js';
import { createLogger } from '../shared/logger.js';
import { normalizeTikTokItem } from './media_extractor.js';

const log = createLogger('tiktok-vault');

export function createTikTokVault(onUpdate) {
  const itemsById = new LruMap(350);
  const storiesByUser = new LruMap(100);

  function storeItem(record) {
    if (!record || !record.id || !record.items?.length) return;
    const prev = itemsById.get(record.id);
    const useIncoming = !prev || record.items.length >= prev.items.length;
    const merged = useIncoming ? record : prev;
    itemsById.set(record.id, merged);

    if (merged.postType === 'story' && merged.username) {
      const key = merged.username.toLowerCase();
      const existingPack = storiesByUser.get(key) || { username: merged.username, items: [] };
      const byPk = new Map(existingPack.items.map((x) => [x.pk, x]));
      merged.items.forEach((it) => byPk.set(it.pk, it));
      const allItems = Array.from(byPk.values()).map((it, i) => ({ ...it, index: i }));
      storiesByUser.set(key, { username: merged.username, items: allItems });
    }
    onUpdate?.();
  }

  function scanJsonTree(obj, depth = 0, seen = new WeakSet()) {
    if (!obj || typeof obj !== 'object' || depth > 20 || seen.has(obj)) return;
    seen.add(obj);

    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) scanJsonTree(obj[i], depth + 1, seen);
      return;
    }

    if ((obj.id || obj.aweme_id) && (obj.video || obj.imagePost || obj.image_post_info)) {
      const rec = normalizeTikTokItem(obj);
      if (rec) storeItem(rec);
    }

    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === 'object') scanJsonTree(val, depth + 1, seen);
    }
  }

  function tryParseAndScanText(text) {
    if (!text || text.length < 60) return;
    if (!['playAddr', 'downloadAddr', 'bitrateInfo', 'imagePost', 'image_post_info', 'itemList', 'itemInfo'].some((kw) => text.includes(kw))) {
      return;
    }
    const trimmed = text.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return;
    try {
      scanJsonTree(JSON.parse(trimmed));
    } catch (err) {
      log.debug('TikTok JSON parse skipped', err);
    }
  }

  return {
    itemsById,
    storiesByUser,
    storeItem,
    scanJsonTree,
    tryParseAndScanText
  };
}
