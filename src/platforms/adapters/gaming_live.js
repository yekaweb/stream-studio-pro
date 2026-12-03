function firstMatchingText(selectors, fallback) {
  if (typeof document === 'undefined') return fallback;
  for (const sel of selectors) {
    const txt = (document.querySelector(sel)?.textContent || '').trim();
    if (txt && txt.length <= 80) return txt;
  }
  return fallback;
}

function collectHttpMp4DomFallback(id, itemId, username) {
  if (typeof document === 'undefined') return null;
  const items = [];
  const seen = new Set();

  for (const v of document.querySelectorAll('video')) {
    const src = v.currentSrc || v.src || v.querySelector('source[type="video/mp4"]')?.src || v.querySelector('source')?.src || '';
    if (!src || !/^https?:\/\//i.test(src) || /\.m3u8(\?|$)/i.test(src) || seen.has(src)) continue;
    seen.add(src);
    items.push({ index: items.length, pk: `${id}_v_${items.length + 1}`, kind: 'video', url: src, thumb: v.poster || '', takenAt: 0 });
  }

  if (!items.length) return null;
  return {
    id: itemId || String(Date.now()),
    username: username || `${id}_channel`,
    postType: 'video',
    takenAt: 0,
    items
  };
}

function pickBestRumbleMp4(mp4Map) {
  if (!mp4Map || typeof mp4Map !== 'object') return '';
  const ranked = Object.entries(mp4Map)
    .map(([res, entry]) => ({
      quality: parseInt(String(res).replace(/[^\d]/g, ''), 10) || 0,
      url: typeof entry?.url === 'string' ? entry.url : (typeof entry === 'string' ? entry : '')
    }))
    .filter((x) => /^https?:\/\//i.test(x.url) && !/\.m3u8(\?|$)/i.test(x.url))
    .sort((a, b) => b.quality - a.quality);
  return ranked[0]?.url || '';
}

export function extractRumbleRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 14 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractRumbleRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  const mp4Map = obj.ua?.mp4 || obj.mp4;
  if (obj.ua && typeof obj.ua === 'object') seen.add(obj.ua);
  const directUrl = pickBestRumbleMp4(mp4Map);
  const vid = String(obj.vid || obj.id || obj.v || '').trim();
  if (directUrl && !obj.live) {
    const channel = String(obj.author?.name || obj.channel?.name || 'rumble_channel').trim();
    out.push({
      id: vid || `rmb_${out.length + 1}`,
      username: channel,
      postType: 'video',
      takenAt: Number(obj.pubDate || 0) || 0,
      items: [{
        index: 0,
        pk: vid || `rmb_v_${out.length + 1}`,
        kind: 'video',
        url: directUrl,
        thumb: typeof obj.i === 'string' ? obj.i : '',
        takenAt: Number(obj.pubDate || 0) || 0
      }]
    });
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractRumbleRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

export function extractTrovoRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 14 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractTrovoRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  const clip = obj.clipInfo || obj.vodInfo;
  if (clip && typeof clip === 'object' && !seen.has(clip)) {
    seen.add(clip);
    const playUrl = [clip.playUrl, clip.videoUrl, clip.url].find((u) => typeof u === 'string' && /^https?:\/\//i.test(u) && !/\.m3u8(\?|$)/i.test(u));
    const clipId = String(clip.clipID || clip.vid || clip.id || '').trim();
    if (playUrl && clipId) {
      out.push({
        id: clipId,
        username: String(clip.makerName || clip.streamerName || 'trovo_channel').trim(),
        postType: 'video',
        takenAt: Number(clip.createTime || 0) || 0,
        items: [{
          index: 0,
          pk: clipId,
          kind: 'video',
          url: playUrl,
          thumb: typeof clip.coverUrl === 'string' ? clip.coverUrl : '',
          takenAt: Number(clip.createTime || 0) || 0
        }]
      });
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractTrovoRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

export const trovoAdapter = {
  id: 'trovo',
  code: 'TRV',
  name: 'Trovo',
  folderName: 'Trovo',
  hosts: ['trovo.live'],
  apiPatterns: ['api-web.trovo.live', 'gql.trovo.live'],
  keywords: ['liveInfo', 'programInfo', 'clipInfo', 'vodInfo'],
  cardSelector: '',
  extractRecordsFromJson: extractTrovoRecordsFromJson,

  parseRoute(pathname) {
    const segs = String(pathname || '').split('/').filter(Boolean);
    if (segs.length === 0 || ['browse', 'categories', 'following', 'subscriptions', 'search', 'clip'].includes(segs[0].toLowerCase()) && !segs[1]) {
      return { kind: 'feed', username: '', itemId: '' };
    }
    if (segs[0].toLowerCase() === 'clip' && segs[1]) {
      return { kind: 'post', username: 'trovo', itemId: segs[1] };
    }
    if (segs[0].toLowerCase() === 's' && segs[1]) {
      return { kind: 'live', username: segs[1], itemId: segs[2] || '' };
    }
    return { kind: 'live', username: segs[0], itemId: '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: () => firstMatchingText(['.streamer-name', '.nick-name', '[class*="streamer"] h1', 'h1'], 'trovo_channel'),
  extractDomFallback: (card, itemId, username) => collectHttpMp4DomFallback('trovo', itemId, username)
};

export const bigoAdapter = {
  id: 'bigo',
  code: 'BG',
  name: 'Bigo Live',
  folderName: 'Bigo_Live',
  hosts: ['bigo.tv', 'bigo.live'],
  apiPatterns: ['/OInterface/', 'getLiveInfo', 'room_id'],
  keywords: ['hls_src', 'flv_src', 'room_id', 'nick_name'],
  cardSelector: '',
  extractRecordsFromJson: () => [],

  parseRoute(pathname) {
    let segs = String(pathname || '').split('/').filter(Boolean);
    if (segs[0] && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(segs[0])) {
      segs = segs.slice(1);
    }
    const skip = new Set(['games', 'show', 'explore', 'following', 'discover', 'search', 'recharge']);
    if (segs.length === 0 || skip.has(segs[0].toLowerCase())) {
      return { kind: 'feed', username: '', itemId: '' };
    }
    if (segs[0].toLowerCase() === 'user' && segs[1]) {
      return { kind: 'live', username: segs[1], itemId: segs[2] || segs[1] };
    }
    return { kind: 'live', username: segs[0], itemId: segs[0] };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: () => firstMatchingText(['.anchor-name', '.nick-name', '[class*="nickName"]', 'h1'], 'bigo_channel'),
  extractDomFallback: () => null
};

export const rumbleAdapter = {
  id: 'rumble',
  code: 'RMB',
  name: 'Rumble',
  folderName: 'Rumble',
  hosts: ['rumble.com'],
  apiPatterns: ['/embedJS/', 'rumble.com/hls', 'video_id'],
  keywords: ['"mp4"', 'ua.mp4', 'video_id'],
  cardSelector: '',
  extractRecordsFromJson: extractRumbleRecordsFromJson,

  parseRoute(pathname) {
    const p = String(pathname || '');
    const liveMatch = p.match(/^\/(?:c|user)\/([^/]+)\/live\/?$/i);
    if (liveMatch) {
      return { kind: 'live', username: liveMatch[1], itemId: 'live' };
    }
    const vidMatch = p.match(/^\/(v[A-Za-z0-9]+)(?:-|\.html|$)/);
    if (vidMatch) {
      return { kind: 'post', username: 'rumble', itemId: vidMatch[1] };
    }
    if (/\/live\/?$/i.test(p)) {
      const segs = p.split('/').filter(Boolean);
      return { kind: 'live', username: segs[0] || 'rumble', itemId: 'live' };
    }
    return { kind: 'feed', username: '', itemId: '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: () => firstMatchingText(['.media-heading-name', '.channel-header--title', '[rel="author"]', 'h1'], 'rumble_channel'),
  extractDomFallback(card, itemId, username) {
    const direct = collectHttpMp4DomFallback('rumble', itemId, username);
    if (direct) return direct;
    if (typeof document === 'undefined') return null;

    // Rumble sometimes embeds a direct MP4 URL inside inline embed scripts before player hydration.
    for (const s of document.querySelectorAll('script:not([src])')) {
      const txt = s.textContent || '';
      if (!txt.includes('.mp4')) continue;
      const m = txt.match(/https?:\\?\/\\?\/[^"'\s\\]+\.mp4(?:\?[^"'\s\\]*)?/i);
      if (m) {
        const cleanUrl = m[0].replace(/\\\//g, '/');
        return {
          id: itemId || String(Date.now()),
          username: username || rumbleAdapter.extractUserFromCard(),
          postType: 'video',
          takenAt: 0,
          items: [{ index: 0, pk: itemId || 'rmb_v_1', kind: 'video', url: cleanUrl, thumb: '', takenAt: 0 }]
        };
      }
    }
    return null;
  }
};

export const soopAdapter = {
  id: 'soop',
  code: 'SOOP',
  name: 'SOOP',
  folderName: 'SOOP',
  hosts: ['sooplive.co.kr', 'sooplive.com', 'afreecatv.com'],
  apiPatterns: ['live.sooplive.co.kr', 'api.sooplive.com', 'afreeca', 'getLive'],
  keywords: ['BROAD_NO', 'BNO', 'TITLE_NO'],
  cardSelector: '',
  extractRecordsFromJson: () => [],

  parseRoute(pathname) {
    const segs = String(pathname || '').split('/').filter(Boolean);
    const skip = new Set(['directory', 'browse', 'following', 'ranking', 'search', 'schedule', 'category']);
    if (segs.length === 0 || skip.has(segs[0].toLowerCase())) {
      return { kind: 'feed', username: '', itemId: '' };
    }
    if (segs[0].toLowerCase() === 'player' && segs[1]) {
      return { kind: 'post', username: 'soop_vod', itemId: segs[1] };
    }
    if (segs[0].toLowerCase() === 'station' && segs[1]) {
      return { kind: 'post', username: segs[1], itemId: segs[3] || segs[2] || '' };
    }
    return { kind: 'live', username: segs[0], itemId: segs[1] || '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: () => firstMatchingText(['.bj_name', '.streamer-name', '[class*="StreamerName"]', 'h1'], 'soop_channel'),
  extractDomFallback: (card, itemId, username) => collectHttpMp4DomFallback('soop', itemId, username)
};

export const chzzkAdapter = {
  id: 'chzzk',
  code: 'CHZ',
  name: 'CHZZK',
  folderName: 'CHZZK',
  hosts: ['chzzk.naver.com'],
  apiPatterns: ['api.chzzk.naver.com/service/', 'live-detail', '/videos/'],
  keywords: ['livePlaybackJson', 'videoNo', 'vodStatus'],
  cardSelector: '',
  extractRecordsFromJson: () => [],

  parseRoute(pathname) {
    const segs = String(pathname || '').split('/').filter(Boolean);
    if (segs[0] === 'live' && segs[1]) {
      return { kind: 'live', username: segs[1], itemId: segs[1] };
    }
    if ((segs[0] === 'video' || segs[0] === 'clips') && segs[1]) {
      return { kind: 'post', username: 'chzzk', itemId: segs[1] };
    }
    return { kind: 'feed', username: '', itemId: '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: () => firstMatchingText([
    '[class*="live_information_channel_name"]',
    '[class*="video_card_channel"]',
    '[class*="channel_name"]',
    'h2',
    'h1'
  ], 'chzzk_channel'),
  extractDomFallback: (card, itemId, username) => collectHttpMp4DomFallback('chzzk', itemId, username)
};
