import { createLogger } from '../../shared/logger.js';

const log = createLogger('pinterest');

export function upgradePinImage(url) {
  if (!url || !url.startsWith('http')) return '';
  if (url.includes('i.pinimg.com/')) {
    return url.replace(/i\.pinimg\.com\/(?:\d+x(?:_[A-Za-z0-9]+)?|\d+x\d+(?:_[A-Za-z0-9]+)?)\//, 'i.pinimg.com/originals/');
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

  const id = String(obj.id || obj.pin_id || '').trim();
  if (id && /^[A-Za-z0-9_-]{8,}$/.test(id) && (obj.images || obj.videos || obj.story_pin_data || obj.carousel_data)) {
    const username = String(obj.pinner?.username || obj.native_creator?.username || 'pinterest_user').trim();
    const takenAt = obj.created_at ? Math.floor(Date.parse(obj.created_at) / 1000) || 0 : 0;
    const items = [];

    // 0. Carousel Pin (carousel_data.carousel_slots)
    const cSlots = Array.isArray(obj.carousel_data?.carousel_slots)
      ? obj.carousel_data.carousel_slots
      : (Array.isArray(obj.carousel_data?.rich_carousel_slots) ? obj.carousel_data.rich_carousel_slots : []);
    if (cSlots.length > 0) {
      cSlots.forEach((slot, idx) => {
        const sVList = slot?.videos?.video_list;
        if (sVList) {
          const mp4 = Object.values(sVList)
            .filter((v) => v?.url && String(v.url).includes('.mp4'))
            .sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
          if (mp4?.url) {
            items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: 'video', url: mp4.url, thumb: mp4.thumbnail || '', isExactOriginal: true, takenAt });
            return;
          }
        }
        const imgs = slot?.images;
        if (imgs) {
          const exactObj = imgs.orig || imgs.originals || null;
          const bestObj = exactObj || imgs['1200x'] || imgs['736x'] || imgs['564x'] || imgs['474x'] || imgs['236x'] || null;
          const bestUrl = exactObj?.url || bestObj?.url || '';
          const thumbUrl = imgs['474x']?.url || imgs['236x']?.url || imgs['736x']?.url || bestUrl;
          if (bestUrl) {
            items.push({
              index: idx,
              pk: `${id}_${idx + 1}`,
              kind: 'image',
              url: exactObj?.url || upgradePinImage(bestUrl),
              thumb: thumbUrl,
              width: Number(bestObj?.width) || 0,
              height: Number(bestObj?.height) || 0,
              isExactOriginal: Boolean(exactObj?.url),
              takenAt
            });
          }
        }
      });
    }

    // 1. Multi-slide Idea / Story Pin
    if (items.length === 0 && Array.isArray(obj.story_pin_data?.pages) && obj.story_pin_data.pages.length > 0) {
      obj.story_pin_data.pages.forEach((page, idx) => {
        const pageVList = page.video?.video_list;
        if (pageVList) {
          const mp4 = Object.values(pageVList)
            .filter((v) => v?.url && String(v.url).includes('.mp4'))
            .sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
          if (mp4?.url) {
            items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: 'video', url: mp4.url, thumb: mp4.thumbnail || '', takenAt });
            return;
          }
        }
        const blocks = Array.isArray(page.blocks) ? page.blocks : [];
        for (const blk of blocks) {
          const vList = blk.video?.video_list;
          if (vList) {
            const mp4 = Object.values(vList)
              .filter((v) => v?.url && String(v.url).includes('.mp4'))
              .sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
            if (mp4?.url) {
              items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: 'video', url: mp4.url, thumb: mp4.thumbnail || '', takenAt });
              return;
            }
          }
          const blkImgs = blk.image?.images || page.image?.images;
          const exactBlk = blkImgs?.originals?.url || blkImgs?.orig?.url || '';
          const fallbackBlk = exactBlk || blkImgs?.['1200x']?.url || blkImgs?.['736x']?.url || blkImgs?.['564x']?.url || blkImgs?.['474x']?.url || '';
          if (fallbackBlk) {
            items.push({
              index: idx,
              pk: `${id}_${idx + 1}`,
              kind: 'image',
              url: exactBlk || upgradePinImage(fallbackBlk),
              thumb: blkImgs?.['474x']?.url || blkImgs?.['236x']?.url || fallbackBlk,
              isExactOriginal: Boolean(exactBlk),
              takenAt
            });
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

    // 3. Original-resolution Image Pin (skip image fallback if video_list exists without MP4 yet so resolveOnDemand fetches MP4)
    if (items.length === 0 && obj.images && !obj.videos?.video_list) {
      const exactOrigObj = obj.images.orig || null;
      const bestObj = exactOrigObj || obj.images['1200x'] || obj.images['736x'] || obj.images['564x'] || obj.images['474x'] || obj.images['236x'] || null;
      const exactOrig = exactOrigObj?.url || '';
      const bestUrl = exactOrig || bestObj?.url || '';
      const thumbUrl = obj.images['474x']?.url || obj.images['236x']?.url || obj.images['736x']?.url || bestUrl;
      if (bestUrl) {
        items.push({
          index: 0,
          pk: id,
          kind: 'image',
          url: exactOrig || upgradePinImage(bestUrl),
          thumb: thumbUrl,
          width: Number(bestObj?.width) || 0,
          height: Number(bestObj?.height) || 0,
          isExactOriginal: Boolean(exactOrig),
          takenAt
        });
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
  cardSelector: '[data-test-id="pin"], [data-test-id="closeup-body-image-container"], [data-test-id="story-pin-closeup-page"], [data-test-id="pin-visual-wrapper"], [data-test-id="closeup-container"]',
  extractRecordsFromJson: extractPinterestRecordsFromJson,

  parseRoute(pathname) {
    const m = pathname.match(/^\/pin\/([A-Za-z0-9_-]+)/);
    if (m) return { kind: 'post', username: 'pinterest', itemId: m[1] };
    return { kind: 'feed', username: '', itemId: '' };
  },

  extractIdFromCard(card) {
    const pageMatch = window.location.pathname.match(/^\/pin\/([A-Za-z0-9_-]+)/);
    if (pageMatch?.[1] && card?.matches?.('[data-test-id="closeup-container"], [data-test-id="story-pin-closeup-page"], [data-test-id="closeup-body-image-container"], [data-test-id="pin-visual-wrapper"]')) {
      return pageMatch[1];
    }
    const idAttr = card.getAttribute?.('data-test-pin-id') || '';
    if (idAttr) return idAttr;
    const a = card.querySelector('a[href*="/pin/"]');
    const m = (a?.getAttribute('href') || '').match(/\/pin\/([A-Za-z0-9_-]+)/);
    if (m?.[1]) return m[1];
    return pageMatch?.[1] || '';
  },

  extractUserFromCard() {
    return 'pinterest';
  },

  extractDomFallback(card, itemId, username) {
    const scope = (card === document)
      ? (document.querySelector('[data-test-id="closeup-container"], [data-test-id="story-pin-closeup-page"], [data-test-id="closeup-body-image-container"], main') || document)
      : card;

    const vid = scope.querySelector('video');
    const vidSrc = vid?.currentSrc || vid?.src || '';
    if (vidSrc && vidSrc.startsWith('http') && vidSrc.includes('.mp4')) {
      return {
        id: itemId || String(Date.now()),
        username,
        postType: 'video',
        takenAt: 0,
        items: [{ index: 0, pk: itemId || String(Date.now()), kind: 'video', url: vidSrc, thumb: vid?.poster || '', isExactOriginal: true, takenAt: 0 }]
      };
    }
    if (vid && card === document) return null;

    // Collect carousel slide thumbnails when visible in closeup or card DOM
    const closeupScope = scope.closest?.('[data-test-id="closeup-container"]')
      || (window.location.pathname.startsWith('/pin/') ? document.querySelector('[data-test-id="closeup-container"]') : null)
      || scope;
    const carouselImgs = Array.from(closeupScope.querySelectorAll('[role="tablist"] img[src*="i.pinimg.com"], [data-test-id*="carousel" i] img[src*="i.pinimg.com"], [data-test-id="story-pin-closeup-page"] img[src*="i.pinimg.com"]'));
    if (carouselImgs.length > 1) {
      const seenKeys = new Set();
      const slideItems = [];
      for (const im of carouselImgs) {
        if (!im.src || im.src.includes('75x75_RS') || im.src.includes('30x30_RS')) continue;
        const orig = upgradePinImage(im.src);
        const key = orig.replace(/^https?:\/\/i\.pinimg\.com\/[^/]+\//, '');
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        slideItems.push({
          index: slideItems.length,
          pk: `${itemId || 'pin'}_${slideItems.length + 1}`,
          kind: 'image',
          url: orig,
          thumb: im.src,
          isExactOriginal: im.src.includes('/originals/'),
          takenAt: 0
        });
      }
      if (slideItems.length > 1) {
        return {
          id: itemId || String(Date.now()),
          username,
          postType: 'carousel',
          takenAt: 0,
          items: slideItems
        };
      }
    }

    const img = scope.querySelector('img[src*="i.pinimg.com"]');
    if (!img?.src) return null;
    const orig = upgradePinImage(img.src);
    return {
      id: itemId || String(Date.now()),
      username,
      postType: 'post',
      takenAt: 0,
      items: [{ index: 0, pk: itemId || String(Date.now()), kind: 'image', url: orig, thumb: img.src, isExactOriginal: img.src.includes('/originals/'), takenAt: 0 }]
    };
  },

  async resolveOnDemand(itemId) {
    const pinId = String(itemId || '').trim();
    if (!pinId || !/^[A-Za-z0-9_-]{8,}$/.test(pinId)) return null;

    // 1. Fast internal Pinterest PinResource JSON endpoint (authenticated session)
    try {
      const dataParam = JSON.stringify({ options: { id: pinId, field_set_key: 'detailed' }, context: {} });
      const apiUrl = `https://www.pinterest.com/resource/PinResource/get/?source_url=${encodeURIComponent(`/pin/${pinId}/`)}&data=${encodeURIComponent(dataParam)}`;
      const res = await fetch(apiUrl, {
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Pinterest-AppState': 'active' }
      });
      if (res.ok) {
        const json = await res.json();
        const records = extractPinterestRecordsFromJson(json);
        const match = records.find((r) => r.id === pinId) || records[0];
        if (match?.items?.length) return match;
      }
    } catch (err) {
      log.debug('PinResource fetch fallback', err);
    }

    // 2. Fallback: fetch the pin HTML page and extract embedded JSON / video MP4 / originals URL
    try {
      const res = await fetch(`https://www.pinterest.com/pin/${pinId}/`, { credentials: 'include' });
      if (!res.ok) return null;
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      for (const sc of doc.querySelectorAll('script[type="application/json"], script#__PWS_DATA__')) {
        const txt = sc.textContent?.trim();
        if (!txt || (!txt.includes('i.pinimg.com') && !txt.includes('v1.pinimg.com'))) continue;
        try {
          const records = extractPinterestRecordsFromJson(JSON.parse(txt));
          const match = records.find((r) => r.id === pinId) || records[0];
          if (match?.items?.length) return match;
        } catch (err) {
          log.debug('Pin HTML JSON parse skipped', err);
        }
      }
      const mp4Match = html.match(/https:\/\/v\d*\.pinimg\.com\/videos\/[^"'\s\\<>]+\.mp4/);
      if (mp4Match) {
        return {
          id: pinId,
          username: 'pinterest',
          postType: 'video',
          takenAt: 0,
          items: [{ index: 0, pk: pinId, kind: 'video', url: mp4Match[0], thumb: '', isExactOriginal: true, takenAt: 0 }]
        };
      }
      const origMatch = html.match(/https:\/\/i\.pinimg\.com\/originals\/[^"'\s\\<>]+/);
      if (origMatch) {
        return {
          id: pinId,
          username: 'pinterest',
          postType: 'post',
          takenAt: 0,
          items: [{ index: 0, pk: pinId, kind: 'image', url: origMatch[0], thumb: origMatch[0], isExactOriginal: true, takenAt: 0 }]
        };
      }
    } catch (err) {
      log.debug('Pin HTML fallback failed', err);
    }
    return null;
  }
};
