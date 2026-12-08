import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZipUint8Array, utf8Bytes } from '../src/shared/zip_builder.js';
import { patchWebmSeekableDuration } from '../src/shared/video_studio.js';
import { buildDescriptiveFilename } from '../src/shared/filename_builder.js';
import { normalizeHistoryEntry } from '../src/shared/history_store.js';
import { SUPPORTED_PLATFORMS_META } from '../src/platforms/platforms_meta.js';

test('buildZipUint8Array generates valid local and EOCD ZIP signatures', () => {
  const bytes = buildZipUint8Array([
    { name: 'hello.txt', data: utf8Bytes('hello stream studio') },
    { name: 'hello.txt', data: utf8Bytes('duplicate name disambiguated') }
  ]);
  // Local file header magic PK\x03\x04
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);
  // EOCD magic PK\x05\x06 at end - 22
  const eocdOffset = bytes.length - 22;
  assert.equal(bytes[eocdOffset], 0x50);
  assert.equal(bytes[eocdOffset + 1], 0x4b);
  assert.equal(bytes[eocdOffset + 2], 0x05);
  assert.equal(bytes[eocdOffset + 3], 0x06);
  // Entry count = 2
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(dv.getUint16(eocdOffset + 10, true), 2);
});

test('patchWebmSeekableDuration writes float64 scaled duration into EBML header', () => {
  const buf = new ArrayBuffer(96);
  const bytes = new Uint8Array(buf);
  // EBML header magic
  bytes.set([0x1a, 0x45, 0xdf, 0xa3], 0);
  // TimecodeScale = 1,000,000 (0x2AD7B1, len 3 = 0x83, 0x0F 0x42 0x40)
  bytes.set([0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40], 16);
  // Duration float64 element (0x44 0x89, len 8 = 0x88)
  bytes.set([0x44, 0x89, 0x88], 32);

  const res = patchWebmSeekableDuration(buf, 12500);
  assert.equal(res.patched, true);
  const dv = new DataView(res.buffer);
  assert.equal(dv.getFloat64(35, false), 12500);
});

test('buildDescriptiveFilename applies custom templates cleanly while preserving extension', () => {
  const name = buildDescriptiveFilename({
    platform: 'TW',
    username: '@shroud',
    contentType: 'live',
    mediaKind: 'video',
    postedAt: 1796229000,
    code: 'abc999',
    ext: 'mkv',
    template: '{username}_{platform}_{id}'
  });
  assert.equal(name, 'shroud_TW_abc999.mkv');
});

test('normalizeHistoryEntry sanitizes fields and validates URLs', () => {
  const safe = normalizeHistoryEntry({
    filename: '../bad:file?.mp4',
    folder: '../../Downloads/Test',
    platform: 'Reddit',
    username: 'user1',
    kind: 'video',
    sourceUrl: 'javascript:alert(1)'
  });
  assert.ok(!safe.filename.includes('..'));
  assert.ok(!safe.folder.includes('..'));
  assert.equal(safe.sourceUrl, '');
});

test('SUPPORTED_PLATFORMS_META covers all 25 dedicated platforms', () => {
  assert.equal(SUPPORTED_PLATFORMS_META.length, 25);
  const ids = new Set(SUPPORTED_PLATFORMS_META.map((p) => p.id));
  for (const req of ['youtube', 'instagram', 'tiktok', 'whatsapp', 'x', 'twitch', 'kick', 'trovo', 'bigo', 'rumble', 'soop', 'chzzk', 'discord', 'steam', 'suno']) {
    assert.ok(ids.has(req), `Missing ${req}`);
  }
});
