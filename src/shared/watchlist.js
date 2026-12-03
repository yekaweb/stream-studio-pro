import { sanitizeFilename } from './sanitize.js';
import { createLogger } from './logger.js';

const log = createLogger('watchlist');
export const WATCHLIST_STORAGE_KEY = 'ssp_streamer_watchlist';

export function buildWatchlistChannelUrl(platform, channel) {
  const clean = encodeURIComponent(String(channel || '').trim().replace(/^@+/, ''));
  switch (String(platform || '').toLowerCase()) {
    case 'kick': return `https://kick.com/${clean}`;
    case 'trovo': return `https://trovo.live/s/${clean}`;
    case 'chzzk': return `https://chzzk.naver.com/live/${clean}`;
    case 'youtube': return `https://www.youtube.com/@${clean}/live`;
    case 'twitch':
    default:
      return `https://www.twitch.tv/${clean}`;
  }
}

export function normalizeWatchlistItem({ platform = 'twitch', channel = '' } = {}) {
  const cleanPlat = ['twitch', 'kick', 'trovo', 'chzzk', 'youtube'].includes(String(platform).toLowerCase())
    ? String(platform).toLowerCase()
    : 'twitch';
  const cleanChannel = sanitizeFilename(String(channel || '').trim().replace(/^@+/, ''), '', 48);
  if (!cleanChannel) return null;
  return {
    id: `${cleanPlat}:${cleanChannel.toLowerCase()}`,
    platform: cleanPlat,
    channel: cleanChannel,
    url: buildWatchlistChannelUrl(cleanPlat, cleanChannel),
    isLive: false,
    title: '',
    lastChecked: 0,
    lastNotified: 0
  };
}

export async function checkChannelLiveStatus(item) {
  if (!item?.platform || !item?.channel) return { isLive: false, title: '' };
  const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined;
  try {
    if (item.platform === 'twitch') {
      const resp = await fetch(`https://www.twitch.tv/${encodeURIComponent(item.channel)}`, { signal });
      if (!resp.ok) return { isLive: false, title: '' };
      const html = await resp.text();
      const isLive = /"isLiveBroadcast"\s*:\s*true/i.test(html);
      const titleMatch = html.match(/"description"\s*:\s*"([^"]{1,90})"/i);
      return { isLive, title: titleMatch?.[1] || '' };
    }
    if (item.platform === 'kick') {
      const resp = await fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(item.channel)}`, { signal });
      if (!resp.ok) return { isLive: false, title: '' };
      const json = await resp.json();
      return {
        isLive: Boolean(json?.livestream?.is_live),
        title: String(json?.livestream?.session_title || '').slice(0, 90)
      };
    }
    if (item.platform === 'chzzk') {
      const resp = await fetch(`https://api.chzzk.naver.com/service/v2/channels/${encodeURIComponent(item.channel)}/live-detail`, { signal });
      if (!resp.ok) return { isLive: false, title: '' };
      const json = await resp.json();
      const content = json?.content;
      return {
        isLive: content?.status === 'OPEN',
        title: String(content?.liveTitle || '').slice(0, 90)
      };
    }
    if (item.platform === 'trovo') {
      const resp = await fetch(`https://trovo.live/s/${encodeURIComponent(item.channel)}`, { signal });
      if (!resp.ok) return { isLive: false, title: '' };
      const html = await resp.text();
      return { isLive: /"isLive"\s*:\s*true/i.test(html), title: '' };
    }
    if (item.platform === 'youtube') {
      const resp = await fetch(`https://www.youtube.com/@${encodeURIComponent(item.channel)}/live`, { signal });
      if (!resp.ok) return { isLive: false, title: '' };
      const html = await resp.text();
      const isLive = /"isLive"\s*:\s*true/i.test(html) && /"isLiveContent"\s*:\s*true/i.test(html);
      const titleMatch = html.match(/<title>([^<]{1,90})<\/title>/i);
      return { isLive, title: (titleMatch?.[1] || '').replace(/\s*-\s*YouTube$/i, '') };
    }
  } catch (err) {
    log.debug(`Watchlist poll skipped for ${item.id}`, err);
  }
  return { isLive: false, title: '' };
}
