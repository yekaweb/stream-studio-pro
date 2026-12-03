import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDuration,
  formatMiniTime,
  formatBytes,
  extFromMime,
  resolveRecordingFormat
} from '../src/shared/format.js';

test('formatDuration and formatMiniTime pad clocks correctly', () => {
  assert.equal(formatDuration(0), '00:00:00');
  assert.equal(formatDuration(3665), '01:01:05');
  assert.equal(formatDuration(-5), '00:00:00');
  assert.equal(formatMiniTime(125), '02:05');
});

test('formatBytes formats KB, MB, and GB cleanly', () => {
  assert.equal(formatBytes(0), '0.0 MB');
  assert.equal(formatBytes(51200), '50 KB');
  assert.equal(formatBytes(12.5 * 1024 * 1024), '12.5 MB');
  assert.equal(formatBytes(2.5 * 1024 * 1024 * 1024), '2.50 GB');
});

test('extFromMime maps container MIME types accurately', () => {
  assert.equal(extFromMime('video/mp4;codecs=avc1'), 'mp4');
  assert.equal(extFromMime('video/x-matroska;codecs=vp8'), 'mkv');
  assert.equal(extFromMime('video/webm;codecs=vp9'), 'webm');
  assert.equal(extFromMime('', 'mp4'), 'mp4');
});

test('resolveRecordingFormat picks preferred format or falls back deterministically', () => {
  const onlyWebm = (m) => m.startsWith('video/webm');
  const res = resolveRecordingFormat('mp4', onlyWebm);
  assert.equal(res.ext, 'webm');
  assert.equal(res.fellBack, true);

  const supportsMp4 = (m) => m === 'video/mp4';
  const res2 = resolveRecordingFormat('mp4', supportsMp4);
  assert.equal(res2.ext, 'mp4');
  assert.equal(res2.fellBack, false);

  // When stream has no audio tracks (e.g. muted video), must avoid muxing mp4a audio codec
  const videoOnlyChecker = (m) => !m.includes('mp4a') && !m.includes('opus');
  const res3 = resolveRecordingFormat('mp4', videoOnlyChecker, { hasAudio: false });
  assert.equal(res3.ext, 'mp4');
  assert.equal(res3.mimeType.includes('mp4a'), false);
});
