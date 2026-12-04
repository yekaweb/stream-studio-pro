import { LruMap } from '../shared/lru_map.js';
import { createLogger } from '../shared/logger.js';
import { extractSingleItem, normalizePostNode } from './media_extractor.js';

const log = createLogger('social-vault');

export function createMediaVault(onUpdate) {
  const postsByShortcode = new LruMap(300);
  const postsByPk = new LruMap(300);
  const storiesByUser = new LruMap(100);
  const storiesByHighlight = new LruMap(100);
  const storyItemByPk = new LruMap(500);
  const userIdsByUsername = new LruMap(500);

  function mergeRecord(existing, incoming) {
    if (!existing) return incoming;
    const existingBetter =
      existing.items.length > incoming.items.length ||
      (existing.items.length === incoming.items.length &&
       existing.items.filter((x) => x.kind === 'video').length > incoming.items.filter((x) => x.kind === 'video').length);
    return {
      ...existing,
      ...incoming,
      username: (incoming.username && incoming.username !== 'creator') ? incoming.username : existing.username,
      shortcode: incoming.shortcode || existing.shortcode,
      pk: incoming.pk || existing.pk,
      needsFullFetch: existingBetter ? Boolean(existing.needsFullFetch) : Boolean(incoming.needsFullFetch),
      items: existingBetter ? existing.items : incoming.items
    };
  }

  function storePostRecord(record) {
    if (!record || !record.items?.length) return;
    if (record.username && record.userId && /^\d+$/.test(record.userId)) {
      userIdsByUsername.set(record.username.toLowerCase(), record.userId);
    }
    if (record.shortcode) {
      const merged = mergeRecord(postsByShortcode.get(record.shortcode), record);
      postsByShortcode.set(record.shortcode, merged);
      if (merged.pk) postsByPk.set(merged.pk, merged);
    } else if (record.pk) {
      postsByPk.set(record.pk, mergeRecord(postsByPk.get(record.pk), record));
    }
    onUpdate?.();
  }

  function storeStoryTray(tray) {
    if (!tray || typeof tray !== 'object' || !Array.isArray(tray.items) || tray.items.length === 0) return;
    const rawId = String(tray.id || '');
    const isHighlight = rawId.startsWith('highlight:') || tray.reel_type === 'highlight_reel';
    const highlightId = isHighlight ? rawId.replace(/^highlight:/, '') : '';
    const username = (tray.user?.username || tray.owner?.username || '').trim();
    const userId = String(tray.user?.pk || tray.user?.id || tray.owner?.id || (!isHighlight ? rawId : '')).split('_')[0];
    const title = (tray.title || username || 'Story').trim();

    if (username && userId && /^\d+$/.test(userId)) {
      userIdsByUsername.set(username.toLowerCase(), userId);
    }

    const items = tray.items.map((it, idx) => extractSingleItem(it, idx)).filter(Boolean);
    if (items.length === 0) return;

    const record = { id: rawId, isHighlight, highlightId, username: username || 'story_media', userId, title, items };
    if (isHighlight && highlightId) {
      storiesByHighlight.set(highlightId, record);
      items.forEach((item) => { if (item.pk) storyItemByPk.set(item.pk, { trayType: 'highlight', trayKey: highlightId, item }); });
    } else if (username) {
      const key = username.toLowerCase();
      storiesByUser.set(key, record);
      items.forEach((item) => { if (item.pk) storyItemByPk.set(item.pk, { trayType: 'user', trayKey: key, item }); });
    }
    onUpdate?.();
  }

  function scanJsonTree(obj, depth = 0, seen = new WeakSet()) {
    if (!obj || typeof obj !== 'object' || depth > 22 || seen.has(obj)) return;
    seen.add(obj);

    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) scanJsonTree(obj[i], depth + 1, seen);
      return;
    }

    if (typeof obj.username === 'string' && obj.username.length > 0 && (obj.pk || obj.id)) {
      const uid = String(obj.pk || obj.id).split('_')[0];
      if (/^\d{4,}$/.test(uid)) userIdsByUsername.set(obj.username.toLowerCase(), uid);
    }

    if (Array.isArray(obj.items) && obj.items.length > 0) {
      const looksLikeReelTray = Boolean(obj.reel_type) || String(obj.id || '').startsWith('highlight:') ||
        obj.expiring_at !== undefined || (obj.items[0] && (obj.items[0].expiring_at !== undefined || obj.items[0].story_cta !== undefined || obj.items[0].is_reel_media === true));
      if (looksLikeReelTray) storeStoryTray(obj);
    }

    const hasMedia = Array.isArray(obj.carousel_media) || Array.isArray(obj.edge_sidecar_to_children?.edges) ||
      Array.isArray(obj.video_versions) || Array.isArray(obj.image_versions2?.candidates) ||
      typeof obj.video_url === 'string' || typeof obj.display_url === 'string';
    if (hasMedia && (typeof obj.code === 'string' || typeof obj.shortcode === 'string')) {
      const rec = normalizePostNode(obj);
      if (rec) storePostRecord(rec);
    }

    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === 'object') scanJsonTree(val, depth + 1, seen);
    }
  }

  function tryParseAndScanText(text) {
    if (!text || text.length < 40) return;
    if (!['image_versions2', 'video_versions', 'carousel_media', 'display_url', 'video_url', 'reels_media'].some((kw) => text.includes(kw))) return;

    const cleaned = text.replace(/^for\s*\(;;\);\s*/, '');
    if (!cleaned.startsWith('{') && !cleaned.startsWith('[')) return;
    try {
      scanJsonTree(JSON.parse(cleaned));
    } catch (parseErr) {
      for (const line of cleaned.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try {
            scanJsonTree(JSON.parse(trimmed));
          } catch (lineErr) {
            log.debug('Skipped non-JSON NDJSON line', lineErr);
          }
        }
      }
      log.debug('Parsed as NDJSON fallback', parseErr);
    }
  }

  return {
    postsByShortcode,
    postsByPk,
    storiesByUser,
    storiesByHighlight,
    storyItemByPk,
    userIdsByUsername,
    storePostRecord,
    storeStoryTray,
    scanJsonTree,
    tryParseAndScanText
  };
}
