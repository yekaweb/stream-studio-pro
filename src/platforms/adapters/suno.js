const SUNO_UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function inferSunoAudioExt(url) {
  const m = String(url || '').match(/\.(mp3|wav|m4a|ogg|aac|flac|opus)(?:[?#]|$)/i);
  return m ? m[1].toLowerCase() : 'mp3';
}

export function extractSunoUuid(input) {
  const m = String(input || '').match(SUNO_UUID_RE);
  return m ? m[0].toLowerCase() : '';
}

function parseIsoSeconds(val) {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val > 1e12 ? Math.floor(val / 1000) : Math.floor(val);
  }
  const ms = Date.parse(String(val));
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
}

function pickAudioUrlFromClip(obj) {
  if (!obj || typeof obj !== 'object') return '';
  if (typeof obj.audio_url === 'string' && obj.audio_url.startsWith('http')) return obj.audio_url;
  if (typeof obj.mp3_url === 'string' && obj.mp3_url.startsWith('http')) return obj.mp3_url;
  if (typeof obj.stream_url === 'string' && obj.stream_url.startsWith('http')) return obj.stream_url;
  if (obj.media_urls && typeof obj.media_urls === 'object') {
    for (const k of ['mp3', 'm4a', 'wav', 'opus', 'aac', 'audio']) {
      const candidate = obj.media_urls[k];
      if (typeof candidate === 'string' && candidate.startsWith('http')) return candidate;
      if (candidate?.url && typeof candidate.url === 'string') return candidate.url;
    }
  }
  return '';
}

export function extractSunoRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet(), seenIds = new Set()) {
  if (!obj || typeof obj !== 'object' || depth > 14 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      extractSunoRecordsFromJson(obj[i], out, depth + 1, seen, seenIds);
    }
    return out;
  }

  const clipObj = obj.clip && typeof obj.clip === 'object' ? obj.clip : obj;
  const rawId = clipObj.id || clipObj.clip_id || obj.clip_id || '';
  const uuid = extractSunoUuid(rawId);
  const audioUrl = pickAudioUrlFromClip(clipObj) || (uuid ? `https://audiopipe.suno.ai/?item_id=${uuid}` : '');
  const videoUrl = typeof clipObj.video_url === 'string' && clipObj.video_url.startsWith('http') ? clipObj.video_url : '';
  const thumbUrl = clipObj.image_large_url || clipObj.image_url || clipObj.avatar_image_url || '';

  if (uuid && (audioUrl || videoUrl) && !seenIds.has(uuid)) {
    seenIds.add(uuid);
    const title = String(clipObj.title || clipObj.metadata?.title || '').trim();
    const username = String(clipObj.handle || clipObj.display_name || clipObj.user?.handle || 'suno_creator').trim();
    const takenAt = parseIsoSeconds(clipObj.created_at);
    const items = [];

    if (audioUrl) {
      const ext = inferSunoAudioExt(audioUrl);
      items.push({
        index: 0,
        pk: uuid,
        kind: 'audio',
        ext,
        url: audioUrl,
        thumb: thumbUrl,
        label: title ? `${title} (${ext.toUpperCase()})` : `Audio (${ext.toUpperCase()})`,
        recommended: true,
        takenAt
      });
    }

    if (videoUrl) {
      items.push({
        index: items.length,
        pk: `${uuid}_vid`,
        kind: 'video',
        ext: 'mp4',
        url: videoUrl,
        thumb: thumbUrl,
        label: title ? `${title} (Video MP4)` : 'Video + Cover (MP4)',
        takenAt
      });
    }

    if (thumbUrl && typeof thumbUrl === 'string' && thumbUrl.startsWith('http')) {
      items.push({
        index: items.length,
        pk: `${uuid}_art`,
        kind: 'image',
        ext: 'jpg',
        url: thumbUrl,
        thumb: thumbUrl,
        label: title ? `${title} (Cover Art)` : 'Cover Art',
        takenAt
      });
    }

    if (items.length > 0) {
      out.push({
        id: uuid,
        username,
        title,
        postType: 'audio',
        takenAt,
        items
      });
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') {
      extractSunoRecordsFromJson(val, out, depth + 1, seen, seenIds);
    }
  }
  return out;
}

