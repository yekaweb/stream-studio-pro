function parseTwitterDate(createdAt) {
  if (!createdAt) return 0;
  const ms = Date.parse(createdAt);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

function upgradeTwitterImageUrl(rawUrl) {
  if (!rawUrl || !rawUrl.startsWith('http')) return '';
  try {
    const u = new URL(rawUrl);
    if (u.hostname.includes('twimg.com') && u.pathname.includes('/media/')) {
      u.searchParams.set('name', 'orig');
      return u.toString();
    }
  } catch (err) {
    return rawUrl;
  }
  return rawUrl;
}

function pickBestTwitterMp4(variants) {
  if (!Array.isArray(variants)) return '';
  const mp4s = variants
    .filter((v) => v && (v.content_type === 'video/mp4' || String(v.url || '').includes('.mp4')) && typeof v.url === 'string')
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
  return mp4s[0]?.url || '';
}

export function extractXRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 22 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractXRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  const legacy = obj.legacy && typeof obj.legacy === 'object' ? obj.legacy : obj;
  if (obj.legacy && typeof obj.legacy === 'object') seen.add(obj.legacy);
  const mediaList = legacy?.extended_entities?.media || legacy?.entities?.media;
  const tweetId = String(legacy?.id_str || obj.rest_id || '').trim();

  if (tweetId && /^\d{8,}$/.test(tweetId) && Array.isArray(mediaList) && mediaList.length > 0) {
    const userLegacy = obj.core?.user_results?.result?.legacy || obj.core?.user_results?.result?.core || {};
    const username = String(userLegacy.screen_name || obj.screen_name || 'x_user').trim();
    const takenAt = parseTwitterDate(legacy.created_at);

    const items = mediaList.map((m, idx) => {
      if (m.type === 'video' || m.type === 'animated_gif') {
        const url = pickBestTwitterMp4(m.video_info?.variants);
        if (!url) return null;
        return {
          index: idx,
          pk: String(m.id_str || `${tweetId}_${idx + 1}`),
          kind: 'video',
          url,
          thumb: m.media_url_https || '',
          takenAt
        };
      }
      const imgUrl = upgradeTwitterImageUrl(m.media_url_https || m.media_url || '');
      if (!imgUrl) return null;
      return {
        index: idx,
        pk: String(m.id_str || `${tweetId}_${idx + 1}`),
        kind: 'image',
        url: imgUrl,
        thumb: m.media_url_https || imgUrl,
        takenAt
      };
    }).filter(Boolean);

    if (items.length > 0) {
      out.push({
        id: tweetId,
        username,
        postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
        takenAt,
        items
      });
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractXRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

export const xAdapter = {
  id: 'x',
  code: 'X',
  name: 'X (Twitter)',
  folderName: 'X_Twitter',
  hosts: ['x.com', 'twitter.com'],
  apiPatterns: ['/graphql/', '/i/api/', 'TweetDetail', 'HomeTimeline', 'UserTweets', 'SearchTimeline'],
  keywords: ['extended_entities', 'video_info', 'media_url_https'],
  cardSelector: 'article[data-testid="tweet"]',
  extractRecordsFromJson: extractXRecordsFromJson,

  parseRoute(pathname) {
    const live = pathname.match(/^\/i\/broadcasts\/([A-Za-z0-9_-]+)/);
    if (live) return { kind: 'live', username: 'x_broadcast', itemId: live[1] };
    const status = pathname.match(/^\/([^/]+)\/status\/(\d+)/);
    if (status) return { kind: 'post', username: status[1], itemId: status[2] };
    return { kind: 'feed', username: '', itemId: '' };
  },

  extractIdFromCard(card) {
    for (const a of card.querySelectorAll('a[href*="/status/"]')) {
      const m = (a.getAttribute('href') || '').match(/\/status\/(\d+)/);
      if (m?.[1]) return m[1];
    }
    return '';
  },

  extractUserFromCard(card) {
    for (const a of card.querySelectorAll('a[href*="/status/"]')) {
      const m = (a.getAttribute('href') || '').match(/^\/([^/]+)\/status\//);
      if (m?.[1]) return m[1];
    }
    return 'x_user';
  },

  extractDomFallback(card, itemId, username) {
    const items = [];
    const imgs = Array.from(card.querySelectorAll('img[src*="pbs.twimg.com/media/"]'));
    imgs.forEach((img, idx) => {
      items.push({ index: idx, pk: `${itemId || Date.now()}_${idx + 1}`, kind: 'image', url: upgradeTwitterImageUrl(img.src), thumb: img.src, takenAt: 0 });
    });
    if (items.length > 0) {
      return { id: itemId || String(Date.now()), username, postType: items.length > 1 ? 'carousel' : 'post', takenAt: 0, items };
    }
    return null;
  }
};
