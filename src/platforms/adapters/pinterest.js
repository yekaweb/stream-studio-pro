function upgradePinImage(url) {
  if (!url || !url.startsWith('http')) return '';
  if (url.includes('i.pinimg.com/')) {
    return url.replace(/i\.pinimg\.com\/\d+x\//, 'i.pinimg.com/originals/');
  }
  return url;
}

export function extractPinterestRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 20 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractPinterestRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  const id = String(obj.id || '').trim();
  if (id && /^\d{8,}$/.test(id) && (obj.images || obj.videos || obj.story_pin_data)) {
    const username = String(obj.pinner?.username || obj.native_creator?.username || 'pinterest_user').trim();
    const takenAt = obj.created_at ? Math.floor(Date.parse(obj.created_at) / 1000) || 0 : 0;
    const items = [];

    // 1. Multi-slide Idea / Story Pin
    if (Array.isArray(obj.story_pin_data?.pages) && obj.story_pin_data.pages.length > 0) {
      obj.story_pin_data.pages.forEach((page, idx) => {
        const blocks = Array.isArray(page.blocks) ? page.blocks : [];
        for (const blk of blocks) {
          const vList = blk.video?.video_list;
          if (vList) {
            const mp4 = Object.values(vList).find((v) => v?.url && String(v.url).includes('.mp4'));
            if (mp4?.url) {
              items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: 'video', url: mp4.url, thumb: mp4.thumbnail || '', takenAt });
              return;
            }
          }
          const origImg = blk.image?.images?.originals?.url || page.image?.images?.originals?.url;
          if (origImg) {
            items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: 'image', url: origImg, thumb: origImg, takenAt });
            return;
          }
        }
      });
    }

    // 2. Video Pin
    if (items.length === 0 && obj.videos?.video_list) {
      const mp4 = Object.values(obj.videos.video_list)
        .filter((v) => v?.url && String(v.url).includes('.mp4'))
        .sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
      if (mp4?.url) {
        items.push({ index: 0, pk: id, kind: 'video', url: mp4.url, thumb: mp4.thumbnail || obj.images?.orig?.url || '', takenAt });
      }
    }

    // 3. Original-resolution Image Pin
    if (items.length === 0 && obj.images) {
      const origUrl = obj.images.orig?.url || obj.images['736x']?.url || obj.images['564x']?.url;
      if (origUrl) {
        items.push({ index: 0, pk: id, kind: 'image', url: upgradePinImage(origUrl), thumb: origUrl, takenAt });
      }
    }

    if (items.length > 0) {
      out.push({
        id,
        username,
        postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
        takenAt,
        items
      });
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractPinterestRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

export const pinterestAdapter = {
  id: 'pinterest',
  code: 'PIN',
  name: 'Pinterest',
  folderName: 'Pinterest',
  hosts: ['pinterest.com'],
  apiPatterns: ['/resource/', '/api/', 'PinResource', 'UserPinsResource', 'HomefeedResource'],
  keywords: ['i.pinimg.com', 'video_list', 'story_pin_data'],
  cardSelector: '[data-test-id="pin"], [data-test-id="closeup-body-image-container"]',
  extractRecordsFromJson: extractPinterestRecordsFromJson,

  parseRoute(pathname) {
    const m = pathname.match(/^\/pin\/(\d+)/);
    if (m) return { kind: 'post', username: 'pinterest', itemId: m[1] };
    return { kind: 'feed', username: '', itemId: '' };
  },

  extractIdFromCard(card) {
    const idAttr = card.getAttribute?.('data-test-pin-id') || '';
    if (idAttr) return idAttr;
    const a = card.querySelector('a[href*="/pin/"]');
    const m = (a?.getAttribute('href') || '').match(/\/pin\/(\d+)/);
    return m?.[1] || '';
  },

  extractUserFromCard() {
    return 'pinterest';
  },

  extractDomFallback(card, itemId, username) {
    const img = card.querySelector('img[src*="i.pinimg.com"]');
    if (!img?.src) return null;
    const orig = upgradePinImage(img.src);
    return {
      id: itemId || String(Date.now()),
      username,
      postType: 'post',
      takenAt: 0,
      items: [{ index: 0, pk: itemId || String(Date.now()), kind: 'image', url: orig, thumb: img.src, takenAt: 0 }]
    };
  }
};
