import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTimestampForFilename,
  buildDescriptiveFilename,
  buildMediaTargetFolder
} from '../src/shared/filename_builder.js';

test('formatTimestampForFilename formats Unix seconds and ms safely', () => {
  const sec = Math.floor(new Date(2026, 10, 28, 14, 30, 0).getTime() / 1000);
  assert.equal(formatTimestampForFilename(sec), '2026-11-28_1430');
  assert.equal(formatTimestampForFilename(sec * 1000), '2026-11-28_1430');
  assert.equal(formatTimestampForFilename(0), '');
  assert.equal(formatTimestampForFilename('invalid'), '');
});

test('buildDescriptiveFilename encodes platform, page, type, slide index/total, kind, date, and code', () => {
  const ts = Math.floor(new Date(2026, 10, 28, 14, 30, 0).getTime() / 1000);

  const igCarousel = buildDescriptiveFilename({
    platform: 'IG',
    username: '@nasa',
    contentType: 'carousel',
    slideIndex: 2,
    totalSlides: 8,
    mediaKind: 'image',
    postedAt: ts,
    code: 'Cx9Ab12',
    ext: 'jpg'
  });
  assert.equal(igCarousel, 'IG_nasa_Carousel_Slide03of08_Photo_2026-11-28_1430_Cx9Ab12.jpg');

  const igReel = buildDescriptiveFilename({
    platform: 'IG',
    username: 'nasa',
    contentType: 'reel',
    slideIndex: 0,
    totalSlides: 1,
    mediaKind: 'video',
    postedAt: ts,
    code: 'Cx9Ab12',
    ext: 'mp4'
  });
  assert.equal(igReel, 'IG_nasa_Reel_Single_Video_2026-11-28_1430_Cx9Ab12.mp4');

  const ttSlideshow = buildDescriptiveFilename({
    platform: 'TT',
    username: 'mrbeast',
    contentType: 'slideshow',
    slideIndex: 1,
    totalSlides: 6,
    mediaKind: 'image',
    postedAt: ts,
    code: '7412983499123456789',
    ext: 'jpg'
  });
  assert.equal(ttSlideshow, 'TT_mrbeast_Slideshow_Slide02of06_Photo_2026-11-28_1430_499123456789.jpg');

  const ttLive = buildDescriptiveFilename({
    platform: 'TT',
    username: 'creator_live',
    contentType: 'live',
    mediaKind: 'video',
    postedAt: ts,
    ext: 'mkv'
  });
  assert.equal(ttLive, 'TT_creator_live_Live_Video_2026-11-28_1430.mkv');
});

test('buildMediaTargetFolder separates Instagram and TikTok per user cleanly', () => {
  assert.equal(
    buildMediaTargetFolder({ baseFolder: 'StreamStudio_Media', platformFolder: 'Instagram', username: '@nasa', subfolderByUser: true }),
    'StreamStudio_Media/Instagram/nasa'
  );
  assert.equal(
    buildMediaTargetFolder({ baseFolder: 'StreamStudio_Media', platformFolder: 'TikTok', username: 'mrbeast', subfolderByUser: true }),
    'StreamStudio_Media/TikTok/mrbeast'
  );
  assert.equal(
    buildMediaTargetFolder({ baseFolder: '../evil', platformFolder: 'TikTok', username: '../root', subfolderByUser: true }),
    'evil/TikTok/root'
  );
});