export function extractSunoRecordFromAudioUrl(url) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl || !cleanUrl.startsWith('http')) return null;
  if (!/(\.(mp3|wav|m4a|ogg|aac|flac|opus)(?:[?#]|$)|audiopipe\.suno\.ai|cdn\d*\.suno\.ai)/i.test(cleanUrl)) {
    return null;
  }
  const uuid = extractSunoUuid(cleanUrl) || `suno_${Date.now()}`;
  const ext = inferSunoAudioExt(cleanUrl);
  return {
    id: uuid,
    username: 'suno_creator',
    postType: 'audio',
    takenAt: Math.floor(Date.now() / 1000),
    items: [{
      index: 0,
      pk: uuid,
      kind: 'audio',
      ext,
      url: cleanUrl,
      thumb: `https://cdn1.suno.ai/image_${uuid}.jpeg`,
      label: `Audio (${ext.toUpperCase()})`,
      recommended: true,
      takenAt: Math.floor(Date.now() / 1000)
    }]
  };
}

export function buildSunoAudioCandidates(item, fallbackId = '') {
  const urls = [];
  const add = (u) => {
    const clean = String(u || '').trim();
    if (clean.startsWith('http') && !urls.includes(clean)) urls.push(clean);
  };
  add(item?.url);
  const uuid = extractSunoUuid(item?.pk) || extractSunoUuid(item?.url) || extractSunoUuid(fallbackId);
  if (uuid) {
    add(`https://audiopipe.suno.ai/?item_id=${uuid}`);
    add(`https://cdn1.suno.ai/${uuid}.mp3`);
    add(`https://cdn2.suno.ai/${uuid}.mp3`);
  }
  return urls;
}

export const sunoAdapter = {
  id: 'suno',
  code: 'SN',
  name: 'Suno',
  folderName: 'Suno',
  hosts: ['suno.com', 'suno.ai', 'app.suno.ai'],
  apiPatterns: [
    '/api/feed',
    '/api/clip',
    '/api/playlist',
    '/api/gen',
    '/api/project',
    '/api/search',
    '/api/discover',
    'studio-api',
    'cdn1.suno.ai',
    'cdn2.suno.ai',
    'audiopipe.suno.ai'
  ],
  keywords: ['audio_url', 'suno.ai', 'suno.com', 'clip_id', 'major_model_version', 'display_name'],
  cardSelector: '[data-clip-id], [data-testid*="clip" i], [data-testid*="song" i], div[role="row"]',
  preferInPageBlobFetch: true,
  extractRecordsFromJson: extractSunoRecordsFromJson,

  parseRoute(pathname) {
    const song = String(pathname || '').match(/^\/song\/([0-9a-f-]{36})/i);
    if (song) return { kind: 'post', username: 'suno', itemId: song[1].toLowerCase() };
    const profile = String(pathname || '').match(/^\/@([A-Za-z0-9._-]+)/);
    if (profile) return { kind: 'profile', username: profile[1], itemId: '' };
    const playlist = String(pathname || '').match(/^\/playlist\/([0-9a-f-]{36})/i);
    if (playlist) return { kind: 'feed', username: 'playlist', itemId: '' };
    return { kind: 'feed', username: 'suno', itemId: '' };
  },

  async resolveOnDemand(itemId) {
    const uuid = extractSunoUuid(itemId);
    if (!uuid) return null;
    const endpoints = [
      `https://studio-api.prod.suno.com/api/clip/${uuid}`,
      `https://studio-api.suno.ai/api/clip/${uuid}`
    ];
    for (const ep of endpoints) {
      try {
        const resp = await fetch(ep, { credentials: 'include' });
        if (resp.ok) {
          const json = await resp.json();
          const recs = extractSunoRecordsFromJson(json);
          if (recs[0]) return recs[0];
        }
      } catch (_) {
        // Fall through to next endpoint or CDN fallback
      }
    }
    return {
      id: uuid,
      username: 'suno_creator',
      postType: 'audio',
      takenAt: 0,
      items: [{
        index: 0,
        pk: uuid,
        kind: 'audio',
        ext: 'mp3',
        url: `https://audiopipe.suno.ai/?item_id=${uuid}`,
        thumb: `https://cdn1.suno.ai/image_${uuid}.jpeg`,
        label: 'Audio (MP3)',
        recommended: true,
        takenAt: 0
      }]
    };
  },

  extractIdFromCard(card) {
    if (!card) return '';
    const direct = card.getAttribute?.('data-clip-id');
    if (direct) return extractSunoUuid(direct);
    const link = card.querySelector?.('a[href*="/song/"]');
    if (link) return extractSunoUuid(link.getAttribute('href') || link.href);
    const audio = card.querySelector?.('audio[src]');
    if (audio) return extractSunoUuid(audio.currentSrc || audio.src);
    return '';
  },

  extractUserFromCard(card) {
    const el = card?.querySelector?.('a[href^="/@"]');
    return (el?.textContent || '').trim().replace(/^@+/, '') || 'suno_creator';
  },

  extractDomFallback(scope, itemId = '', fallbackUser = 'suno_creator') {
    const audios = Array.from((scope && scope !== document ? scope : document).querySelectorAll('audio'));
    const allAudios = audios.length ? audios : Array.from(document.querySelectorAll('audio'));
    allAudios.sort((a, b) => (a.paused ? 1 : 0) - (b.paused ? 1 : 0));
    for (const audio of allAudios) {
      const src = audio.currentSrc || audio.src || audio.querySelector('source')?.src || '';
      if (src && src.startsWith('http')) {
        const uuid = extractSunoUuid(src) || extractSunoUuid(itemId) || `suno_${Date.now()}`;
        const ext = inferSunoAudioExt(src);
        return {
          id: uuid,
          username: fallbackUser || 'suno_creator',
          postType: 'audio',
          takenAt: Math.floor(Date.now() / 1000),
          items: [{
            index: 0,
            pk: uuid,
            kind: 'audio',
            ext,
            url: src,
            thumb: extractSunoUuid(src) ? `https://cdn1.suno.ai/image_${extractSunoUuid(src)}.jpeg` : '',
            label: `Audio (${ext.toUpperCase()})`,
            recommended: true,
            takenAt: Math.floor(Date.now() / 1000)
          }]
        };
      }
    }
    const uuid = extractSunoUuid(itemId);
    if (uuid) {
      return {
        id: uuid,
        username: fallbackUser || 'suno_creator',
        postType: 'audio',
        takenAt: 0,
        items: [{
          index: 0,
          pk: uuid,
          kind: 'audio',
          ext: 'mp3',
          url: `https://cdn1.suno.ai/${uuid}.mp3`,
          thumb: `https://cdn1.suno.ai/image_${uuid}.jpeg`,
          label: 'Audio (MP3)',
          recommended: true,
          takenAt: 0
        }]
      };
    }
    return null;
  }
};
