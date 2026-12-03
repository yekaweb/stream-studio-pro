import { normalizePostNode } from '../../social/media_extractor.js';

export function extractThreadsRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 22 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractThreadsRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  const hasMedia = Array.isArray(obj.carousel_media) ||
    Array.isArray(obj.video_versions) ||
    Array.isArray(obj.image_versions2?.candidates);

  if (hasMedia && typeof obj.code === 'string' && obj.code.length >= 4) {
    const rec = normalizePostNode(obj);
    if (rec) {
      out.push({
        id: rec.shortcode || rec.pk,
        username: rec.username,
        postType: rec.items.length > 1 ? 'carousel' : (rec.items[0].kind === 'video' ? 'video' : 'post'),
        takenAt: rec.takenAt || 0,
        items: rec.items
      });
      return out;
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractThreadsRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

export const threadsAdapter = {
  id: 'threads',
  code: 'TH',
  name: 'Threads',
  folderName: 'Threads',
  hosts: ['threads.net', 'threads.com'],
  apiPatterns: ['/api/graphql', '/graphql', '/ajax/'],
  keywords: ['image_versions2', 'video_versions', 'carousel_media'],
  cardSelector: 'div[data-pressable-container="true"], article',
  extractRecordsFromJson: extractThreadsRecordsFromJson,

  parseRoute(pathname) {
    const post = pathname.match(/^\/@([^/]+)\/post\/([A-Za-z0-9_-]+)/);
    if (post) return { kind: 'post', username: post[1], itemId: post[2] };
    return { kind: 'feed', username: '', itemId: '' };
  },

  extractIdFromCard(card) {
    for (const a of card.querySelectorAll('a[href*="/post/"]')) {
      const m = (a.getAttribute('href') || '').match(/\/post\/([A-Za-z0-9_-]+)/);
      if (m?.[1]) return m[1];
    }
    return '';
  },

  extractUserFromCard(card) {
    for (const a of card.querySelectorAll('a[href^="/@"]')) {
      const m = (a.getAttribute('href') || '').match(/^\/@([^/?#]+)/);
      if (m?.[1]) return m[1];
    }
    return 'threads_user';
  },

  extractDomFallback(card, itemId, username) {
    const items = [];
    const videos = Array.from(card.querySelectorAll('video')).filter((v) => v.currentSrc || v.src);
    videos.forEach((v) => {
      const src = v.currentSrc || v.src;
      if (src.startsWith('http')) items.push({ index: items.length, pk: `${itemId}_v${items.length}`, kind: 'video', url: src, thumb: v.poster || '', takenAt: 0 });
    });
    const imgs = Array.from(card.querySelectorAll('img')).filter((img) => {
      const r = img.getBoundingClientRect();
      return r.width >= 180 && r.height >= 150 && (img.currentSrc || img.src || '').startsWith('http');
    });
    imgs.forEach((img) => {
      items.push({ index: items.length, pk: `${itemId}_i${items.length}`, kind: 'image', url: img.currentSrc || img.src, thumb: img.src, takenAt: 0 });
    });
    return items.length ? { id: itemId || String(Date.now()), username, postType: items.length > 1 ? 'carousel' : items[0].kind, takenAt: 0, items } : null;
  }
};
