function detectDiscordChannelName() {
  if (typeof document === 'undefined') return 'discord_channel';
  const selectors = ['h1[class*="title"]', '[class*="channelName"]', 'header [class*="name"]', 'title'];
  for (const sel of selectors) {
    const txt = (document.querySelector(sel)?.textContent || '').trim().replace(/^#\s*/, '').replace(/\s*\|\s*Discord.*$/i, '');
    if (txt && txt.length <= 64) return txt;
  }
  return 'discord_channel';
}

function isMediaUrlOrMime(url, contentType = '') {
  const ct = String(contentType || '').toLowerCase();
  if (ct.startsWith('image/') || ct.startsWith('video/')) return true;
  return /\.(?:png|jpe?g|webp|gif|mp4|mov|webm)(?:\?|$)/i.test(String(url || ''));
}

export function extractDiscordRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 10 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractDiscordRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  if (obj.id && Array.isArray(obj.attachments) && obj.attachments.length > 0) {
    const items = [];
    for (const att of obj.attachments) {
      const url = String(att?.url || att?.proxy_url || '').trim();
      if (!/^https?:\/\//i.test(url) || !isMediaUrlOrMime(url, att?.content_type)) continue;
      const isVideo = String(att?.content_type || '').toLowerCase().startsWith('video/') || /\.(?:mp4|mov|webm)(?:\?|$)/i.test(url);
      items.push({
        index: items.length,
        pk: String(att.id || `${obj.id}_${items.length + 1}`),
        kind: isVideo ? 'video' : 'image',
        url,
        thumb: String(att.proxy_url || url),
        takenAt: obj.timestamp ? Math.floor(Date.parse(obj.timestamp) / 1000) || 0 : 0
      });
    }
    if (items.length > 0) {
      const author = String(obj.author?.username || 'discord_user').trim();
      out.push({
        id: String(obj.id),
        username: author,
        postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
        takenAt: items[0].takenAt,
        items
      });
      return out;
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractDiscordRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

export const discordAdapter = {
  id: 'discord',
  code: 'DC',
  name: 'Discord',
  folderName: 'Discord',
  hosts: ['discord.com'],
  apiPatterns: ['/api/v9/channels/', '/api/v10/channels/', '/messages'],
  keywords: ['attachments', 'proxy_url', 'cdn.discordapp.com'],
  cardSelector: '',
  preferInPageBlobFetch: true,
  extractRecordsFromJson: extractDiscordRecordsFromJson,

  parseRoute(pathname) {
    const segs = String(pathname || '').split('/').filter(Boolean);
    if (segs[0] === 'channels' && segs[1]) {
      return {
        kind: 'chat',
        username: detectDiscordChannelName(),
        itemId: segs[2] || segs[1]
      };
    }
    return { kind: 'feed', username: '', itemId: '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: detectDiscordChannelName,

  extractDomFallback(card, itemId, username) {
    if (typeof document === 'undefined') return null;
    const scope = card || document;
    const items = [];
    const seen = new Set();

    for (const v of scope.querySelectorAll('video')) {
      const src = v.currentSrc || v.src || v.querySelector('source')?.src || '';
      if (!src || !/^https?:\/\//i.test(src) || seen.has(src)) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `dc_v_${items.length + 1}`, kind: 'video', url: src, thumb: v.poster || '', takenAt: 0 });
    }

    for (const a of scope.querySelectorAll('a[href*="cdn.discordapp.com/attachments"], a[href*="media.discordapp.net/attachments"]')) {
      const href = a.href || '';
      if (!href || seen.has(href) || !isMediaUrlOrMime(href)) continue;
      seen.add(href);
      const isVideo = /\.(?:mp4|mov|webm)(?:\?|$)/i.test(href);
      items.push({ index: items.length, pk: `dc_a_${items.length + 1}`, kind: isVideo ? 'video' : 'image', url: href, thumb: href, takenAt: 0 });
    }

    for (const img of scope.querySelectorAll('img')) {
      const src = img.currentSrc || img.src || '';
      if (!src || seen.has(src) || src.startsWith('data:')) continue;
      if (/\/(?:avatars|emojis|stickers|icons)\//i.test(src)) continue;
      const r = img.getBoundingClientRect();
      if (r.width < 140 || r.height < 140) continue;
      const fullSrc = src.replace(/([?&])(width|height)=\d+/gi, '').replace(/[?&]$/, '');
      seen.add(src);
      items.push({ index: items.length, pk: `dc_i_${items.length + 1}`, kind: 'image', url: fullSrc, thumb: src, takenAt: 0 });
    }

    if (!items.length) return null;
    return {
      id: itemId || String(Date.now()),
      username: username || detectDiscordChannelName(),
      postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
      takenAt: 0,
      items
    };
  }
};

function detectSteamContextName() {
  if (typeof document === 'undefined') return 'steam_media';
  const selectors = ['#appHubAppName', '.apphub_AppName', '.broadcast_channel_name', '.workshopItemTitle', 'h1'];
  for (const sel of selectors) {
    const txt = (document.querySelector(sel)?.textContent || '').trim();
    if (txt && txt.length <= 80) return txt;
  }
  return 'steam_media';
}

export const steamAdapter = {
  id: 'steam',
  code: 'STM',
  name: 'Steam',
  folderName: 'Steam',
  hosts: ['steamcommunity.com', 'store.steampowered.com'],
  apiPatterns: ['/broadcast/getbroadcastmpd/', 'appdetails'],
  keywords: ['steamstatic', 'steamusercontent'],
  cardSelector: '',
  extractRecordsFromJson: () => [],

  parseRoute(pathname) {
    const segs = String(pathname || '').split('/').filter(Boolean);
    if (segs[0] === 'broadcast' && segs[1] === 'watch' && segs[2]) {
      return { kind: 'live', username: segs[2], itemId: segs[2] };
    }
    if (segs[0] === 'app' && segs[1]) {
      return { kind: 'post', username: detectSteamContextName(), itemId: segs[1] };
    }
    if (segs[0] === 'sharedfiles' || segs[0] === 'id' || segs[0] === 'profiles') {
      return { kind: 'post', username: detectSteamContextName(), itemId: segs[1] || '' };
    }
    return { kind: 'feed', username: '', itemId: '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: detectSteamContextName,

  extractDomFallback(card, itemId, username) {
    if (typeof document === 'undefined') return null;
    const scope = card || document;
    const items = [];
    const seen = new Set();

    for (const v of scope.querySelectorAll('video')) {
      const mp4 = v.dataset?.mp4Source || v.querySelector('source[type="video/mp4"]')?.src || v.currentSrc || v.src || '';
      const webm = v.dataset?.webmSource || v.querySelector('source[type="video/webm"]')?.src || '';
      const src = mp4 || webm;
      if (!src || !/^https?:\/\//i.test(src) || /\.m3u8(\?|$)/i.test(src) || seen.has(src)) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `stm_v_${items.length + 1}`, kind: 'video', url: src, thumb: v.poster || '', takenAt: 0 });
    }

    for (const a of scope.querySelectorAll('a.highlight_screenshot_link[href], a[href*="steamusercontent.com"]')) {
      const href = a.href || '';
      if (!/^https?:\/\//i.test(href) || seen.has(href)) continue;
      seen.add(href);
      items.push({ index: items.length, pk: `stm_s_${items.length + 1}`, kind: 'image', url: href, thumb: href, takenAt: 0 });
    }

    for (const img of scope.querySelectorAll('img')) {
      const src = img.currentSrc || img.src || '';
      if (!/^https?:\/\//i.test(src) || seen.has(src) || /\/avatars\//i.test(src)) continue;
      const r = img.getBoundingClientRect();
      if (r.width < 220 || r.height < 140) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `stm_i_${items.length + 1}`, kind: 'image', url: src, thumb: src, takenAt: 0 });
    }

    if (!items.length) return null;
    return {
      id: itemId || String(Date.now()),
      username: username || detectSteamContextName(),
      postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
      takenAt: 0,
      items
    };
  }
};
