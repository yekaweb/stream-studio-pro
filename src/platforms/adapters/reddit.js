function unescapeRedditUrl(u) {
  return String(u || '').replace(/&amp;/g, '&');
}

export function extractRedgifsSlug(rawUrl) {
  const s = unescapeRedditUrl(rawUrl);
  const m = s.match(/redgifs\.com\/(?:watch|ifr|i)\/([A-Za-z0-9_-]+)/i);
  return m?.[1] ? m[1].toLowerCase() : '';
}

function querySelectorAllDeep(root, selector) {
  const results = [];
  if (!root) return results;
  const walk = (node) => {
    if (!node || typeof node.querySelectorAll !== 'function') return;
    results.push(...Array.from(node.querySelectorAll(selector)));
    for (const el of node.querySelectorAll('*')) {
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(root);
  return results;
}

export function extractPackagedMediaMp4(packagedJsonStr) {
  if (!packagedJsonStr || typeof packagedJsonStr !== 'string') return '';
  try {
    const data = JSON.parse(packagedJsonStr);
    const perms = data?.playbackMp4s?.permutations;
    if (Array.isArray(perms) && perms.length > 0) {
      const ranked = perms
        .map((p) => ({
          area: (Number(p?.source?.dimensions?.width) || 0) * (Number(p?.source?.dimensions?.height) || 0),
          url: unescapeRedditUrl(p?.source?.url || '')
        }))
        .filter((x) => x.url.startsWith('http'))
        .sort((a, b) => b.area - a.area);
      if (ranked[0]) return ranked[0].url;
    }
  } catch (err) {
    return '';
  }
  return '';
}

export function extractRedditRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 18 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractRedditRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  const post = (obj.kind === 't3' && obj.data) ? obj.data : obj;
  if (obj.kind === 't3' && obj.data) seen.add(obj.data);
  const id = String(post.id || '').trim();

  if (id && post.subreddit && (post.is_gallery || post.media || post.secure_media || post.url_overridden_by_dest || post.preview || Array.isArray(post.crosspost_parent_list))) {
    const username = String(post.author || post.subreddit || 'reddit_user').trim();
    const takenAt = Number(post.created_utc || 0) || 0;
    const xpost = Array.isArray(post.crosspost_parent_list) ? post.crosspost_parent_list[0] : null;
    const items = [];

    const redgifsSlug =
      extractRedgifsSlug(post.url_overridden_by_dest) ||
      extractRedgifsSlug(post.url) ||
      extractRedgifsSlug(xpost?.url_overridden_by_dest) ||
      extractRedgifsSlug(post.media?.oembed?.html) ||
      extractRedgifsSlug(post.secure_media?.oembed?.html) || '';

    // 1. Multi-slide Reddit Gallery
    const gallerySrc = post.is_gallery ? post : (xpost?.is_gallery ? xpost : null);
    if (gallerySrc && Array.isArray(gallerySrc.gallery_data?.items) && gallerySrc.media_metadata) {
      gallerySrc.gallery_data.items.forEach((gItem, idx) => {
        const meta = gallerySrc.media_metadata[gItem.media_id];
        const s = meta?.s;
        const url = unescapeRedditUrl(s?.u || s?.mp4 || s?.gif || '');
        if (url && url.startsWith('http')) {
          const isVid = Boolean(s?.mp4) && !s?.u;
          items.push({
            index: idx,
            pk: gItem.media_id,
            kind: isVid ? 'video' : 'image',
            url,
            thumb: unescapeRedditUrl(meta?.p?.[0]?.u || url),
            takenAt
          });
        }
      });
    }

    // 2. Reddit Hosted Video (v.redd.it)
    const rVid = post.secure_media?.reddit_video ||
      post.media?.reddit_video ||
      xpost?.secure_media?.reddit_video ||
      xpost?.media?.reddit_video;
    if (items.length === 0 && rVid?.fallback_url) {
      items.push({
        index: 0,
        pk: id,
        kind: 'video',
        url: unescapeRedditUrl(rVid.fallback_url),
        thumb: unescapeRedditUrl(post.thumbnail || ''),
        takenAt
      });
    }

    // 3. Embedded GIF / RedGIFs / Imgur Video Preview (reddit_video_preview)
    const vidPreview = post.preview?.reddit_video_preview || xpost?.preview?.reddit_video_preview;
    if (items.length === 0 && vidPreview?.fallback_url) {
      const fUrl = unescapeRedditUrl(vidPreview.fallback_url);
      if (fUrl.startsWith('http')) {
        items.push({
          index: 0,
          pk: id,
          kind: 'video',
          url: fUrl,
          thumb: unescapeRedditUrl(post.preview?.images?.[0]?.source?.url || ''),
          takenAt
        });
      }
    }

    // 4. RedGIFs slug (resolved via background RedGIFs HD API if direct fallback wasn't in Reddit JSON)
    if (items.length === 0 && redgifsSlug) {
      out.push({
        id,
        username,
        postType: 'video',
        takenAt,
        redgifsSlug,
        items: []
      });
      return out;
    }

    // 5. Reddit Animated GIF MP4 variant inside preview.images[0].variants
    const previewImg0 = post.preview?.images?.[0] || xpost?.preview?.images?.[0];
    const variantMp4 = unescapeRedditUrl(previewImg0?.variants?.mp4?.source?.url || '');
    if (items.length === 0 && variantMp4.startsWith('http')) {
      items.push({
        index: 0,
        pk: id,
        kind: 'video',
        url: variantMp4,
        thumb: unescapeRedditUrl(previewImg0?.source?.url || ''),
        takenAt
      });
    }

    // 6. Direct image / mp4 link (i.redd.it, i.imgur.com, etc.)
    if (items.length === 0) {
      const direct = unescapeRedditUrl(post.url_overridden_by_dest || post.url || '');
      if (/\.(jpg|jpeg|png|webp|gif|mp4)(\?|$)/i.test(direct) && direct.startsWith('http')) {
        const isVid = /\.mp4(\?|$)/i.test(direct);
        items.push({ index: 0, pk: id, kind: isVid ? 'video' : 'image', url: direct, thumb: direct, takenAt });
      }
    }

    // 7. High-res preview image fallback
    if (items.length === 0 && previewImg0?.source?.url) {
      const pUrl = unescapeRedditUrl(previewImg0.source.url);
      if (pUrl.startsWith('http')) {
        items.push({ index: 0, pk: id, kind: 'image', url: pUrl, thumb: pUrl, takenAt });
      }
    }

    if (items.length > 0) {
      out.push({
        id,
        username,
        postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
        takenAt,
        redgifsSlug,
        items
      });
      return out;
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractRedditRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

export const redditAdapter = {
  id: 'reddit',
  code: 'RD',
  name: 'Reddit',
  folderName: 'Reddit',
  hosts: ['reddit.com'],
  apiPatterns: ['.json', '/svc/shreddit/', '/api/', 'graphql'],
  keywords: ['reddit_video', 'reddit_video_preview', 'gallery_data', 'media_metadata', 'url_overridden_by_dest'],
  cardSelector: 'shreddit-post, [data-testid="post-container"]',
  extractRecordsFromJson: extractRedditRecordsFromJson,

  getButtonHost(card) {
    return card.querySelector('[slot="post-media-container"], shreddit-media-lightbox-listener') || card;
  },

  parseRoute(pathname) {
    const m = pathname.match(/^\/r\/([^/]+)\/comments\/([a-z0-9]+)/i);
    if (m) return { kind: 'post', username: m[1], itemId: m[2] };
    return { kind: 'feed', username: '', itemId: '' };
  },

  async resolveOnDemand(itemId) {
    if (!itemId) return null;
    try {
      const cleanId = String(itemId).replace(/^t3_/i, '');
      const resp = await fetch(`https://www.reddit.com/comments/${encodeURIComponent(cleanId)}.json?raw_json=1`, {
        method: 'GET',
        credentials: 'include'
      });
      if (!resp.ok) return null;
      const json = await resp.json();
      const recs = extractRedditRecordsFromJson(json);
      return recs[0] || null;
    } catch (err) {
      return null;
    }
  },

  extractIdFromCard(card) {
    const rawId = card.getAttribute?.('id') || card.getAttribute?.('post-id') || '';
    const m = rawId.match(/t3_([a-z0-9]+)/i);
    if (m?.[1]) return m[1];
    const permalink = card.getAttribute?.('permalink') || '';
    const mPerm = permalink.match(/\/comments\/([a-z0-9]+)/i);
    if (mPerm?.[1]) return mPerm[1];
    const link = card.querySelector('a[href*="/comments/"]');
    const m2 = (link?.getAttribute('href') || '').match(/\/comments\/([a-z0-9]+)/i);
    return m2?.[1] || '';
  },

  extractUserFromCard(card) {
    return card.getAttribute?.('author') || card.getAttribute?.('subreddit-name') || 'reddit_user';
  },

  extractDomFallback(card, itemId, username) {
    const scope = card || document;
    const rawTs = card?.getAttribute?.('created-timestamp') || '';
    const takenAt = rawTs ? (Math.floor(Date.parse(rawTs) / 1000) || 0) : 0;
    const items = [];
    const seen = new Set();

    // 1. Detect RedGIFs embed iframe or link on this post card
    let redgifsSlug = extractRedgifsSlug(card?.getAttribute?.('content-href') || '');
    if (!redgifsSlug) {
      const embeds = querySelectorAllDeep(scope, 'iframe[src*="redgifs.com"], a[href*="redgifs.com"], shreddit-embed[html*="redgifs.com"]');
      for (const el of embeds) {
        const candidate = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('html') || '';
        redgifsSlug = extractRedgifsSlug(candidate);
        if (redgifsSlug) break;
      }
    }
    if (redgifsSlug) {
      return { id: itemId || redgifsSlug, username: username || 'reddit_user', postType: 'video', takenAt, redgifsSlug, items: [] };
    }

    // 2. Check shreddit-player / shreddit-player-2 packaged-media-json & direct https mp4 src
    const players = querySelectorAllDeep(scope, 'shreddit-player, shreddit-player-2');
    for (const pl of players) {
      const mp4 = extractPackagedMediaMp4(pl.getAttribute('packaged-media-json') || '');
      if (mp4 && !seen.has(mp4)) {
        seen.add(mp4);
        items.push({ index: items.length, pk: `${itemId}_p${items.length + 1}`, kind: 'video', url: mp4, thumb: pl.getAttribute('poster') || '', takenAt });
      }
      const pSrc = unescapeRedditUrl(pl.getAttribute('src') || '');
      if (pSrc.startsWith('http') && /\.(mp4|webm)(\?|$)/i.test(pSrc) && !seen.has(pSrc)) {
        seen.add(pSrc);
        items.push({ index: items.length, pk: `${itemId}_s${items.length + 1}`, kind: 'video', url: pSrc, thumb: pl.getAttribute('poster') || '', takenAt });
      }
    }

    // 3. Deep Shadow DOM <video> scan — ONLY real https:// MP4 URLs (NEVER MediaSource blob: URLs!)
    if (items.length === 0) {
      const videos = querySelectorAllDeep(scope, 'video');
      for (const v of videos) {
        const src = unescapeRedditUrl(v.currentSrc || v.src || v.querySelector('source')?.src || '');
        if (src.startsWith('https://') && !src.includes('.m3u8') && !seen.has(src)) {
          seen.add(src);
          items.push({ index: items.length, pk: `${itemId}_v${items.length + 1}`, kind: 'video', url: src, thumb: v.poster || '', takenAt });
        }
      }
    }

    // 4. Direct content-href attribute on shreddit-post
    if (items.length === 0 && card?.getAttribute) {
      const href = unescapeRedditUrl(card.getAttribute('content-href') || '');
      if (href.startsWith('http') && /\.(jpg|jpeg|png|webp|gif|mp4)(\?|$)/i.test(href)) {
        const isVid = /\.mp4(\?|$)/i.test(href);
        items.push({ index: 0, pk: itemId || String(Date.now()), kind: isVid ? 'video' : 'image', url: href, thumb: href, takenAt });
      }
    }

    // 5. Deep Shadow DOM high-res image scan
    if (items.length === 0) {
      const imgs = querySelectorAllDeep(scope, 'img[src*="i.redd.it"], img[src*="preview.redd.it"], img[src*="external-preview.redd.it"]').filter((img) => {
        const r = img.getBoundingClientRect();
        return r.width >= 140 && r.height >= 140;
      });
      for (const img of imgs) {
        const url = unescapeRedditUrl(img.currentSrc || img.src || '');
        if (url.startsWith('http') && !seen.has(url)) {
          seen.add(url);
          items.push({ index: items.length, pk: `${itemId}_i${items.length + 1}`, kind: 'image', url, thumb: url, takenAt });
        }
      }
    }

    if (items.length > 0) {
      return {
        id: itemId || String(Date.now()),
        username: username || 'reddit_user',
        postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
        takenAt,
        items
      };
    }
    return null;
  }
};
