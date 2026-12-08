import { xAdapter } from './adapters/x.js';
import { threadsAdapter } from './adapters/threads.js';
import { redditAdapter } from './adapters/reddit.js';
import { pinterestAdapter } from './adapters/pinterest.js';
import { twitchAdapter, kickAdapter } from './adapters/twitch_kick.js';
import { aparatAdapter } from './adapters/aparat.js';
import { telegramAdapter } from './adapters/telegram.js';
import { rubikaAdapter, baleAdapter, eitaaAdapter } from './adapters/rubika_bale.js';
import { tinderAdapter, badooAdapter } from './adapters/dating.js';
import { trovoAdapter, bigoAdapter, rumbleAdapter, soopAdapter, chzzkAdapter } from './adapters/gaming_live.js';
import { discordAdapter, steamAdapter } from './adapters/discord_steam.js';
import { youtubeAdapter } from './adapters/youtube.js';
import { sunoAdapter } from './adapters/suno.js';

export const ALL_PLATFORM_ADAPTERS = [
  xAdapter,
  threadsAdapter,
  redditAdapter,
  pinterestAdapter,
  twitchAdapter,
  kickAdapter,
  aparatAdapter,
  telegramAdapter,
  rubikaAdapter,
  baleAdapter,
  eitaaAdapter,
  tinderAdapter,
  badooAdapter,
  trovoAdapter,
  bigoAdapter,
  rumbleAdapter,
  soopAdapter,
  chzzkAdapter,
  discordAdapter,
  steamAdapter,
  youtubeAdapter,
  sunoAdapter
];

export function resolveAdapterForHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^www\./, '');
  if (!host) return null;
  for (const adapter of ALL_PLATFORM_ADAPTERS) {
    if (adapter.hosts.some((h) => host === h || host.endsWith(`.${h}`))) {
      return adapter;
    }
  }
  return null;
}
