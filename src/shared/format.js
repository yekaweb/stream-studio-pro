export const FORMAT_CANDIDATES = {
  mp4: {
    ext: 'mp4',
    label: 'MP4 (H.264)',
    mimes: [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1,mp4a',
      'video/mp4;codecs=avc1,opus',
      'video/mp4;codecs=h264,aac',
      'video/mp4'
    ],
    videoOnlyMimes: [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=avc1',
      'video/mp4'
    ]
  },
  mkv: {
    ext: 'mkv',
    label: 'MKV (Matroska)',
    mimes: [
      'video/x-matroska;codecs=avc1,opus',
      'video/x-matroska;codecs=vp8,opus',
      'video/x-matroska;codecs=vp9,opus',
      'video/x-matroska'
    ],
    videoOnlyMimes: [
      'video/x-matroska;codecs=avc1',
      'video/x-matroska;codecs=vp8',
      'video/x-matroska'
    ]
  },
  webm_vp8: {
    ext: 'webm',
    label: 'WebM (VP8)',
    mimes: [
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ],
    videoOnlyMimes: [
      'video/webm;codecs=vp8',
      'video/webm'
    ]
  },
  webm_vp9: {
    ext: 'webm',
    label: 'WebM (VP9)',
    mimes: [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ],
    videoOnlyMimes: [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ]
  }
};

export function isMimeSupported(mime, checker = null) {
  if (typeof checker === 'function') return Boolean(checker(mime));
  try {
    return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime);
  } catch (err) {
    return false;
  }
}

export function resolveRecordingFormat(preferred = 'auto', checker = null, { hasAudio = true } = {}) {
  const order = preferred && FORMAT_CANDIDATES[preferred]
    ? [preferred, 'webm_vp8', 'mkv', 'mp4', 'webm_vp9']
    : ['mp4', 'webm_vp8', 'mkv', 'webm_vp9'];

  for (const key of order) {
    const def = FORMAT_CANDIDATES[key];
    const list = hasAudio ? def.mimes : (def.videoOnlyMimes || def.mimes);
    const matched = list.find((m) => isMimeSupported(m, checker));
    if (matched) {
      return {
        key,
        mimeType: matched,
        ext: def.ext,
        label: def.label,
        fellBack: Boolean(preferred && preferred !== 'auto' && key !== preferred)
      };
    }
  }
  return { key: 'webm_vp8', mimeType: 'video/webm', ext: 'webm', label: 'WebM', fellBack: false };
}

export function extFromMime(mime, fallbackExt = 'webm') {
  const m = String(mime || '').toLowerCase();
  if (m.includes('mp4')) return 'mp4';
  if (m.includes('matroska') || m.includes('mkv')) return 'mkv';
  if (m.includes('webm')) return 'webm';
  return fallbackExt;
}

export function formatDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return [h, m, r].map((n) => String(n).padStart(2, '0')).join(':');
}

export function formatMiniTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0.0 MB';
  const mb = n / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb < 0.1) return `${(n / 1024).toFixed(0)} KB`;
  return `${mb.toFixed(1)} MB`;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      resolve(res.split(',')[1] || '');
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

export function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}
