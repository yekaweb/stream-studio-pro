export function parseTikTokRoute(pathname) {
  const path = String(pathname || '/');

  const userLive = path.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?@([^/]+)\/live(?:\/(\d+))?\/?$/i);
  if (userLive) return { kind: 'live', username: userLive[1], itemId: userLive[2] || '' };
  if (/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?live(?:\/|$)/i.test(path)) {
    const idMatch = path.match(/\/live\/(\d+)/i);
    return { kind: 'live', username: 'tiktok_live', itemId: idMatch?.[1] || '' };
  }

  const photo = path.match(/^\/@([^/]+)\/photo\/(\d+)/i);
  if (photo) return { kind: 'photo', username: photo[1], itemId: photo[2] };

  const video = path.match(/^\/@([^/]+)\/video\/(\d+)/i);
  if (video) return { kind: 'video', username: video[1], itemId: video[2] };

  const story = path.match(/^\/@([^/]+)\/story\/(\d+)/i);
  if (story) return { kind: 'story', username: story[1], itemId: story[2] };

  const profile = path.match(/^\/@([^/]+)\/?$/i);
  if (profile) return { kind: 'profile', username: profile[1], itemId: '' };

  return { kind: 'feed', username: '', itemId: '' };
}

function firstHttpUrl(val) {
  if (typeof val === 'string' && val.startsWith('http')) return val;
  if (Array.isArray(val)) {
    const found = val.find((u) => typeof u === 'string' && u.startsWith('http'));
    if (found) return found;
  }
  if (val && typeof val === 'object') {
    return firstHttpUrl(val.urlList || val.UrlList || val.url_list || val.url);
  }
  return '';
}

export function pickBestTikTokVideoUrl(video) {
  if (!video || typeof video !== 'object') return null;

  const width = Number(video.width) || 0;
  const height = Number(video.height) || 0;

  // Prefer highest bitrate playAddr from bitrateInfo (clean MP4, typically no watermark on web)
  if (Array.isArray(video.bitrateInfo) && video.bitrateInfo.length > 0) {
    const ranked = video.bitrateInfo
      .map((entry) => ({
        bitrate: Number(entry?.Bitrate || entry?.bitrate || 0),
        url: firstHttpUrl(entry?.PlayAddr || entry?.playAddr)
      }))
      .filter((x) => Boolean(x.url))
      .sort((a, b) => b.bitrate - a.bitrate);

    if (ranked[0]) {
      return { url: ranked[0].url, width, height };
    }
  }

  const direct = firstHttpUrl(video.playAddr) ||
    firstHttpUrl(video.downloadAddr) ||
    firstHttpUrl(video.PlayAddrStruct);
  if (direct) return { url: direct, width, height };

  return null;
}

export function normalizeTikTokItem(node) {
  if (!node || typeof node !== 'object') return null;
  const id = String(node.id || node.aweme_id || '').trim();
  if (!id || !/^\d{6,}$/.test(id)) return null;

  const authorObj = typeof node.author === 'object' && node.author ? node.author : {};
  const username = String(
    authorObj.uniqueId ||
    authorObj.unique_id ||
    node.authorUniqueId ||
    (typeof node.author === 'string' ? node.author : '') ||
    'tiktok_user'
  ).trim().replace(/^@+/, '');

  const createTime = Number(node.createTime || node.create_time || 0) || 0;
  const caption = String(node.desc || '').slice(0, 140);
  const isStory = Boolean(node.isStory || node.is_story || node.storyInfo || node.story_info);

  // 1. TikTok Photo Mode / Slideshow Carousel
  const imageList = node.imagePost?.images || node.image_post_info?.images;
  if (Array.isArray(imageList) && imageList.length > 0) {
    const items = imageList.map((img, idx) => {
      const url = firstHttpUrl(img?.imageURL) || firstHttpUrl(img?.display_image) || firstHttpUrl(img?.thumbnail);
      if (!url) return null;
      return {
        index: idx,
        pk: `${id}_${idx + 1}`,
        kind: 'image',
        url,
        thumb: firstHttpUrl(img?.thumbnail) || url,
        width: Number(img?.imageWidth || 0),
        height: Number(img?.imageHeight || 0),
        takenAt: createTime
      };
    }).filter(Boolean);

    if (items.length > 0) {
      return {
        id,
        username,
        postType: isStory ? 'story' : (items.length > 1 ? 'slideshow' : 'photo'),
        caption,
        takenAt: createTime,
        audioUrl: firstHttpUrl(node.music?.playUrl) || '',
        items
      };
    }
  }

  // 2. Standard TikTok Video / Story Video
  const vid = pickBestTikTokVideoUrl(node.video);
  if (!vid) return null;
  const thumb = firstHttpUrl(node.video?.originCover) ||
    firstHttpUrl(node.video?.cover) ||
    firstHttpUrl(node.video?.dynamicCover) || '';

  return {
    id,
    username,
    postType: isStory ? 'story' : 'video',
    caption,
    takenAt: createTime,
    audioUrl: firstHttpUrl(node.music?.playUrl) || '',
    items: [{
      index: 0,
      pk: id,
      kind: 'video',
      url: vid.url,
      thumb,
      width: vid.width,
      height: vid.height,
      takenAt: createTime
    }]
  };
}
