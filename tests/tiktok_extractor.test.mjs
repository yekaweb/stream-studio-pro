import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTikTokRoute,
  pickBestTikTokVideoUrl,
  normalizeTikTokItem
} from '../src/tiktok/media_extractor.js';
import { createTikTokVault } from '../src/tiktok/vault.js';

test('parseTikTokRoute identifies live, video, photo slideshow, story, and profile URLs', () => {
  assert.deepEqual(parseTikTokRoute('/@alice/live'), { kind: 'live', username: 'alice', itemId: '' });
  assert.deepEqual(parseTikTokRoute('/@alice/live/7412983499123456789'), { kind: 'live', username: 'alice', itemId: '7412983499123456789' });
  assert.deepEqual(parseTikTokRoute('/en/@alice/live'), { kind: 'live', username: 'alice', itemId: '' });
  assert.deepEqual(parseTikTokRoute('/live'), { kind: 'live', username: 'tiktok_live', itemId: '' });
  assert.deepEqual(parseTikTokRoute('/@bob/video/7412983499123456789'), { kind: 'video', username: 'bob', itemId: '7412983499123456789' });
  assert.deepEqual(parseTikTokRoute('/@carol/photo/7412983499123456789'), { kind: 'photo', username: 'carol', itemId: '7412983499123456789' });
  assert.deepEqual(parseTikTokRoute('/@dave/story/7412983499123456789'), { kind: 'story', username: 'dave', itemId: '7412983499123456789' });
  assert.deepEqual(parseTikTokRoute('/@eve'), { kind: 'profile', username: 'eve', itemId: '' });
});

test('pickBestTikTokVideoUrl selects highest bitrate stream', () => {
  const best = pickBestTikTokVideoUrl({
    width: 1080,
    height: 1920,
    bitrateInfo: [
      { Bitrate: 500000, PlayAddr: { UrlList: ['https://cdn.tiktok.com/low.mp4'] } },
      { Bitrate: 2400000, PlayAddr: { UrlList: ['https://cdn.tiktok.com/hd.mp4'] } }
    ]
  });
  assert.equal(best.url, 'https://cdn.tiktok.com/hd.mp4');
  assert.equal(best.width, 1080);
});

test('normalizeTikTokItem extracts multi-slide Photo Mode slideshow with timestamp', () => {
  const rec = normalizeTikTokItem({
    id: '7412983499123456789',
    createTime: 1764340200,
    author: { uniqueId: 'travel_shots' },
    imagePost: {
      images: [
        { imageURL: { urlList: ['https://p16.tiktokcdn.com/slide1.jpg'] }, imageWidth: 1080, imageHeight: 1440 },
        { imageURL: { urlList: ['https://p16.tiktokcdn.com/slide2.jpg'] }, imageWidth: 1080, imageHeight: 1440 },
        { imageURL: { urlList: ['https://p16.tiktokcdn.com/slide3.jpg'] }, imageWidth: 1080, imageHeight: 1440 }
      ]
    }
  });
  assert.equal(rec.postType, 'slideshow');
  assert.equal(rec.username, 'travel_shots');
  assert.equal(rec.takenAt, 1764340200);
  assert.equal(rec.items.length, 3);
  assert.equal(rec.items[2].url, 'https://p16.tiktokcdn.com/slide3.jpg');
});

test('createTikTokVault indexes nested API payloads and groups stories', () => {
  const vault = createTikTokVault();
  vault.tryParseAndScanText(JSON.stringify({
    itemList: [
      {
        id: '7412983400000000001',
        createTime: 1764340200,
        isStory: true,
        author: { uniqueId: 'daily_vlog' },
        video: { playAddr: 'https://v16.tiktokcdn.com/story1.mp4', width: 720, height: 1280 }
      }
    ]
  }));
  assert.equal(vault.itemsById.has('7412983400000000001'), true);
  assert.equal(vault.storiesByUser.get('daily_vlog')?.items.length, 1);
});
