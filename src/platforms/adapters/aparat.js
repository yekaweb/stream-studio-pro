export function extractAparatRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 14 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractAparatRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  const attrs = obj.attributes && typeof obj.attributes === 'object' ? obj.attributes : obj;
  if (obj.attributes && typeof obj.attributes === 'object') seen.add(obj.attributes);
  const uid = String(attrs.uid || obj.uid || '').trim();
  const links = attrs.file_link_all || obj.file_link_all;

  if (uid && Array.isArray(links) && links.length > 0) {
    const sorted = links
      .map((entry) => ({
        quality: parseInt(String(entry?.profile || '').replace(/[^\d]/g, ''), 10) || 0,
        url: Array.isArray(entry?.urls) ? entry.urls.find((u) => typeof u === 'string' && u.startsWith('http')) : ''
      }))
      .filter((x) => Boolean(x.url))
      .sort((a, b) => b.quality - a.quality);

    if (sorted[0]) {
      const username = String(attrs.username || attrs.sender_name || 'aparat_channel').trim();
      const takenAt = attrs.sdate_timediff ? Math.floor(Date.now() / 1000) - Number(attrs.sdate_timediff) : 0;
      out.push({
        id: uid,
        username,
        postType: 'video',
        takenAt: takenAt > 0 ? takenAt : 0,
        items: [{
          index: 0,
          pk: uid,
          kind: 'video',
          url: sorted[0].url,
          thumb: attrs.big_poster || attrs.small_poster || '',
          takenAt: takenAt > 0 ? takenAt : 0
        }]
      });
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractAparatRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

export const aparatAdapter = {
  id: 'aparat',
  code: 'AP',
  name: 'Aparat',
  folderName: 'Aparat',
  hosts: ['aparat.com'],
  apiPatterns: ['/api/fa/v1/video/video/show/', '/api/fa/v1/', 'videohash'],
  keywords: ['file_link_all', 'big_poster', 'file_link'],
  cardSelector: '',
  extractRecordsFromJson: extractAparatRecordsFromJson,

  parseRoute(pathname) {
    const live = pathname.match(/^\/([^/]+)\/live\/?$/i);
    if (live) return { kind: 'live', username: live[1], itemId: '' };
    const vid = pathname.match(/^\/v\/([A-Za-z0-9_-]+)/);
    if (vid) return { kind: 'post', username: 'aparat', itemId: vid[1] };
    return { kind: 'feed', username: '', itemId: '' };
  },

  async resolveOnDemand(itemId) {
    if (!itemId) return null;
    try {
      const resp = await fetch(`https://www.aparat.com/api/fa/v1/video/video/show/videohash/${encodeURIComponent(itemId)}`);
      if (!resp.ok) return null;
      const json = await resp.json();
      const recs = extractAparatRecordsFromJson(json);
      return recs[0] || null;
    } catch (err) {
      return null;
    }
  },

  extractIdFromCard: () => '',
  extractUserFromCard: () => {
    const el = document.querySelector('.channel-title, a[href^="/"] .name, .single-details a[href^="/"]');
    return (el?.textContent || '').trim() || 'aparat_channel';
  },
  extractDomFallback: () => null
};
