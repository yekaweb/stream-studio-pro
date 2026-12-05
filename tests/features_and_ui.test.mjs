import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSrtTimestamp, buildChatSrt } from '../src/shared/chat_logger.js';
import { normalizeWatchlistItem, buildWatchlistChannelUrl } from '../src/shared/watchlist.js';
import { stripTrackingParams } from '../src/shared/frame_snapper.js';
import { resolveAccentColor } from '../src/shared/theme_prefs.js';
import { rankVideoCandidates } from '../src/shared/live_recorder.js';
import { extractMediaRouteKey } from '../src/shared/pip_shield.js';

test('formatSrtTimestamp and buildChatSrt format live chat messages accurately', () => {
  assert.equal(formatSrtTimestamp(0), '00:00:00,000');
  assert.equal(formatSrtTimestamp(65432), '00:01:05,432');

  const srt = buildChatSrt([
    { offsetMs: 1200, author: 'viewer_1', text: 'clutch play!' },
    { offsetMs: 3800, author: 'mod_alex', text: 'GG' }
  ]);
  assert.ok(srt.includes('1\n00:00:01,200 --> 00:00:03,800\nviewer_1: clutch play!'));
  assert.ok(srt.includes('2\n00:00:03,800 --> 00:00:08,300\nmod_alex: GG'));
});

test('normalizeWatchlistItem and buildWatchlistChannelUrl normalize channels across streaming sites', () => {
  const tw = normalizeWatchlistItem({ platform: 'twitch', channel: '@Shroud' });
  assert.equal(tw.id, 'twitch:shroud');
  assert.equal(tw.url, 'https://www.twitch.tv/Shroud');
  assert.equal(buildWatchlistChannelUrl('kick', 'xqc'), 'https://kick.com/xqc');
  assert.equal(buildWatchlistChannelUrl('chzzk', 'ch123'), 'https://chzzk.naver.com/live/ch123');
  assert.equal(buildWatchlistChannelUrl('trovo', 'aria'), 'https://trovo.live/s/aria');
  assert.equal(normalizeWatchlistItem({ platform: 'twitch', channel: '   ' }), null);
});

test('stripTrackingParams cleans X, Reddit, Instagram, and TikTok tracking query params while preserving media IDs', () => {
  assert.equal(
    stripTrackingParams('https://x.com/user/status/12345?s=20&t=AbCdEf&utm_source=share'),
    'https://x.com/user/status/12345'
  );
  assert.equal(
    stripTrackingParams('https://www.reddit.com/r/gaming/comments/abc/title/?rdt=999&utm_medium=android_app'),
    'https://www.reddit.com/r/gaming/comments/abc/title/'
  );
  assert.equal(
    stripTrackingParams('https://steamcommunity.com/sharedfiles/filedetails/?id=321654&utm_campaign=xyz'),
    'https://steamcommunity.com/sharedfiles/filedetails/?id=321654'
  );
  assert.equal(
    stripTrackingParams('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s&si=abc999&pp=ygUQ'),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'
  );
  assert.equal(normalizeWatchlistItem({ platform: 'youtube', channel: '@mkbhd' }).url, 'https://www.youtube.com/@mkbhd/live');
});

test('resolveAccentColor resolves Studio theme tokens safely', () => {
  assert.equal(resolveAccentColor('sky'), '#38bdf8');
  assert.equal(resolveAccentColor('amber'), '#e5a93b');
  assert.equal(resolveAccentColor('white'), '#ffffff');
  assert.equal(resolveAccentColor('unknown'), '#34d399');
});

test('rankVideoCandidates always prioritizes on-screen live video over off-screen preloaded videos', () => {
  const offscreenPreload = { id: 'offscreen', visibleArea: 0, playing: true };
  const onscreenBuffering = { id: 'onscreen_buf', visibleArea: 450000, playing: false };
  const onscreenActive = { id: 'onscreen_active', visibleArea: 420000, playing: true };

  const ranked1 = rankVideoCandidates([offscreenPreload, onscreenBuffering]);
  assert.equal(ranked1[0].id, 'onscreen_buf');

  const ranked2 = rankVideoCandidates([offscreenPreload, onscreenBuffering, onscreenActive]);
  assert.equal(ranked2[0].id, 'onscreen_active');
});

test('extractMediaRouteKey distinguishes same post/reel vs different reel vs DMs', () => {
  assert.equal(extractMediaRouteKey('https://www.instagram.com/p/Dgh_BJxtg1L/'), 'ig:media:Dgh_BJxtg1L');
  assert.equal(extractMediaRouteKey('https://www.instagram.com/reel/Dgh_BJxtg1L/?igsh=abc'), 'ig:media:Dgh_BJxtg1L');
  assert.equal(extractMediaRouteKey('https://www.instagram.com/reels/XYZ999/'), 'ig:media:XYZ999');
  assert.equal(extractMediaRouteKey('https://www.instagram.com/direct/inbox/'), null);
  assert.equal(extractMediaRouteKey('https://www.instagram.com/direct/t/123456/'), null);
  assert.equal(extractMediaRouteKey('https://www.tiktok.com/@creator/video/7123456789'), 'tt:video:7123456789');
  assert.equal(extractMediaRouteKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'yt:watch:dQw4w9WgXcQ');
});
