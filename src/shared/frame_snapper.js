import { sanitizeFilename } from './sanitize.js';

const TRACKING_KEYS = new Set([
  's', 't', 'si', 'pp', 'ref', 'ref_src', 'ref_url', 'feature', 'mibextid',
  'rdt', 'share_id', 'source', 'igsh', 'igshid', 'fbclid', 'gclid',
  'mc_cid', 'mc_eid', '_r', '_t', 'sender_device', 'sender_web_id'
]);

/**
 * Removes social tracking parameters from a URL while preserving functional media IDs (and YouTube ?v= / &t=).
 */
export function stripTrackingParams(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (!/^https?:$/i.test(u.protocol)) return String(rawUrl || '');
    const isYouTube = /(?:^|\.)(?:youtube\.com|youtu\.be)$/i.test(u.hostname);
    const toDelete = [];
    u.searchParams.forEach((_, key) => {
      const low = key.toLowerCase();
      if (isYouTube && low === 't') return;
      if (low.startsWith('utm_') || TRACKING_KEYS.has(low)) {
        toDelete.push(key);
      }
    });
    for (const key of toDelete) u.searchParams.delete(key);
    return u.toString();
  } catch (err) {
    return String(rawUrl || '');
  }
}

/**
 * Captures the raw video frame at true videoWidth x videoHeight resolution as PNG.
 */
export async function snapVideoFrame({ videoEl, platform = 'MEDIA', username = 'creator', folder = 'StreamStudio_Media', sendBg = null }) {
  if (!videoEl || !(videoEl.videoWidth > 0 && videoEl.videoHeight > 0)) {
    return { ok: false, error: 'No decoded video frame available yet.' };
  }

  const canvas = document.createElement('canvas');
  canvas.width = videoEl.videoWidth;
  canvas.height = videoEl.videoHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ok: false, error: 'Canvas 2D unavailable.' };

  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

  let blob = null;
  try {
    blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  } catch (err) {
    return { ok: false, error: 'Cross-origin video protected frame pixels; try Tab Capture.' };
  }
  if (!blob) return { ok: false, error: 'Frame capture failed (protected CORS video).' };

  const cleanUser = sanitizeFilename(username || 'frame', 'frame', 24);
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const filename = `${sanitizeFilename(platform, 'SNAP', 8).toUpperCase()}_${cleanUser}_Snap_${canvas.width}x${canvas.height}_${stamp}.png`;

  if (typeof sendBg === 'function') {
    await sendBg({ type: 'REGISTER_PENDING_DOWNLOAD_FOLDER', fileName: filename, folder });
  }

  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);

  if (typeof sendBg === 'function') {
    sendBg({
      type: 'RECORD_MEDIA_HISTORY',
      entry: {
        filename,
        folder,
        platform,
        username: cleanUser,
        kind: 'photo',
        bytes: blob.size,
        sourceUrl: window.location.href
      }
    });
  }

  return { ok: true, filename, folder, width: canvas.width, height: canvas.height, previewUrl: canvas.toDataURL('image/jpeg', 0.6) };
}
