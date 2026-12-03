import { resolveRecordingFormat } from './format.js';

/**
 * Finds and updates an EBML float64 Duration element (ID 0x44 0x89) in WebM/MKV header bytes
 * so players display accurate total duration and enable instant seeking.
 * Returns { patched: boolean, buffer: ArrayBuffer }.
 */
export function patchWebmSeekableDuration(arrayBuffer, durationMs) {
  if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 64) {
    return { patched: false, buffer: arrayBuffer };
  }
  const ms = Number(durationMs);
  if (!Number.isFinite(ms) || ms <= 0) {
    return { patched: false, buffer: arrayBuffer };
  }

  const copy = arrayBuffer.slice(0);
  const bytes = new Uint8Array(copy);
  // Check EBML header magic (0x1A 0x45 0xDF 0xA3)
  if (bytes[0] !== 0x1a || bytes[1] !== 0x45 || bytes[2] !== 0xdf || bytes[3] !== 0xa3) {
    return { patched: false, buffer: arrayBuffer };
  }

  const scanLimit = Math.min(bytes.length - 12, 4096);
  let timecodeScale = 1000000; // Default 1ms per tick

  for (let i = 4; i < scanLimit; i++) {
    // TimecodeScale element ID: 0x2A 0xD7 0xB1, vint size (e.g. 0x83 = 3 bytes -> 1000000)
    if (bytes[i] === 0x2a && bytes[i + 1] === 0xd7 && bytes[i + 2] === 0xb1) {
      const szByte = bytes[i + 3];
      const len = szByte & 0x7f;
      if ((szByte & 0x80) && len >= 1 && len <= 4 && i + 4 + len <= bytes.length) {
        let val = 0;
        for (let b = 0; b < len; b++) val = (val * 256) + bytes[i + 4 + b];
        if (val > 0) timecodeScale = val;
      }
    }

    // Duration element ID: 0x44 0x89
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89) {
      const sizeByte = bytes[i + 2];
      const scaledDuration = (ms * 1000000) / timecodeScale;
      const view = new DataView(copy);
      if (sizeByte === 0x88 && i + 11 <= bytes.length) {
        view.setFloat64(i + 3, scaledDuration, false);
        return { patched: true, buffer: copy };
      }
      if (sizeByte === 0x84 && i + 7 <= bytes.length) {
        view.setFloat32(i + 3, scaledDuration, false);
        return { patched: true, buffer: copy };
      }
    }
  }

  return { patched: false, buffer: arrayBuffer };
}

/**
 * Performs a 100% local segment trim using an offscreen video playback pass + MediaRecorder.
 */
export async function trimVideoSegmentLocally({ sourceUrl, startSec = 0, endSec = 0, preferredFormat = 'mp4', onProgress = null }) {
  if (!sourceUrl || typeof document === 'undefined') {
    throw new Error('Missing video source for local trim');
  }

  const video = document.createElement('video');
  video.src = sourceUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  await new Promise((resolve, reject) => {
    video.addEventListener('loadedmetadata', resolve, { once: true });
    video.addEventListener('error', () => reject(new Error('Could not decode local video')), { once: true });
  });

  const totalDur = Number(video.duration) || 0;
  const start = Math.max(0, Math.min(startSec, Math.max(0, totalDur - 0.2)));
  const end = endSec > start ? Math.min(totalDur || endSec, endSec) : totalDur;
  const clipDuration = Math.max(0.2, end - start);

  video.currentTime = start;
  await new Promise((resolve) => {
    video.addEventListener('seeked', resolve, { once: true });
  });

  const streamFn = video.captureStream || video.mozCaptureStream;
  if (typeof streamFn !== 'function') {
    throw new Error('Browser captureStream unavailable');
  }

  const stream = streamFn.call(video);
  const resolved = resolveRecordingFormat(preferredFormat, (m) => MediaRecorder.isTypeSupported(m), {
    hasAudio: stream.getAudioTracks().length > 0
  });
  const recorder = new MediaRecorder(stream, {
    ...(resolved.mimeType ? { mimeType: resolved.mimeType } : {}),
    videoBitsPerSecond: 6000000
  });

  const chunks = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const finished = new Promise((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: recorder.mimeType || resolved.mimeType || 'video/webm' }));
    };
  });

  recorder.start(500);
  await video.play();

  await new Promise((resolve) => {
    const tick = () => {
      const cur = video.currentTime || 0;
      const pct = Math.min(100, Math.max(0, Math.round(((cur - start) / clipDuration) * 100)));
      if (typeof onProgress === 'function') onProgress(pct);
      if (cur >= end || video.ended) {
        video.pause();
        resolve();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  if (recorder.state !== 'inactive') recorder.stop();
  stream.getTracks().forEach((t) => t.stop());
  const blob = await finished;
  return { blob, mimeType: blob.type, ext: resolved.ext || 'mp4', durationSec: clipDuration };
}
