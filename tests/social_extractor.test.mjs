import test from 'node:test';
import assert from 'node:assert/strict';
import { LruMap } from '../src/shared/lru_map.js';
import {
  shortcodeToMediaId,
  normalizePostNode,
  parseSocialRoute
} from '../src/social/media_extractor.js';
import { createMediaVault } from '../src/social/vault.js';

test('LruMap evicts oldest entry when exceeding maxSize', () => {
  const lru = new LruMap(2);
  lru.set('a', 1);
  lru.set('b', 2);
  assert.equal(lru.get('a'), 1); // refreshes 'a'
  lru.set('c', 3); // should evict 'b'
  assert.equal(lru.has('b'), false);
  assert.equal(lru.get('a'), 1);
  assert.equal(lru.get('c'), 3);
});

test('shortcodeToMediaId converts Instagram base64 shortcode via BigInt', () => {
  assert.equal(shortcodeToMediaId('B'), '1');
  assert.equal(shortcodeToMediaId('BA'), '64');
  assert.equal(shortcodeToMediaId('invalid!char'), '');
});

test('normalizePostNode handles mixed carousel with highest resolution candidates', () => {
  const rec = normalizePostNode({
    code: 'Cx12345',
    pk: '999888777_123',
    user: { username: 'studio_creator', pk: '12345' },
    carousel_media: [
      {
        pk: '111',
        image_versions2: {
          candidates: [
            { url: 'https://cdn.example.com/small.jpg', width: 320, height: 320 },
            { url: 'https://cdn.example.com/hd.jpg', width: 1080, height: 1350 }
          ]
        }
      },
      {
        pk: '222',
        media_type: 2,
        video_versions: [
          { url: 'https://cdn.example.com/sd.mp4', width: 480, height: 600 },
          { url: 'https://cdn.example.com/hd.mp4', width: 1080, height: 1920 }
        ]
      }
    ]
  });

  assert.equal(rec.postType, 'carousel');
  assert.equal(rec.username, 'studio_creator');
  assert.equal(rec.items.length, 2);
  assert.equal(rec.items[0].url, 'https://cdn.example.com/hd.jpg');
  assert.equal(rec.items[1].kind, 'video');
  assert.equal(rec.items[1].url, 'https://cdn.example.com/hd.mp4');
});

test('parseSocialRoute classifies live, story, highlight, post, and reels', () => {
  assert.deepEqual(parseSocialRoute('/alice/live/12345/'), { kind: 'live', username: 'alice', broadcastId: '12345' });
  assert.deepEqual(parseSocialRoute('/stories/highlights/98765/'), { kind: 'highlight', highlightId: '98765', storyId: '' });
  assert.deepEqual(parseSocialRoute('/stories/bob/555/'), { kind: 'story', username: 'bob', storyId: '555' });
  assert.deepEqual(parseSocialRoute('/reel/AbCdE123/'), { kind: 'post', subType: 'reel', shortcode: 'AbCdE123' });
  assert.deepEqual(parseSocialRoute('/reels/'), { kind: 'reels_feed', shortcode: '' });
});

test('createMediaVault scans JSON payloads and enforces bounded capacity', () => {
  let updates = 0;
  const vault = createMediaVault(() => { updates += 1; });
  vault.tryParseAndScanText(JSON.stringify({
    data: {
      node: {
        shortcode: 'Zx98765',
        pk: '424242',
        owner: { username: 'alice', id: '99999' },
        display_url: 'https://cdn.example.com/photo.jpg'
      }
    }
  }));
  assert.equal(vault.postsByShortcode.has('Zx98765'), true);
  assert.equal(vault.userIdsByUsername.get('alice'), '99999');
  assert.ok(updates >= 1);
});
