import { sanitizeFilename, sanitizeFolderPath } from './sanitize.js';

/**
 * Formats a Unix timestamp (seconds or milliseconds) into a readable local-free UTC-safe
 * or local YYYY-MM-DD_HHmm stamp suitable for sorting filenames.
 */
export function formatTimestampForFilename(ts) {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return '';
  const ms = num < 1e12 ? num * 1000 : num;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime()) || d.getFullYear() < 2010 || d.getFullYear() > 2100) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}_${hh}${mi}`;
}

const CONTENT_TYPE_LABELS = {
  post: 'Post',
  photo: 'Post',
  video: 'Video',
  reel: 'Reel',
  carousel: 'Carousel',
  slideshow: 'Slideshow',
  story: 'Story',
  highlight: 'Highlight',
  live: 'Live',
  clip: 'Clip'
};

/**
 * Builds a clear, human-readable, sortable filename containing:
 *   <Platform>_<Username>_<ContentType>_<SlideInfo>_<MediaKind>_<PostDate>_<ShortId>.<ext>
 *
 * Examples:
 *   IG_nasa_Carousel_Slide03of08_Photo_2026-11-28_1430_Cx9Ab12.jpg
 *   IG_nasa_Reel_Single_Video_2026-11-28_1430_Cx9Ab12.mp4
 *   TT_mrbeast_Slideshow_Slide02of06_Photo_2026-11-25_1820_74129834.jpg
 *   TT_creator_Live_Video_2026-12-02_1650.mp4
 */
export function applyFilenameTemplate(template, tokens = {}) {
  const raw = String(template || '').trim();
  if (!raw) return '';
  let rendered = raw
    .replace(/\{platform\}/gi, tokens.platform || 'MEDIA')
    .replace(/\{username\}/gi, tokens.username || 'creator')
    .replace(/\{type\}/gi, tokens.type || 'Post')
    .replace(/\{slide\}/gi, tokens.slide || 'Single')
    .replace(/\{kind\}/gi, tokens.kind || 'Video')
    .replace(/\{date\}/gi, tokens.date || '')
    .replace(/\{id\}/gi, tokens.id || '');
  rendered = rendered.replace(/__+/g, '_').replace(/^_+|_+$/g, '').replace(/\.\{ext\}/gi, '');
  const cleanBase = sanitizeFilename(rendered, 'media_file', 160);
  const ext = sanitizeFilename(tokens.ext || 'mp4', 'mp4', 8).toLowerCase();
  return cleanBase.endsWith(`.${ext}`) ? cleanBase : `${cleanBase}.${ext}`;
}

export function buildDescriptiveFilename({
  platform = 'IG',
  username = 'creator',
  contentType = 'post',
  slideIndex = 0,
  totalSlides = 1,
  mediaKind = 'video',
  postedAt = 0,
  code = '',
  ext = '',
  template = ''
} = {}) {
  const platTag = sanitizeFilename(platform, 'MEDIA', 10).toUpperCase();
  const userPart = sanitizeFilename(String(username || 'creator').replace(/^@+/, ''), 'creator', 28);

  const rawType = String(contentType || 'post').toLowerCase();
  const typeLabel = CONTENT_TYPE_LABELS[rawType] || sanitizeFilename(rawType, 'Post', 16);

  const total = Math.max(1, Number(totalSlides) || 1);
  const idx = Math.max(0, Number(slideIndex) || 0);
  const padWidth = total >= 100 ? 3 : 2;

  let slideLabel = '';
  if (rawType !== 'live') {
    if (total > 1) {
      const curStr = String(idx + 1).padStart(padWidth, '0');
      const totStr = String(total).padStart(padWidth, '0');
      slideLabel = `Slide${curStr}of${totStr}`;
    } else {
      slideLabel = 'Single';
    }
  }

  const kindNorm = String(mediaKind || 'video').toLowerCase();
  const kindLabel = kindNorm === 'image' || kindNorm === 'photo' ? 'Photo' : (kindNorm === 'audio' ? 'Audio' : 'Video');

  const datePart = formatTimestampForFilename(postedAt) || `Saved_${formatTimestampForFilename(Date.now())}`;

  const rawCode = String(code || '').trim();
  const shortCode = rawCode.length > 14 ? rawCode.slice(-12) : rawCode;
  const codePart = shortCode ? sanitizeFilename(shortCode, '', 16) : '';

  const resolvedExt = sanitizeFilename(
    ext || (kindLabel === 'Photo' ? 'jpg' : (kindLabel === 'Audio' ? 'mp3' : 'mp4')),
    'mp4',
    8
  ).toLowerCase();

  if (template && String(template).trim()) {
    const templated = applyFilenameTemplate(template, {
      platform: platTag,
      username: userPart,
      type: typeLabel,
      slide: slideLabel || 'Live',
      kind: kindLabel,
      date: datePart,
      id: codePart || '0',
      ext: resolvedExt
    });
    if (templated) return templated;
  }

  const parts = [platTag, userPart, typeLabel, slideLabel, kindLabel, datePart, codePart].filter(Boolean);
  return `${parts.join('_')}.${resolvedExt}`;
}

export function buildMediaTargetFolder({ baseFolder = 'StreamStudio_Media', platformFolder = '', username = '', subfolderByUser = true } = {}) {
  const segments = [sanitizeFolderPath(baseFolder, 'StreamStudio_Media')];
  if (platformFolder) {
    const p = sanitizeFilename(platformFolder, '', 24);
    if (p) segments.push(p);
  }
  if (subfolderByUser && username) {
    const u = sanitizeFilename(String(username).replace(/^@+/, ''), '', 32);
    if (u) segments.push(u);
  }
  return sanitizeFolderPath(segments.join('/'), 'StreamStudio_Media');
}
