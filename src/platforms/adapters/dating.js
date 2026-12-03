export function extractTinderRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 16 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractTinderRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  const user = obj.user && Array.isArray(obj.user.photos) ? obj.user : (Array.isArray(obj.photos) ? obj : null);
  if (obj.user && Array.isArray(obj.user.photos)) seen.add(obj.user);
  if (user && (user._id || user.id) && user.name) {
    const id = String(user._id || user.id).trim();
    const username = String(user.name).trim();
    const items = user.photos.map((p, idx) => {
      const processed = Array.isArray(p?.processedVideos) && p.processedVideos[0]?.url;
      if (processed) {
        return { index: idx, pk: String(p.id || `${id}_${idx + 1}`), kind: 'video', url: processed, thumb: p.url || '', takenAt: 0 };
      }
      const bestImg = p?.url || (Array.isArray(p?.processedFiles) ? p.processedFiles[0]?.url : '');
      if (!bestImg || !bestImg.startsWith('http')) return null;
      return { index: idx, pk: String(p.id || `${id}_${idx + 1}`), kind: 'image', url: bestImg, thumb: bestImg, takenAt: 0 };
    }).filter(Boolean);

    if (items.length > 0) {
      out.push({
        id,
        username,
        postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
        takenAt: 0,
        items
      });
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractTinderRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

export function extractBadooRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 18 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractBadooRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  const albums = obj.albums || obj.profile_photos;
  const uid = String(obj.user_id || obj.id || '').trim();
  const name = String(obj.name || '').trim();

  if (uid && name && Array.isArray(albums) && albums.length > 0) {
    const rawPhotos = [];
    for (const entry of albums) {
      if (Array.isArray(entry?.photos)) rawPhotos.push(...entry.photos);
      else if (entry?.large_url || entry?.preview_url) rawPhotos.push(entry);
    }
    const items = rawPhotos.map((p, idx) => {
      const vUrl = p?.video_url || p?.large_video_url || '';
      if (vUrl && vUrl.startsWith('http')) {
        return { index: idx, pk: String(p.id || `${uid}_${idx + 1}`), kind: 'video', url: vUrl, thumb: p.large_url || p.preview_url || '', takenAt: 0 };
      }
      const rawUrl = p?.large_url || p?.url || p?.preview_url || '';
      const fixedUrl = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl;
      if (!fixedUrl || !fixedUrl.startsWith('http')) return null;
      return { index: idx, pk: String(p.id || `${uid}_${idx + 1}`), kind: 'image', url: fixedUrl, thumb: fixedUrl, takenAt: 0 };
    }).filter(Boolean);

    if (items.length > 0) {
      out.push({
        id: uid,
        username: name,
        postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
        takenAt: 0,
        items
      });
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractBadooRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

function collectBackgroundAndImgUrls(prefix) {
  const items = [];
  const seen = new Set();

  for (const v of document.querySelectorAll('video')) {
    const src = v.currentSrc || v.src || '';
    if (src && (src.startsWith('http') || src.startsWith('blob:')) && !seen.has(src)) {
      seen.add(src);
      items.push({ index: items.length, pk: `${prefix}_v_${items.length + 1}`, kind: 'video', url: src, thumb: v.poster || '', takenAt: 0 });
    }
  }

  for (const el of document.querySelectorAll('div[style*="background-image"], img')) {
    const r = el.getBoundingClientRect();
    if (r.width < 150 || r.height < 180) continue;
    let url = '';
    if (el.tagName === 'IMG') {
      url = el.currentSrc || el.src || '';
    } else {
      const m = (el.style.backgroundImage || '').match(/url\(["']?(https?:[^"')]+)["']?\)/i);
      if (m?.[1]) url = m[1];
    }
    if (url && url.startsWith('http') && !seen.has(url)) {
      seen.add(url);
      items.push({ index: items.length, pk: `${prefix}_i_${items.length + 1}`, kind: 'image', url, thumb: url, takenAt: 0 });
    }
  }
  return items;
}

export const tinderAdapter = {
  id: 'tinder',
  code: 'TN',
  name: 'Tinder',
  folderName: 'Tinder',
  hosts: ['tinder.com'],
  apiPatterns: ['/v2/recs/', '/v2/matches', '/user/', 'api.gotinder.com'],
  keywords: ['processedFiles', 'processedVideos', 'gotinder'],
  cardSelector: '',
  extractRecordsFromJson: extractTinderRecordsFromJson,

  parseRoute() {
    const nameEl = document.querySelector('[itemprop="name"], h1 span');
    return { kind: 'profile', username: (nameEl?.textContent || '').trim() || 'tinder_profile', itemId: '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: () => {
    const el = document.querySelector('[itemprop="name"], h1 span');
    return (el?.textContent || '').trim() || 'tinder_profile';
  },

  extractDomFallback(card, itemId, username) {
    const items = collectBackgroundAndImgUrls('tn');
    if (!items.length) return null;
    return {
      id: itemId || String(Date.now()),
      username: username || 'tinder_profile',
      postType: items.length > 1 ? 'carousel' : items[0].kind,
      takenAt: 0,
      items
    };
  }
};

export const badooAdapter = {
  id: 'badoo',
  code: 'BD',
  name: 'Badoo',
  folderName: 'Badoo',
  hosts: ['badoo.com'],
  apiPatterns: ['/webapi.phtml', 'SERVER_GET_ENCOUNTERS', 'SERVER_GET_USER'],
  keywords: ['large_url', 'profile_photos', 'albums'],
  cardSelector: '',
  extractRecordsFromJson: extractBadooRecordsFromJson,

  parseRoute() {
    const nameEl = document.querySelector('.profile-header__user-name, [data-qa="profile-info__name"], h1');
    return { kind: 'profile', username: (nameEl?.textContent || '').trim() || 'badoo_profile', itemId: '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: () => {
    const el = document.querySelector('.profile-header__user-name, [data-qa="profile-info__name"], h1');
    return (el?.textContent || '').trim() || 'badoo_profile';
  },

  extractDomFallback(card, itemId, username) {
    const items = collectBackgroundAndImgUrls('bd');
    if (!items.length) return null;
    return {
      id: itemId || String(Date.now()),
      username: username || 'badoo_profile',
      postType: items.length > 1 ? 'carousel' : items[0].kind,
      takenAt: 0,
      items
    };
  }
};
