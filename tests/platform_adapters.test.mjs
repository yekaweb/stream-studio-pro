import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAdapterForHost } from '../src/platforms/registry.js';
import { extractXRecordsFromJson } from '../src/platforms/adapters/x.js';
import { extractThreadsRecordsFromJson } from '../src/platforms/adapters/threads.js';
import { extractRedditRecordsFromJson, extractPackagedMediaMp4, extractRedgifsSlug } from '../src/platforms/adapters/reddit.js';
import { extractPinterestRecordsFromJson } from '../src/platforms/adapters/pinterest.js';
import { extractAparatRecordsFromJson } from '../src/platforms/adapters/aparat.js';
import { extractTinderRecordsFromJson, extractBadooRecordsFromJson } from '../src/platforms/adapters/dating.js';
import {
  trovoAdapter,
  bigoAdapter,
  rumbleAdapter,
  soopAdapter,
  chzzkAdapter,
  extractTrovoRecordsFromJson,
  extractRumbleRecordsFromJson
} from '../src/platforms/adapters/gaming_live.js';
import { discordAdapter, steamAdapter, extractDiscordRecordsFromJson } from '../src/platforms/adapters/discord_steam.js';
import { youtubeAdapter, extractYouTubeRecordsFromJson, mergeYouTubeRecords } from '../src/platforms/adapters/youtube.js';
import { sunoAdapter, extractSunoRecordsFromJson, extractSunoRecordFromAudioUrl, buildSunoAudioCandidates } from '../src/platforms/adapters/suno.js';

test('resolveAdapterForHost matches all 22 dedicated registry adapters and returns null for unknown hosts', () => {
  const cases = [
    ['x.com', 'x'],
    ['mobile.twitter.com', 'x'],
    ['www.threads.net', 'threads'],
    ['threads.com', 'threads'],
    ['www.reddit.com', 'reddit'],
    ['www.pinterest.com', 'pinterest'],
    ['www.twitch.tv', 'twitch'],
    ['kick.com', 'kick'],
    ['www.aparat.com', 'aparat'],
    ['web.telegram.org', 'telegram'],
    ['web.rubika.ir', 'rubika'],
    ['web.bale.ai', 'bale'],
    ['web.eitaa.com', 'eitaa'],
    ['tinder.com', 'tinder'],
    ['badoo.com', 'badoo'],
    ['trovo.live', 'trovo'],
    ['www.bigo.tv', 'bigo'],
    ['bigo.live', 'bigo'],
    ['rumble.com', 'rumble'],
    ['play.sooplive.co.kr', 'soop'],
    ['www.sooplive.com', 'soop'],
    ['play.afreecatv.com', 'soop'],
    ['chzzk.naver.com', 'chzzk'],
    ['discord.com', 'discord'],
    ['steamcommunity.com', 'steam'],
    ['store.steampowered.com', 'steam'],
    ['www.youtube.com', 'youtube'],
    ['youtu.be', 'youtube'],
    ['suno.com', 'suno'],
    ['app.suno.ai', 'suno']
  ];
  for (const [host, expectedId] of cases) {
    assert.equal(resolveAdapterForHost(host)?.id, expectedId, `Expected ${host} -> ${expectedId}`);
  }
  assert.equal(resolveAdapterForHost('example.org'), null);
});

