import { createLogger } from '../../shared/logger.js';

const log = createLogger('youtube');
const scannedGlobals = new WeakSet();
const capturedStreamsByItag = new Map();

const ITAG_META = {
  18: { height: 360, fps: 30, ext: 'mp4', isCombined: true, isAudio: false, label: '360p · MP4 (Video+Audio)' },
  22: { height: 720, fps: 30, ext: 'mp4', isCombined: true, isAudio: false, label: '720p · MP4 (Video+Audio)' },
  133: { height: 240, fps: 30, ext: 'mp4', isCombined: false, isAudio: false, label: '240p · MP4 (Video Only)' },
  134: { height: 360, fps: 30, ext: 'mp4', isCombined: false, isAudio: false, label: '360p · MP4 (Video Only)' },
  135: { height: 480, fps: 30, ext: 'mp4', isCombined: false, isAudio: false, label: '480p · MP4 (Video Only)' },
  136: { height: 720, fps: 30, ext: 'mp4', isCombined: false, isAudio: false, label: '720p · MP4 (Video Only)' },
  137: { height: 1080, fps: 30, ext: 'mp4', isCombined: false, isAudio: false, label: '1080p · MP4 (Video Only)' },
  160: { height: 144, fps: 30, ext: 'mp4', isCombined: false, isAudio: false, label: '144p · MP4 (Video Only)' },
  298: { height: 720, fps: 60, ext: 'mp4', isCombined: false, isAudio: false, label: '720p60 · MP4 (Video Only)' },
  299: { height: 1080, fps: 60, ext: 'mp4', isCombined: false, isAudio: false, label: '1080p60 · MP4 (Video Only)' },
  394: { height: 144, fps: 30, ext: 'mp4', isCombined: false, isAudio: false, label: '144p · AV1 MP4 (Video Only)' },
  395: { height: 240, fps: 30, ext: 'mp4', isCombined: false, isAudio: false, label: '240p · AV1 MP4 (Video Only)' },
  396: { height: 360, fps: 30, ext: 'mp4', isCombined: false, isAudio: false, label: '360p · AV1 MP4 (Video Only)' },
  397: { height: 480, fps: 30, ext: 'mp4', isCombined: false, isAudio: false, label: '480p · AV1 MP4 (Video Only)' },
  398: { height: 720, fps: 60, ext: 'mp4', isCombined: false, isAudio: false, label: '720p · AV1 MP4 (Video Only)' },
  399: { height: 1080, fps: 60, ext: 'mp4', isCombined: false, isAudio: false, label: '1080p · AV1 MP4 (Video Only)' },
  400: { height: 1440, fps: 60, ext: 'mp4', isCombined: false, isAudio: false, label: '1440p · AV1 MP4 (Video Only)' },
  401: { height: 2160, fps: 60, ext: 'mp4', isCombined: false, isAudio: false, label: '2160p · AV1 MP4 (Video Only)' },
  242: { height: 240, fps: 30, ext: 'webm', isCombined: false, isAudio: false, label: '240p · WEBM (Video Only)' },
  243: { height: 360, fps: 30, ext: 'webm', isCombined: false, isAudio: false, label: '360p · WEBM (Video Only)' },
  244: { height: 480, fps: 30, ext: 'webm', isCombined: false, isAudio: false, label: '480p · WEBM (Video Only)' },
  247: { height: 720, fps: 30, ext: 'webm', isCombined: false, isAudio: false, label: '720p · WEBM (Video Only)' },
  248: { height: 1080, fps: 30, ext: 'webm', isCombined: false, isAudio: false, label: '1080p · WEBM (Video Only)' },
  271: { height: 1440, fps: 30, ext: 'webm', isCombined: false, isAudio: false, label: '1440p · WEBM (Video Only)' },
  313: { height: 2160, fps: 30, ext: 'webm', isCombined: false, isAudio: false, label: '2160p · WEBM (Video Only)' },
  302: { height: 720, fps: 60, ext: 'webm', isCombined: false, isAudio: false, label: '720p60 · WEBM (Video Only)' },
  303: { height: 1080, fps: 60, ext: 'webm', isCombined: false, isAudio: false, label: '1080p60 · WEBM (Video Only)' },
  308: { height: 1440, fps: 60, ext: 'webm', isCombined: false, isAudio: false, label: '1440p60 · WEBM (Video Only)' },
  315: { height: 2160, fps: 60, ext: 'webm', isCombined: false, isAudio: false, label: '2160p60 · WEBM (Video Only)' },
  139: { height: 0, fps: 0, ext: 'm4a', isCombined: false, isAudio: true, label: 'Audio · M4A (48kbps)' },
  140: { height: 0, fps: 0, ext: 'm4a', isCombined: false, isAudio: true, label: 'Audio · M4A (128kbps)' },
  141: { height: 0, fps: 0, ext: 'm4a', isCombined: false, isAudio: true, label: 'Audio · M4A (256kbps)' },
  249: { height: 0, fps: 0, ext: 'webm', isCombined: false, isAudio: true, label: 'Audio · WEBM (50kbps)' },
  250: { height: 0, fps: 0, ext: 'webm', isCombined: false, isAudio: true, label: 'Audio · WEBM (70kbps)' },
  251: { height: 0, fps: 0, ext: 'webm', isCombined: false, isAudio: true, label: 'Audio · WEBM (160kbps)' }
};

function cleanVideoPlaybackUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!/\.googlevideo\.com$/i.test(u.hostname) || !u.pathname.includes('/videoplayback')) return null;
    const itag = Number(u.searchParams.get('itag') || 0);
    if (!itag) return null;
    const clen = Number(u.searchParams.get('clen') || 0);
    const mime = u.searchParams.get('mime') || '';
    const ei = u.searchParams.get('ei') || '';
    for (const param of ['range', 'rn', 'rbuf', 'ump', 'srfvp', 'rq']) {
      u.searchParams.delete(param);
    }
    return { itag, url: u.toString(), clen, mime, ei, ts: Date.now() };
  } catch {
    return null;
  }
}

function extractJsonObjectAfterMarker(text, marker) {
  const idx = text.indexOf(marker);
  if (idx === -1) return null;
  let i = idx + marker.length;
  while (i < text.length && text[i] !== '{') i++;
  if (i >= text.length) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let j = i; j < text.length; j++) {
    const ch = text[j];
    if (inStr) {
      if (esc) { esc = false; }
      else if (ch === '\\') { esc = true; }
      else if (ch === '"') { inStr = false; }
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(text.slice(i, j + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

function upgradeGoogleImageUrl(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  if (/yt3\.(?:ggpht|googleusercontent)\.com/i.test(s)) {
    return s.replace(/=[sw]\d+(?:-[a-z0-9-]+)*$/i, '=s0');
  }
  return s;
}

function detectYouTubeChannelName() {
  if (typeof document === 'undefined') return 'youtube_channel';
  const selectors = [
    '#owner #channel-name a',
    'ytd-video-owner-renderer #channel-name a',
    'ytd-reel-player-header-renderer #channel-name a',
    'ytd-channel-name a',
    '#author-text span'
  ];
  for (const sel of selectors) {
    const txt = (document.querySelector(sel)?.textContent || '').trim();
    if (txt && txt.length <= 64) return txt;
  }
  return 'youtube_channel';
}

function isLivePlayerActiveDom() {
  if (typeof document === 'undefined') return false;
  if (document.querySelector('.html5-video-player.ytp-live')) return true;
  const badge = document.querySelector('.ytp-live-badge');
  if (badge && !badge.disabled && badge.offsetParent !== null) return true;
  return Boolean(document.querySelector('iframe#chatframe'));
}

export function extractYouTubeRecordsFromJson(obj, out = [], depth = 0, seen = new WeakSet()) {
  if (!obj || typeof obj !== 'object' || depth > 14 || seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) extractYouTubeRecordsFromJson(obj[i], out, depth + 1, seen);
    return out;
  }

  // 1. YouTube Community Posts (single image or multi-image carousel)
  if (obj.backstagePostRenderer && typeof obj.backstagePostRenderer === 'object') {
    const post = obj.backstagePostRenderer;
    const postId = String(post.postId || '').trim();
    const author = String(post.authorText?.runs?.[0]?.text || 'youtube_community').trim();
    const att = post.backstageAttachment || {};
    const items = [];

    const multiImgs = att.postMultiImageRenderer?.images;
    if (Array.isArray(multiImgs) && multiImgs.length > 0) {
      for (const entry of multiImgs) {
        const thumbs = entry?.backstageImageRenderer?.image?.thumbnails;
        const best = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : '';
        const hi = upgradeGoogleImageUrl(best);
        if (hi) {
          items.push({ index: items.length, pk: `${postId}_${items.length + 1}`, kind: 'image', url: hi, thumb: best || hi, takenAt: 0 });
        }
      }
    } else if (att.backstageImageRenderer?.image?.thumbnails) {
      const thumbs = att.backstageImageRenderer.image.thumbnails;
      const best = thumbs[thumbs.length - 1]?.url || '';
      const hi = upgradeGoogleImageUrl(best);
      if (hi) {
        items.push({ index: 0, pk: `${postId}_1`, kind: 'image', url: hi, thumb: best || hi, takenAt: 0 });
      }
    }

    if (postId && items.length > 0) {
      out.push({
        id: postId,
        username: author,
        postType: items.length > 1 ? 'carousel' : 'post',
        takenAt: 0,
        items
      });
    }
  }

  // 2. YouTube Player Response (progressive Video+Audio, adaptive Video/Audio qualities + HD thumbnail)
  if (obj.videoDetails && obj.videoDetails.videoId) {
    const vd = obj.videoDetails;
    const vid = String(vd.videoId).trim();
    const author = String(vd.author || 'youtube_channel').trim();
    const thumbs = Array.isArray(vd.thumbnail?.thumbnails) ? vd.thumbnail.thumbnails : [];
    const bestThumb = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
    const items = [];
    const seenUrls = new Set();

    const formats = Array.isArray(obj.streamingData?.formats) ? obj.streamingData.formats : [];
    const adaptive = Array.isArray(obj.streamingData?.adaptiveFormats) ? obj.streamingData.adaptiveFormats : [];

    const formatShortSize = (bytes) => {
      const n = Number(bytes);
      if (!Number.isFinite(n) || n <= 0) return '';
      if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
      if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
      if (n >= 1024) return `${Math.round(n / 1024)} KB`;
      return `${n} B`;
    };

    const parseFmtMeta = (f, isCombined) => {
      const mime = String(f?.mimeType || '').toLowerCase();
      const isAudio = mime.startsWith('audio/');
      const ext = mime.includes('webm') ? 'webm' : (isAudio ? 'm4a' : 'mp4');
      const height = Number(f.height) || 0;
      const fps = Number(f.fps) || 0;
      const qLabel = f.qualityLabel || (height ? `${height}p${fps >= 50 ? fps : ''}` : '');
      const kbps = f.bitrate ? `${Math.round(Number(f.bitrate) / 1000)}kbps` : '';
      const sizeText = formatShortSize(f.contentLength);
      const label = isAudio
        ? `Audio · ${ext.toUpperCase()}${kbps ? ` (${kbps})` : ''}${sizeText ? ` · ${sizeText}` : ''}`
        : `${qLabel || 'Video'} · ${ext.toUpperCase()}${isCombined ? ' (Video+Audio)' : ' (Video Only)'}${sizeText ? ` · ${sizeText}` : ''}`;
      return { isAudio, ext, label, height, fps, bitrate: Number(f.bitrate) || 0 };
    };

    const directCombined = formats
      .filter((f) => typeof f?.url === 'string' && f.url.startsWith('https://'))
      .sort((a, b) => ((Number(b.height) || 0) - (Number(a.height) || 0)) || ((Number(b.bitrate) || 0) - (Number(a.bitrate) || 0)));

    for (const f of directCombined) {
      if (seenUrls.has(f.url)) continue;
      seenUrls.add(f.url);
      const { ext, label, height, fps, bitrate } = parseFmtMeta(f, true);
      items.push({
        index: items.length,
        pk: `${vid}_f${f.itag || items.length}`,
        kind: 'video',
        ext,
        label,
        itag: f.itag || 0,
        height,
        fps,
        bitrate,
        isCombined: true,
        url: f.url,
        thumb: bestThumb,
        takenAt: 0
      });
    }

    const directAdaptiveVideo = adaptive
      .filter((f) => typeof f?.url === 'string' && f.url.startsWith('https://') && /^video\//i.test(String(f.mimeType || '')))
      .sort((a, b) => ((Number(b.height) || 0) - (Number(a.height) || 0)) || ((Number(b.bitrate) || 0) - (Number(a.bitrate) || 0)));

    for (const f of directAdaptiveVideo) {
      if (seenUrls.has(f.url)) continue;
      seenUrls.add(f.url);
      const { ext, label, height, fps, bitrate } = parseFmtMeta(f, false);
      items.push({
        index: items.length,
        pk: `${vid}_v${f.itag || items.length}`,
        kind: 'video',
        ext,
        label,
        itag: f.itag || 0,
        height,
        fps,
        bitrate,
        isCombined: false,
        url: f.url,
        thumb: bestThumb,
        takenAt: 0
      });
    }

    const directAdaptiveAudio = adaptive
      .filter((f) => typeof f?.url === 'string' && f.url.startsWith('https://') && /^audio\//i.test(String(f.mimeType || '')))
      .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

    for (const f of directAdaptiveAudio.slice(0, 3)) {
      if (seenUrls.has(f.url)) continue;
      seenUrls.add(f.url);
      const { ext, label, bitrate } = parseFmtMeta(f, false);
      items.push({
        index: items.length,
        pk: `${vid}_a${f.itag || items.length}`,
        kind: 'video',
        ext,
        label,
        itag: f.itag || 0,
        height: 0,
        fps: 0,
        bitrate,
        isAudio: true,
        url: f.url,
        thumb: bestThumb,
        takenAt: 0
      });
    }

    if (bestThumb) {
      items.push({
        index: items.length,
        pk: `${vid}_cover`,
        kind: 'image',
        ext: 'jpg',
        label: 'Cover · MaxRes JPG',
        url: `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`,
        thumb: bestThumb,
        takenAt: 0
      });
    }

    if (items.length > 0) {
      out.push({
        id: vid,
        username: author,
        postType: vd.isLiveContent || vd.isLive ? 'live' : 'video',
        takenAt: 0,
        items
      });
    }
  }

  for (const k of Object.keys(obj)) {
    const val = obj[k];
    if (val && typeof val === 'object') extractYouTubeRecordsFromJson(val, out, depth + 1, seen);
  }
  return out;
}

export function mergeYouTubeRecords(records, vid) {
  const valid = (Array.isArray(records) ? records : []).filter((r) => r && Array.isArray(r.items) && r.items.length > 0);
  if (valid.length === 0) return null;

  const base = valid.find((r) => r.id === vid) || valid[0];
  const byKey = new Map();
  let coverItem = null;

  for (const rec of valid) {
    for (const item of rec.items) {
      if (!item?.url) continue;
      if (item.kind === 'image') {
        if (!coverItem) coverItem = { ...item };
        continue;
      }
      const key = item.isAudio
        ? `audio:${item.ext}:${item.itag || item.bitrate || item.url}`
        : `video:${item.height || 0}:${item.fps || 0}:${item.ext}:${item.isCombined ? 'c' : 'a'}`;
      const prev = byKey.get(key);
      if (!prev || (Number(item.bitrate) || 0) > (Number(prev.bitrate) || 0)) {
        byKey.set(key, { ...item });
      }
    }
  }

  const videos = [];
  const audios = [];
  for (const item of byKey.values()) {
    if (item.isAudio || item.ext === 'm4a') audios.push(item);
    else videos.push(item);
  }

  videos.sort((a, b) => {
    const hd = (Number(b.height) || 0) - (Number(a.height) || 0);
    if (hd !== 0) return hd;
    if (Boolean(b.isCombined) !== Boolean(a.isCombined)) return b.isCombined ? 1 : -1;
    if ((b.ext === 'mp4') !== (a.ext === 'mp4')) return b.ext === 'mp4' ? 1 : -1;
    const fd = (Number(b.fps) || 0) - (Number(a.fps) || 0);
    if (fd !== 0) return fd;
    return (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
  });

  audios.sort((a, b) => {
    if ((b.ext === 'm4a') !== (a.ext === 'm4a')) return b.ext === 'm4a' ? 1 : -1;
    return (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
  });

  if (videos.length > 0) {
    const bestVid = videos.find((v) => v.ext === 'mp4') || videos[0];
    bestVid.recommended = true;
  }

  const merged = [...videos, ...audios.slice(0, 3)];
  if (coverItem) merged.push(coverItem);

  const items = merged.map((it, idx) => ({ ...it, index: idx }));
  return {
    id: vid || base.id,
    username: base.username || 'youtube_channel',
    postType: base.postType || 'video',
    takenAt: base.takenAt || 0,
    items
  };
}

export const youtubeAdapter = {
  id: 'youtube',
  code: 'YT',
  name: 'YouTube',
  folderName: 'YouTube',
  alwaysResolveMulti: true,
  preferInPageBlobFetch: true,
  hosts: ['youtube.com', 'youtu.be'],
  apiPatterns: ['/youtubei/v1/player', '/youtubei/v1/browse', '/youtubei/v1/next'],
  keywords: ['streamingData', 'backstagePostRenderer', 'videoDetails', 'postMultiImageRenderer'],
  cardSelector: 'ytd-backstage-post-thread-renderer, ytd-reel-video-renderer, ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, #movie_player',
  extractRecordsFromJson: extractYouTubeRecordsFromJson,

  onNetworkUrl(rawUrl) {
    if (!rawUrl || !rawUrl.includes('googlevideo.com/videoplayback')) return;
    const parsed = cleanVideoPlaybackUrl(rawUrl);
    if (!parsed) return;
    capturedStreamsByItag.set(parsed.itag, parsed);
    if (capturedStreamsByItag.size > 40) {
      const oldest = capturedStreamsByItag.keys().next().value;
      if (oldest !== undefined) capturedStreamsByItag.delete(oldest);
    }
  },

  scanPageGlobals(ingestJson) {
    if (typeof window === 'undefined' || typeof ingestJson !== 'function') return;
    if (window.ytInitialPlayerResponse && typeof window.ytInitialPlayerResponse === 'object' && !scannedGlobals.has(window.ytInitialPlayerResponse)) {
      scannedGlobals.add(window.ytInitialPlayerResponse);
      ingestJson(window.ytInitialPlayerResponse);
    }
    if (window.ytInitialData && typeof window.ytInitialData === 'object' && !scannedGlobals.has(window.ytInitialData)) {
      scannedGlobals.add(window.ytInitialData);
      ingestJson(window.ytInitialData);
    }
  },

  parseRoute(pathname, search = '') {
    const p = String(pathname || '');
    const segs = p.split('/').filter(Boolean);
    const params = new URLSearchParams(String(search || ''));
    const qv = params.get('v') || '';

    if (segs[0] === 'live' && segs[1]) {
      return { kind: 'live', username: detectYouTubeChannelName(), itemId: segs[1] };
    }
    if (segs[0] === 'shorts' && segs[1]) {
      return { kind: 'post', username: detectYouTubeChannelName(), itemId: segs[1] };
    }
    if (segs[0] === 'post' && segs[1]) {
      return { kind: 'post', username: detectYouTubeChannelName(), itemId: segs[1] };
    }
    if (p.startsWith('/watch') && qv) {
      if (isLivePlayerActiveDom()) {
        return { kind: 'live', username: detectYouTubeChannelName(), itemId: qv };
      }
      return { kind: 'post', username: detectYouTubeChannelName(), itemId: qv };
    }
    if (segs[0]?.startsWith('@')) {
      if (segs[1] === 'live') {
        return { kind: 'live', username: segs[0], itemId: qv || segs[0] };
      }
      return { kind: 'feed', username: segs[0], itemId: '' };
    }
    return { kind: 'feed', username: '', itemId: '' };
  },

  extractIdFromCard(card) {
    if (!card) return '';
    const postLink = card.querySelector?.('a[href*="/post/"]');
    if (postLink) {
      const m = (postLink.getAttribute('href') || '').match(/\/post\/([A-Za-z0-9_-]+)/);
      if (m?.[1]) return m[1];
    }
    const shortLink = card.querySelector?.('a[href*="/shorts/"], a[href*="watch?v="]');
    if (shortLink) {
      const href = shortLink.getAttribute('href') || '';
      const sm = href.match(/\/shorts\/([A-Za-z0-9_-]{6,})/) || href.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
      if (sm?.[1]) return sm[1];
    }
    const attrId = card.getAttribute?.('data-video-id') || card.getAttribute?.('video-id') || card.querySelector?.('[data-video-id]')?.getAttribute('data-video-id');
    if (attrId && /^[A-Za-z0-9_-]{11}$/.test(attrId)) return attrId;
    const playerEl = card.id === 'movie_player' ? card : card.querySelector?.('#movie_player');
    if (playerEl && typeof playerEl.getVideoData === 'function') {
      const pid = playerEl.getVideoData()?.video_id;
      if (pid && /^[A-Za-z0-9_-]{11}$/.test(pid)) return pid;
    }
    if (typeof window !== 'undefined' && (card.id === 'movie_player' || card.matches?.('ytd-reel-video-renderer'))) {
      const p = window.location.pathname;
      const sm = p.match(/\/shorts\/([A-Za-z0-9_-]{6,})/) || window.location.search.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
      if (sm?.[1]) return sm[1];
    }
    const thumbImg = card.querySelector?.('img[src*="i.ytimg.com/vi/"]');
    if (thumbImg) {
      const tm = (thumbImg.getAttribute('src') || '').match(/\/vi\/([A-Za-z0-9_-]{11})\//);
      if (tm?.[1]) return tm[1];
    }
    return '';
  },

  extractUserFromCard(card) {
    if (!card) return detectYouTubeChannelName();
    const el = card.querySelector('#author-text span, ytd-channel-name a, #channel-name a');
    return (el?.textContent || '').trim() || detectYouTubeChannelName();
  },

  getButtonHost(card) {
    if (!card) return null;
    return card.querySelector('#content-attachment, #player-container, #body') || card;
  },

  extractDomFallback(card, itemId, username) {
    if (typeof document === 'undefined') return null;
    const scope = card || document;
    const items = [];
    const seen = new Set();

    // Community post images upgraded to full original resolution
    for (const img of scope.querySelectorAll('ytd-backstage-image-renderer img, #content-attachment img')) {
      const raw = img.currentSrc || img.src || '';
      const src = upgradeGoogleImageUrl(raw);
      if (!src || !/^https?:\/\//i.test(src) || seen.has(src)) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `yt_img_${items.length + 1}`, kind: 'image', url: src, thumb: raw, takenAt: 0 });
    }

    // Direct progressive video URLs if non-blob
    for (const v of scope.querySelectorAll('video')) {
      const src = v.currentSrc || v.src || '';
      if (!src || !/^https?:\/\//i.test(src) || seen.has(src)) continue;
      seen.add(src);
      items.push({ index: items.length, pk: itemId || `yt_v_${items.length + 1}`, kind: 'video', url: src, thumb: v.poster || '', takenAt: 0 });
    }

    // Video poster / maxres fallback on watch/shorts page
    if (items.length === 0 && itemId && /^[A-Za-z0-9_-]{11}$/.test(itemId)) {
      items.push({
        index: 0,
        pk: `${itemId}_cover`,
        kind: 'image',
        url: `https://i.ytimg.com/vi/${itemId}/maxresdefault.jpg`,
        thumb: `https://i.ytimg.com/vi/${itemId}/hqdefault.jpg`,
        takenAt: 0
      });
    }

    if (!items.length) return null;
    return {
      id: itemId || String(Date.now()),
      username: username || detectYouTubeChannelName(),
      postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
      takenAt: 0,
      items
    };
  },

  async resolveOnDemand(itemId) {
    const vid = String(itemId || '').trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return null;

    const collected = [];
    const formatMetaByItag = new Map();
    const recordFormatMeta = (resp) => {
      const allFmts = [
        ...(Array.isArray(resp?.streamingData?.formats) ? resp.streamingData.formats : []),
        ...(Array.isArray(resp?.streamingData?.adaptiveFormats) ? resp.streamingData.adaptiveFormats : [])
      ];
      for (const f of allFmts) {
        if (f?.itag) formatMetaByItag.set(Number(f.itag), f);
      }
    };

    const apiKey = (typeof window !== 'undefined' && window.ytcfg?.get?.('INNERTUBE_API_KEY')) || '';
    const endpointWithKey = apiKey
      ? `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false`
      : 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
    const endpointPlain = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';

    if (typeof document !== 'undefined') {
      const player = document.getElementById('movie_player');
      const liveResp = typeof player?.getPlayerResponse === 'function' ? player.getPlayerResponse() : null;
      if (liveResp?.videoDetails?.videoId === vid) {
        recordFormatMeta(liveResp);
        collected.push(...extractYouTubeRecordsFromJson(liveResp));
      }
      if (typeof window !== 'undefined' && window.ytInitialPlayerResponse?.videoDetails?.videoId === vid) {
        recordFormatMeta(window.ytInitialPlayerResponse);
        collected.push(...extractYouTubeRecordsFromJson(window.ytInitialPlayerResponse));
      }
    }

    const fetchInnerTubeClient = async (clientContext, { useKey = false, credentials = 'omit' } = {}) => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
      try {
        const res = await fetch(useKey ? endpointWithKey : endpointPlain, {
          method: 'POST',
          credentials,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId: vid,
            contentCheckOk: true,
            racyCheckOk: true,
            context: { client: clientContext }
          }),
          ...(ctrl ? { signal: ctrl.signal } : {})
        });
        if (!res.ok) return [];
        const json = await res.json();
        recordFormatMeta(json);
        return extractYouTubeRecordsFromJson(json);
      } catch (err) {
        log.debug(`YouTube InnerTube ${clientContext.clientName} skipped`, err);
        return [];
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const fetchWatchHtml = async () => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
      try {
        const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(vid)}`, {
          credentials: 'include',
          ...(ctrl ? { signal: ctrl.signal } : {})
        });
        if (!res.ok) return [];
        const html = await res.text();
        const parsed = extractJsonObjectAfterMarker(html, 'ytInitialPlayerResponse = ');
        if (parsed) {
          recordFormatMeta(parsed);
          return extractYouTubeRecordsFromJson(parsed);
        }
      } catch (err) {
        log.debug('YouTube watch HTML resolve skipped', err);
      } finally {
        if (timer) clearTimeout(timer);
      }
      return [];
    };

    const vrClient = {
      clientName: 'ANDROID_VR',
      clientVersion: '1.60.19',
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      androidSdkVersion: 32,
      osName: 'Android',
      osVersion: '12L',
      hl: 'en',
      gl: 'US'
    };
    const mwebClient = {
      clientName: 'MWEB',
      clientVersion: '2.20250101.00.00',
      hl: 'en',
      gl: 'US'
    };

    const settled = await Promise.allSettled([
      fetchInnerTubeClient(vrClient, { useKey: false, credentials: 'omit' }),
      fetchInnerTubeClient(vrClient, { useKey: false, credentials: 'include' }),
      fetchInnerTubeClient(mwebClient, { useKey: true, credentials: 'omit' }),
      fetchWatchHtml()
    ]);

    for (const s of settled) {
      if (s.status === 'fulfilled' && Array.isArray(s.value)) {
        collected.push(...s.value);
      }
    }

    // Merge live-captured googlevideo.com/videoplayback streams for this session
    if (capturedStreamsByItag.size > 0) {
      const liveItems = [];
      const bestThumb = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      for (const [itag, cap] of capturedStreamsByItag.entries()) {
        if (Date.now() - cap.ts > 600000) continue;
        const fmt = formatMetaByItag.get(itag);
        const meta = ITAG_META[itag];
        // Only attach if itag is known in formatMetaByItag (meaning this video has that itag) or captured recently (< 90s)
        if (!fmt && Date.now() - cap.ts > 90000) continue;
        const mime = String(fmt?.mimeType || cap.mime || '').toLowerCase();
        const isAudio = meta?.isAudio ?? mime.startsWith('audio/');
        const ext = meta?.ext || (mime.includes('webm') ? 'webm' : (isAudio ? 'm4a' : 'mp4'));
        const height = Number(fmt?.height || meta?.height || 0);
        const fps = Number(fmt?.fps || meta?.fps || 0);
        const bitrate = Number(fmt?.bitrate || 0);
        const isCombined = Boolean(meta?.isCombined);
        const qLabel = fmt?.qualityLabel || (height ? `${height}p${fps >= 50 ? fps : ''}` : '');
        const clen = Number(fmt?.contentLength || cap.clen || 0);
        const sizeStr = clen >= 1048576 ? ` · ${(clen / 1048576).toFixed(1)} MB` : '';
        const label = meta?.label
          ? `${meta.label}${sizeStr}`
          : (isAudio ? `Audio · ${ext.toUpperCase()}${sizeStr}` : `${qLabel || 'Video'} · ${ext.toUpperCase()}${isCombined ? ' (Video+Audio)' : ' (Video Only)'}${sizeStr}`);

        liveItems.push({
          index: liveItems.length,
          pk: `${vid}_live_${itag}`,
          kind: 'video',
          ext,
          label,
          itag,
          height,
          fps,
          bitrate,
          isCombined,
          isAudio,
          url: cap.url,
          thumb: bestThumb,
          takenAt: 0
        });
      }
      if (liveItems.length > 0) {
        collected.push({
          id: vid,
          username: detectYouTubeChannelName(),
          postType: 'video',
          takenAt: 0,
          items: liveItems
        });
      }
    }

    return mergeYouTubeRecords(collected, vid);
  }
};
