import { createLogger } from '../../shared/logger.js';

const log = createLogger('youtube');
const scannedGlobals = new WeakSet();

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

    const parseFmtMeta = (f, isCombined) => {
      const mime = String(f?.mimeType || '').toLowerCase();
      const isAudio = mime.startsWith('audio/');
      const ext = mime.includes('webm') ? 'webm' : (isAudio ? 'm4a' : 'mp4');
      const qLabel = f.qualityLabel || (f.height ? `${f.height}p` : '');
      const kbps = f.bitrate ? `${Math.round(Number(f.bitrate) / 1000)}kbps` : '';
      const label = isAudio
        ? `Audio · ${ext.toUpperCase()}${kbps ? ` (${kbps})` : ''}`
        : `${qLabel || 'Video'} · ${ext.toUpperCase()}${isCombined ? ' (Video+Audio)' : ' (Video Only)'}`;
      return { isAudio, ext, label };
    };

    const directCombined = formats
      .filter((f) => typeof f?.url === 'string' && f.url.startsWith('https://'))
      .sort((a, b) => ((Number(b.height) || 0) - (Number(a.height) || 0)) || ((Number(b.bitrate) || 0) - (Number(a.bitrate) || 0)));

    for (const f of directCombined) {
      if (seenUrls.has(f.url)) continue;
      seenUrls.add(f.url);
      const { ext, label } = parseFmtMeta(f, true);
      items.push({
        index: items.length,
        pk: `${vid}_f${f.itag || items.length}`,
        kind: 'video',
        ext,
        label,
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
      const { ext, label } = parseFmtMeta(f, false);
      items.push({
        index: items.length,
        pk: `${vid}_v${f.itag || items.length}`,
        kind: 'video',
        ext,
        label,
        url: f.url,
        thumb: bestThumb,
        takenAt: 0
      });
    }

    const directAdaptiveAudio = adaptive
      .filter((f) => typeof f?.url === 'string' && f.url.startsWith('https://') && /^audio\//i.test(String(f.mimeType || '')))
      .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

    for (const f of directAdaptiveAudio.slice(0, 2)) {
      if (seenUrls.has(f.url)) continue;
      seenUrls.add(f.url);
      const { ext, label } = parseFmtMeta(f, false);
      items.push({
        index: items.length,
        pk: `${vid}_a${f.itag || items.length}`,
        kind: 'video',
        ext,
        label,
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

export const youtubeAdapter = {
  id: 'youtube',
  code: 'YT',
  name: 'YouTube',
  folderName: 'YouTube',
  hosts: ['youtube.com', 'youtu.be'],
  apiPatterns: ['/youtubei/v1/player', '/youtubei/v1/browse', '/youtubei/v1/next'],
  keywords: ['streamingData', 'backstagePostRenderer', 'videoDetails', 'postMultiImageRenderer'],
  cardSelector: 'ytd-backstage-post-thread-renderer, ytd-reel-video-renderer, ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, #movie_player',
  extractRecordsFromJson: extractYouTubeRecordsFromJson,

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
    const postLink = card.querySelector('a[href*="/post/"]');
    if (postLink) {
      const m = (postLink.getAttribute('href') || '').match(/\/post\/([A-Za-z0-9_-]+)/);
      if (m?.[1]) return m[1];
    }
    const shortLink = card.querySelector('a[href*="/shorts/"], a[href*="watch?v="]');
    if (shortLink) {
      const href = shortLink.getAttribute('href') || '';
      const sm = href.match(/\/shorts\/([A-Za-z0-9_-]{6,})/) || href.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
      if (sm?.[1]) return sm[1];
    }
    if (typeof window !== 'undefined' && card.id === 'movie_player') {
      const p = window.location.pathname;
      const sm = p.match(/\/shorts\/([A-Za-z0-9_-]{6,})/) || window.location.search.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
      if (sm?.[1]) return sm[1];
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
    try {
      const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(vid)}`, { credentials: 'include' });
      if (!res.ok) return null;
      const html = await res.text();
      const marker = 'ytInitialPlayerResponse = ';
      const idx = html.indexOf(marker);
      if (idx !== -1) {
        const start = idx + marker.length;
        const end = html.indexOf(';</script>', start);
        if (end > start) {
          const parsed = JSON.parse(html.slice(start, end));
          const recs = extractYouTubeRecordsFromJson(parsed);
          const match = recs.find((r) => r.id === vid) || recs[0];
          if (match?.items?.length) return match;
        }
      }
    } catch (err) {
      log.debug('YouTube on-demand resolve skipped', err);
      return null;
    }
    return null;
  }
};