test('extractXRecordsFromJson picks highest bitrate MP4 and upgrades images to name=orig', () => {
  const recs = extractXRecordsFromJson({
    rest_id: '1850000000000000001',
    core: { user_results: { result: { legacy: { screen_name: 'openai' } } } },
    legacy: {
      id_str: '1850000000000000001',
      created_at: 'Sat Nov 28 14:30:00 +0000 2026',
      extended_entities: {
        media: [
          { id_str: '1', type: 'photo', media_url_https: 'https://pbs.twimg.com/media/Abc123.jpg?format=jpg&name=medium' },
          {
            id_str: '2',
            type: 'video',
            media_url_https: 'https://pbs.twimg.com/thumb.jpg',
            video_info: {
              variants: [
                { content_type: 'video/mp4', bitrate: 432000, url: 'https://video.twimg.com/low.mp4' },
                { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/hd.mp4' }
              ]
            }
          }
        ]
      }
    }
  });
  assert.equal(recs.length, 1);
  assert.equal(recs[0].username, 'openai');
  assert.equal(recs[0].items.length, 2);
  assert.ok(recs[0].items[0].url.includes('name=orig'));
  assert.equal(recs[0].items[1].url, 'https://video.twimg.com/hd.mp4');
});

test('extractThreadsRecordsFromJson parses carousel posts', () => {
  const recs = extractThreadsRecordsFromJson({
    code: 'Th12345',
    pk: '888888',
    taken_at: 1764340200,
    user: { username: 'zuck' },
    carousel_media: [
      { pk: '1', image_versions2: { candidates: [{ url: 'https://cdn.threads.net/1.jpg', width: 1080, height: 1080 }] } },
      { pk: '2', image_versions2: { candidates: [{ url: 'https://cdn.threads.net/2.jpg', width: 1080, height: 1080 }] } }
    ]
  });
  assert.equal(recs.length, 1);
  assert.equal(recs[0].postType, 'carousel');
  assert.equal(recs[0].items.length, 2);
});

test('extractRedditRecordsFromJson parses galleries and v.redd.it videos', () => {
  const recs = extractRedditRecordsFromJson({
    kind: 't3',
    data: {
      id: 'abc123',
      subreddit: 'photography',
      author: 'lens_master',
      created_utc: 1764340200,
      is_gallery: true,
      gallery_data: { items: [{ media_id: 'm1' }, { media_id: 'm2' }] },
      media_metadata: {
        m1: { s: { u: 'https://preview.redd.it/one.jpg?s=1&amp;w=1080' } },
        m2: { s: { u: 'https://preview.redd.it/two.jpg?s=2&amp;w=1080' } }
      }
    }
  });
  assert.equal(recs.length, 1);
  assert.equal(recs[0].postType, 'carousel');
  assert.equal(recs[0].items[0].url, 'https://preview.redd.it/one.jpg?s=1&w=1080');

  const gifRecs = extractRedditRecordsFromJson({
    kind: 't3',
    data: {
      id: 'gif789',
      subreddit: 'gifs',
      author: 'creator_gif',
      created_utc: 1764340200,
      preview: {
        reddit_video_preview: {
          fallback_url: 'https://v.redd.it/abcd1234/DASH_720.mp4'
        }
      }
    }
  });
  assert.equal(gifRecs.length, 1);
  assert.equal(gifRecs[0].items[0].kind, 'video');
  assert.equal(gifRecs[0].items[0].url, 'https://v.redd.it/abcd1234/DASH_720.mp4');

  const mp4 = extractPackagedMediaMp4(JSON.stringify({
    playbackMp4s: {
      permutations: [
        { source: { url: 'https://packaged-media.redd.it/low.mp4', dimensions: { width: 480, height: 640 } } },
        { source: { url: 'https://packaged-media.redd.it/hd.mp4', dimensions: { width: 1080, height: 1920 } } }
      ]
    }
  }));
  assert.equal(mp4, 'https://packaged-media.redd.it/hd.mp4');

  assert.equal(extractRedgifsSlug('https://www.redgifs.com/watch/CleanExampleSlug'), 'cleanexampleslug');
  assert.equal(extractRedgifsSlug('https://www.redgifs.com/ifr/AnotherSlug?autoplay=0'), 'anotherslug');
  const rgRecs = extractRedditRecordsFromJson({
    kind: 't3',
    data: {
      id: 'rg999',
      subreddit: 'testsub',
      author: 'nude_eva',
      created_utc: 1764340200,
      url_overridden_by_dest: 'https://www.redgifs.com/watch/SmoothOceanWaves'
    }
  });
  assert.equal(rgRecs.length, 1);
  assert.equal(rgRecs[0].redgifsSlug, 'smoothoceanwaves');
  assert.equal(rgRecs[0].username, 'nude_eva');
});

test('extractPinterestRecordsFromJson upgrades image pins to originals and tracks exact vs search thumb', () => {
  const searchRecs = extractPinterestRecordsFromJson({
    id: '987654321012',
    pinner: { username: 'design_vault' },
    images: { '236x': { url: 'https://i.pinimg.com/236x/aa/bb/cc.jpg' } }
  });
  assert.equal(searchRecs.length, 1);
  assert.equal(searchRecs[0].items[0].url, 'https://i.pinimg.com/originals/aa/bb/cc.jpg');
  assert.equal(searchRecs[0].items[0].thumb, 'https://i.pinimg.com/236x/aa/bb/cc.jpg');
  assert.equal(searchRecs[0].items[0].isExactOriginal, false);

  const exactRecs = extractPinterestRecordsFromJson({
    id: '987654321013',
    pinner: { username: 'design_vault' },
    images: {
      '474x': { url: 'https://i.pinimg.com/474x/aa/bb/dd.jpg' },
      orig: { url: 'https://i.pinimg.com/originals/aa/bb/dd.png' }
    }
  });
  assert.equal(exactRecs.length, 1);
  assert.equal(exactRecs[0].items[0].url, 'https://i.pinimg.com/originals/aa/bb/dd.png');
  assert.equal(exactRecs[0].items[0].isExactOriginal, true);

  const alphaPinId = 'Ab3eaiNal4Mqo5dOFCTDBN79KyHwVD5sJ2gmni0lVxyzIFN9Wf3E4dvBoPZy50i3HLbOIjLUpMCZ9CY88RO2_3c';
  const videoRecs = extractPinterestRecordsFromJson({
    id: alphaPinId,
    pinner: { username: 'creator_vids' },
    videos: {
      video_list: {
        V_720P: { url: 'https://v1.pinimg.com/videos/iht/720p/12/34/56/clip.mp4', width: 720, height: 1280 }
      }
    },
    images: { orig: { url: 'https://i.pinimg.com/originals/12/34/56/cover.jpg' } }
  });
  assert.equal(videoRecs.length, 1);
  assert.equal(videoRecs[0].id, alphaPinId);
  assert.equal(videoRecs[0].items[0].kind, 'video');
  assert.equal(videoRecs[0].items[0].url, 'https://v1.pinimg.com/videos/iht/720p/12/34/56/clip.mp4');

  const hlsOnlyRecs = extractPinterestRecordsFromJson({
    id: alphaPinId,
    videos: { video_list: { V_HLSV4: { url: 'https://v1.pinimg.com/videos/iht/hls/stream.m3u8' } } },
    images: { orig: { url: 'https://i.pinimg.com/originals/12/34/56/cover.jpg' } }
  });
  assert.equal(hlsOnlyRecs.length, 0);

  const carouselRecs = extractPinterestRecordsFromJson({
    id: '55443322110099',
    pinner: { username: 'mika_writer' },
    carousel_data: {
      carousel_slots: [
        { images: { '736x': { url: 'https://i.pinimg.com/736x/11/22/33/slide1.jpg', width: 736, height: 920 } } },
        { images: { orig: { url: 'https://i.pinimg.com/originals/11/22/33/slide2.png', width: 1287, height: 1600 } } }
      ]
    }
  });
  assert.equal(carouselRecs.length, 1);
  assert.equal(carouselRecs[0].postType, 'carousel');
  assert.equal(carouselRecs[0].items.length, 2);
  assert.equal(carouselRecs[0].items[0].url, 'https://i.pinimg.com/originals/11/22/33/slide1.jpg');
  assert.equal(carouselRecs[0].items[1].url, 'https://i.pinimg.com/originals/11/22/33/slide2.png');
});

test('extractAparatRecordsFromJson selects highest quality MP4 stream', () => {
  const recs = extractAparatRecordsFromJson({
    data: {
      attributes: {
        uid: 'xYz99',
        username: 'digiato',
        big_poster: 'https://static.cdn.asset.aparat.com/poster.jpg',
        file_link_all: [
          { profile: '480p', urls: ['https://cdn.aparat.com/480.mp4'] },
          { profile: '1080p', urls: ['https://cdn.aparat.com/1080.mp4'] }
        ]
      }
    }
  });
  assert.equal(recs.length, 1);
  assert.equal(recs[0].username, 'digiato');
  assert.equal(recs[0].items[0].url, 'https://cdn.aparat.com/1080.mp4');
});

test('extractTinderRecordsFromJson and extractBadooRecordsFromJson parse multi-slide profiles', () => {
  const tn = extractTinderRecordsFromJson({
    user: {
      _id: 'u_999',
      name: 'Sara',
      photos: [
        { id: 'p1', url: 'https://images-ssl.gotinder.com/1.jpg' },
        { id: 'p2', url: 'https://images-ssl.gotinder.com/2.jpg', processedVideos: [{ url: 'https://images-ssl.gotinder.com/loop.mp4' }] }
      ]
    }
  });
  assert.equal(tn.length, 1);
  assert.equal(tn[0].username, 'Sara');
  assert.equal(tn[0].items[0].kind, 'image');
  assert.equal(tn[0].items[1].kind, 'video');

  const bd = extractBadooRecordsFromJson({
    user_id: 'bd_123',
    name: 'Mina',
    albums: [{ photos: [{ id: 'a1', large_url: '//eu1.badoocdn.com/photo1.jpg' }, { id: 'a2', large_url: 'https://eu1.badoocdn.com/photo2.jpg' }] }]
  });
  assert.equal(bd.length, 1);
  assert.equal(bd[0].username, 'Mina');
  assert.equal(bd[0].items[0].url, 'https://eu1.badoocdn.com/photo1.jpg');
});

test('gaming/live, Discord, and Steam adapters parse routes and JSON records cleanly', () => {
  assert.deepEqual(trovoAdapter.parseRoute('/s/ProStreamer'), { kind: 'live', username: 'ProStreamer', itemId: '' });
  assert.deepEqual(trovoAdapter.parseRoute('/clip/c12345'), { kind: 'post', username: 'trovo', itemId: 'c12345' });
  assert.deepEqual(bigoAdapter.parseRoute('/en/884129901'), { kind: 'live', username: '884129901', itemId: '884129901' });
  assert.deepEqual(rumbleAdapter.parseRoute('/c/GamingDaily/live'), { kind: 'live', username: 'GamingDaily', itemId: 'live' });
  assert.deepEqual(rumbleAdapter.parseRoute('/v5abcde-awesome-match.html'), { kind: 'post', username: 'rumble', itemId: 'v5abcde' });
  assert.deepEqual(soopAdapter.parseRoute('/streamerkr/27123456'), { kind: 'live', username: 'streamerkr', itemId: '27123456' });
  assert.deepEqual(soopAdapter.parseRoute('/player/998877'), { kind: 'post', username: 'soop_vod', itemId: '998877' });
  assert.deepEqual(chzzkAdapter.parseRoute('/live/ch_123'), { kind: 'live', username: 'ch_123', itemId: 'ch_123' });
  assert.deepEqual(chzzkAdapter.parseRoute('/video/456789'), { kind: 'post', username: 'chzzk', itemId: '456789' });
  assert.deepEqual(discordAdapter.parseRoute('/channels/111/222').kind, 'chat');
  assert.deepEqual(discordAdapter.parseRoute('/channels/111/222').itemId, '222');
  assert.deepEqual(steamAdapter.parseRoute('/broadcast/watch/76561198000000001'), {
    kind: 'live',
    username: '76561198000000001',
    itemId: '76561198000000001'
  });

  const trv = extractTrovoRecordsFromJson({
    clipInfo: {
      clipID: 'trv_901',
      streamerName: 'AriaFPS',
      playUrl: 'https://vod.trovo.live/clip_1080.mp4',
      coverUrl: 'https://vod.trovo.live/thumb.jpg'
    }
  });
  assert.equal(trv.length, 1);
  assert.equal(trv[0].username, 'AriaFPS');
  assert.equal(trv[0].items[0].url, 'https://vod.trovo.live/clip_1080.mp4');

  const rmb = extractRumbleRecordsFromJson({
    vid: 'v5test',
    author: { name: 'RumbleCreator' },
    ua: {
      mp4: {
        '480': { url: 'https://sp.rmbl.ws/480.mp4' },
        '1080': { url: 'https://sp.rmbl.ws/1080.mp4' }
      }
    }
  });
  assert.equal(rmb.length, 1);
  assert.equal(rmb[0].username, 'RumbleCreator');
  assert.equal(rmb[0].items[0].url, 'https://sp.rmbl.ws/1080.mp4');

  const dc = extractDiscordRecordsFromJson({
    id: 'msg_777',
    author: { username: 'ali_dev' },
    timestamp: '2026-12-03T12:00:00.000Z',
    attachments: [
      { id: 'att_1', url: 'https://cdn.discordapp.com/attachments/1/2/clip.mp4', content_type: 'video/mp4' },
      { id: 'att_2', url: 'https://cdn.discordapp.com/attachments/1/2/shot.png', content_type: 'image/png' },
      { id: 'att_3', url: 'https://cdn.discordapp.com/attachments/1/2/readme.txt', content_type: 'text/plain' }
    ]
  });
  assert.equal(dc.length, 1);
  assert.equal(dc[0].username, 'ali_dev');
  assert.equal(dc[0].postType, 'carousel');
  assert.equal(dc[0].items.length, 2);
  assert.equal(dc[0].items[0].kind, 'video');
  assert.equal(dc[0].items[1].kind, 'image');
});

test('youtubeAdapter parses watch, live, shorts, community posts, and player JSON', () => {
  assert.deepEqual(youtubeAdapter.parseRoute('/watch', '?v=dQw4w9WgXcQ'), {
    kind: 'post',
    username: 'youtube_channel',
    itemId: 'dQw4w9WgXcQ'
  });
  assert.deepEqual(youtubeAdapter.parseRoute('/live/live999'), {
    kind: 'live',
    username: 'youtube_channel',
    itemId: 'live999'
  });
  assert.deepEqual(youtubeAdapter.parseRoute('/shorts/short123'), {
    kind: 'post',
    username: 'youtube_channel',
    itemId: 'short123'
  });
  assert.deepEqual(youtubeAdapter.parseRoute('/post/UgkxAbc123'), {
    kind: 'post',
    username: 'youtube_channel',
    itemId: 'UgkxAbc123'
  });

  const postRecs = extractYouTubeRecordsFromJson({
    backstagePostRenderer: {
      postId: 'UgkxPost1',
      authorText: { runs: [{ text: 'Veritasium' }] },
      backstageAttachment: {
        postMultiImageRenderer: {
          images: [
            { backstageImageRenderer: { image: { thumbnails: [{ url: 'https://yt3.ggpht.com/abc=s640-c-fcrop' }] } } },
            { backstageImageRenderer: { image: { thumbnails: [{ url: 'https://yt3.googleusercontent.com/def=w1080-nd' }] } } }
          ]
        }
      }
    }
  });
  assert.equal(postRecs.length, 1);
  assert.equal(postRecs[0].username, 'Veritasium');
  assert.equal(postRecs[0].postType, 'carousel');
  assert.equal(postRecs[0].items[0].url, 'https://yt3.ggpht.com/abc=s0');
  assert.equal(postRecs[0].items[1].url, 'https://yt3.googleusercontent.com/def=s0');

  const playerRecs = extractYouTubeRecordsFromJson({
    videoDetails: {
      videoId: 'vid12345678',
      author: 'LinusTechTips',
      thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/vid12345678/hqdefault.jpg' }] }
    },
    streamingData: {
      formats: [
        { height: 360, bitrate: 400000, mimeType: 'video/mp4', url: 'https://rr1.googlevideo.com/360.mp4' },
        { height: 720, bitrate: 1800000, mimeType: 'video/mp4', url: 'https://rr1.googlevideo.com/720.mp4' }
      ]
    }
  });
  assert.equal(playerRecs.length, 1);
  assert.equal(playerRecs[0].username, 'LinusTechTips');
  assert.equal(playerRecs[0].items[0].kind, 'video');
  assert.equal(playerRecs[0].items[0].url, 'https://rr1.googlevideo.com/720.mp4');
  assert.equal(youtubeAdapter.alwaysResolveMulti, true);

  const webRecs = extractYouTubeRecordsFromJson({
    videoDetails: { videoId: 'vid12345678', author: 'Cookie Guys' },
    streamingData: {
      formats: [{ itag: 18, height: 360, bitrate: 500000, mimeType: 'video/mp4', url: 'https://rr1.googlevideo.com/360.mp4' }]
    }
  });
  const iosRecs = extractYouTubeRecordsFromJson({
    videoDetails: { videoId: 'vid12345678', author: 'Cookie Guys' },
    streamingData: {
      adaptiveFormats: [
        { itag: 137, height: 1080, fps: 60, bitrate: 3800000, mimeType: 'video/mp4', url: 'https://rr1.googlevideo.com/1080.mp4' },
        { itag: 136, height: 720, bitrate: 1900000, mimeType: 'video/mp4', url: 'https://rr1.googlevideo.com/720.mp4' },
        { itag: 140, bitrate: 128000, mimeType: 'audio/mp4', url: 'https://rr1.googlevideo.com/audio.m4a' }
      ]
    }
  });
  const merged = mergeYouTubeRecords([...webRecs, ...iosRecs], 'vid12345678');
  assert.ok(merged);
  assert.equal(merged.items[0].height, 1080);
  assert.equal(merged.items[0].recommended, true);
  assert.ok(merged.items.some((it) => it.height === 720));
  assert.ok(merged.items.some((it) => it.height === 360 && it.isCombined));
  assert.ok(merged.items.some((it) => it.ext === 'm4a'));
  assert.ok(merged.items.some((it) => it.kind === 'image'));
});

test('sunoAdapter parses song routes, feed JSON, and direct audio CDN URLs', () => {
  assert.deepEqual(sunoAdapter.parseRoute('/song/12345678-abcd-1234-abcd-123456789abc'), {
    kind: 'post',
    username: 'suno',
    itemId: '12345678-abcd-1234-abcd-123456789abc'
  });
  assert.equal(sunoAdapter.parseRoute('/create').kind, 'feed');

  const recs = extractSunoRecordsFromJson({
    clips: [{
      id: '12345678-abcd-1234-abcd-123456789abc',
      title: 'Neon Horizon',
      handle: 'synthwave_maker',
      audio_url: 'https://cdn1.suno.ai/12345678-abcd-1234-abcd-123456789abc.mp3',
      video_url: 'https://cdn1.suno.ai/12345678-abcd-1234-abcd-123456789abc.mp4',
      image_large_url: 'https://cdn2.suno.ai/image_12345678.jpeg',
      created_at: '2026-12-08T10:00:00Z'
    }]
  });
  assert.equal(recs.length, 1);
  assert.equal(recs[0].username, 'synthwave_maker');
  assert.equal(recs[0].items[0].kind, 'audio');
  assert.equal(recs[0].items[0].ext, 'mp3');
  assert.equal(recs[0].items[1].kind, 'video');
  assert.equal(recs[0].items[2].kind, 'image');

  const direct = extractSunoRecordFromAudioUrl('https://cdn1.suno.ai/abcdef12-3456-7890-abcd-ef1234567890.mp3');
  assert.ok(direct);
  assert.equal(direct.id, 'abcdef12-3456-7890-abcd-ef1234567890');
  assert.equal(direct.items[0].kind, 'audio');

  const cands = buildSunoAudioCandidates(direct.items[0]);
  assert.equal(cands[0], 'https://cdn1.suno.ai/abcdef12-3456-7890-abcd-ef1234567890.mp3');
  assert.ok(cands.includes('https://audiopipe.suno.ai/?item_id=abcdef12-3456-7890-abcd-ef1234567890'));
  assert.ok(cands.includes('https://cdn2.suno.ai/abcdef12-3456-7890-abcd-ef1234567890.mp3'));
});
