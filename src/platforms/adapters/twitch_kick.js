export const twitchAdapter = {
  id: 'twitch',
  code: 'TW',
  name: 'Twitch',
  folderName: 'Twitch',
  hosts: ['twitch.tv'],
  apiPatterns: ['gql.twitch.tv'],
  keywords: ['videoQualities', 'playbackAccessToken'],
  cardSelector: '',
  extractRecordsFromJson: () => [],

  parseRoute(pathname) {
    const segs = pathname.split('/').filter(Boolean);
    if (segs.length === 0 || ['directory', 'downloads', 'settings', 'subscriptions'].includes(segs[0].toLowerCase())) {
      return { kind: 'feed', username: '', itemId: '' };
    }
    if (segs[0] === 'videos' && segs[1]) {
      return { kind: 'live', username: `vod_${segs[1]}`, itemId: segs[1] };
    }
    if (segs[1] === 'clip' && segs[2]) {
      return { kind: 'live', username: segs[0], itemId: segs[2] };
    }
    return { kind: 'live', username: segs[0], itemId: '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: () => 'twitch_channel',
  extractDomFallback: () => null
};

export const kickAdapter = {
  id: 'kick',
  code: 'KK',
  name: 'Kick',
  folderName: 'Kick',
  hosts: ['kick.com'],
  apiPatterns: ['/api/v2/channels/', '/api/v1/'],
  keywords: ['playback_url', 'livestream'],
  cardSelector: '',
  extractRecordsFromJson: () => [],

  parseRoute(pathname) {
    const segs = pathname.split('/').filter(Boolean);
    if (segs.length === 0 || ['browse', 'categories', 'following', 'transactions'].includes(segs[0].toLowerCase())) {
      return { kind: 'feed', username: '', itemId: '' };
    }
    return { kind: 'live', username: segs[0], itemId: segs[2] || '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: () => 'kick_channel',
  extractDomFallback: () => null
};
