const IG_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function shortcodeToMediaId(shortcode) {
  if (!shortcode || typeof shortcode !== 'string') return '';
  const clean = shortcode.trim().split('/')[0];
  let id = 0n;
  for (let i = 0; i < clean.length; i++) {
    const idx = IG_ALPHABET.indexOf(clean[i]);
    if (idx < 0) return '';
    id = id * 64n + BigInt(idx);
  }
  return id.toString();
}

export function pickBestVideoUrl(node) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node.video_versions) && node.video_versions.length > 0) {
    const sorted = node.video_versions
      .filter((v) => v && typeof v.url === 'string' && v.url.startsWith('http'))
      .sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
    if (sorted[0]) {
      return { url: sorted[0].url, width: sorted[0].width || 0, height: sorted[0].height || 0 };
    }
  }
  if (typeof node.video_url === 'string' && node.video_url.startsWith('http')) {
    return {
      url: node.video_url,
      width: node.dimensions?.width || node.original_width || 0,
      height: node.dimensions?.height || node.original_height || 0
    };
  }
  return null;
}

export function pickBestImageUrl(node) {
  if (!node || typeof node !== 'object') return null;

  const candidates = node.image_versions2?.candidates;
  if (Array.isArray(candidates) && candidates.length > 0) {
    const valid = candidates.filter((c) => c && typeof c.url === 'string' && c.url.startsWith('http'));
    if (valid.length > 0) {
      const sorted = valid.slice().sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
      return {
        url: sorted[0].url,
        thumb: sorted[sorted.length - 1]?.url || sorted[0].url,
        width: sorted[0].width || 0,
        height: sorted[0].height || 0
      };
    }
  }

  if (Array.isArray(node.display_resources) && node.display_resources.length > 0) {
    const valid = node.display_resources.filter((r) => r && typeof r.src === 'string' && r.src.startsWith('http'));
    if (valid.length > 0) {
      const sorted = valid.slice().sort((a, b) => (b.config_width || 0) - (a.config_width || 0));
      return {
        url: sorted[0].src,
        thumb: sorted[sorted.length - 1]?.src || sorted[0].src,
        width: sorted[0].config_width || 0,
        height: sorted[0].config_height || 0
      };
    }
  }

  if (typeof node.display_url === 'string' && node.display_url.startsWith('http')) {
    return {
      url: node.display_url,
      thumb: node.thumbnail_src || node.display_url,
      width: node.dimensions?.width || node.original_width || 0,
      height: node.dimensions?.height || node.original_height || 0
    };
  }
  return null;
}

export function extractSingleItem(node, idx = 0) {
  if (!node || typeof node !== 'object') return null;
  const vid = pickBestVideoUrl(node);
  const img = pickBestImageUrl(node);
  const isVideo = Boolean(vid) || node.media_type === 2 || node.is_video === true;

  if (isVideo && vid) {
    return {
      index: idx,
      pk: String(node.pk || node.id || idx).split('_')[0],
      kind: 'video',
      url: vid.url,
      thumb: img?.thumb || img?.url || '',
      width: vid.width || img?.width || 0,
      height: vid.height || img?.height || 0,
      takenAt: node.taken_at || node.taken_at_timestamp || 0
    };
  }
  if (img) {
    return {
      index: idx,
      pk: String(node.pk || node.id || idx).split('_')[0],
      kind: 'image',
      url: img.url,
      thumb: img.thumb || img.url,
      width: img.width || 0,
      height: img.height || 0,
      takenAt: node.taken_at || node.taken_at_timestamp || 0
    };
  }
  return null;
}

export function normalizePostNode(node) {
  if (!node || typeof node !== 'object') return null;
  const shortcode = typeof node.code === 'string' && node.code.length >= 5
    ? node.code
    : (typeof node.shortcode === 'string' && node.shortcode.length >= 5 ? node.shortcode : '');
  const rawPk = node.pk || node.id || '';
  const pk = rawPk ? String(rawPk).split('_')[0] : '';
  if (!shortcode && !pk) return null;

  const username = (node.user?.username || node.owner?.username || '').trim();
  const userId = String(node.user?.pk || node.user?.id || node.owner?.id || '').split('_')[0];

  let items = [];
  if (Array.isArray(node.carousel_media) && node.carousel_media.length > 0) {
    items = node.carousel_media.map((s, idx) => extractSingleItem(s, idx)).filter(Boolean);
  } else if (Array.isArray(node.edge_sidecar_to_children?.edges) && node.edge_sidecar_to_children.edges.length > 0) {
    items = node.edge_sidecar_to_children.edges.map((e, idx) => extractSingleItem(e?.node, idx)).filter(Boolean);
  } else {
    const single = extractSingleItem(node, 0);
    if (single) items = [single];
  }
  if (items.length === 0) return null;

  let postType = 'photo';
  if (items.length > 1 || node.media_type === 8) postType = 'carousel';
  else if (node.product_type === 'clips' || node.clips_metadata || items[0].kind === 'video') {
    postType = node.product_type === 'clips' ? 'reel' : 'video';
  }

  const isIncompleteVideo = (postType === 'reel' || postType === 'video' || node.media_type === 2 || node.is_video === true) && items[0]?.kind !== 'video';
  const isIncompleteCarousel = (postType === 'carousel' || node.media_type === 8 || Number(node.carousel_media_count) > 1) && items.length <= 1;
  const needsFullFetch = isIncompleteVideo || isIncompleteCarousel;

  const caption = (node.caption?.text || node.edge_media_to_caption?.edges?.[0]?.node?.text || '').slice(0, 140);
  return {
    shortcode,
    pk,
    username: username || 'creator',
    userId,
    postType,
    needsFullFetch,
    caption,
    takenAt: node.taken_at || node.taken_at_timestamp || Date.now() / 1000,
    items
  };
}

export function parseSocialRoute(pathname) {
  const path = String(pathname || '/');
  const userLive = path.match(/^\/([^/]+)\/live(?:\/(\d+))?\/?$/);
  if (userLive && !['explore', 'accounts', 'direct', 'stories', 'reels', 'p', 'reel'].includes(userLive[1].toLowerCase())) {
    return { kind: 'live', username: userLive[1], broadcastId: userLive[2] || '' };
  }
  const directLive = path.match(/^\/live(?:\/(\d+))?\/?$/);
  if (directLive) return { kind: 'live', username: 'live_stream', broadcastId: directLive[1] || '' };

  const hl = path.match(/^\/stories\/highlights\/(\d+)/);
  if (hl) return { kind: 'highlight', highlightId: hl[1], storyId: '' };

  const st = path.match(/^\/stories\/([^/]+)(?:\/(\d+))?/);
  if (st && st[1] !== 'highlights') return { kind: 'story', username: st[1], storyId: st[2] || '' };

  const post = path.match(/^\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/);
  if (post) return { kind: 'post', subType: post[1], shortcode: post[2] };

  if (path.startsWith('/reels')) return { kind: 'reels_feed', shortcode: '' };
  return { kind: 'feed', shortcode: '' };
}
