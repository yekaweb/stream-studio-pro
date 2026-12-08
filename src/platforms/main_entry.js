import { createWindowBridge } from '../shared/bridge.js';
import { LruMap } from '../shared/lru_map.js';
import { createLogger } from '../shared/logger.js';
import { installPiPPlaybackShield } from '../shared/pip_shield.js';
import { resolveAdapterForHost } from './registry.js';
import { extractSunoRecordFromAudioUrl } from './adapters/suno.js';

const log = createLogger('platform-main');
const adapter = resolveAdapterForHost(window.location.hostname);

if (adapter && !window.__sspPlatformMainInitialized) {
  window.__sspPlatformMainInitialized = true;
  installPiPPlaybackShield();

  const bridge = createWindowBridge('SSP_PLATFORM_BRIDGE', 'MAIN', 'data-ssp-platform-nonce');
  const recordsById = new LruMap(350);
  let notifyTimer = null;

  function scheduleNotify() {
    if (notifyTimer) return;
    notifyTimer = setTimeout(() => {
      notifyTimer = null;
      bridge.post('PL_VAULT_UPDATED', { count: recordsById.size, platform: adapter.id });
    }, 450);
  }

  function ingestJson(obj) {
    try {
      const records = adapter.extractRecordsFromJson(obj);
      if (!Array.isArray(records) || records.length === 0) return;
      for (const rec of records) {
        if (!rec?.id || !rec.items?.length) continue;
        const prev = recordsById.get(rec.id);
        if (!prev || rec.items.length >= prev.items.length) {
          recordsById.set(rec.id, rec);
        }
      }
      scheduleNotify();
    } catch (err) {
      log.debug(`JSON extract notice on ${adapter.id}`, err);
    }
  }

  function tryParseText(text) {
    if (!text || text.length < 40) return;
    if (adapter.keywords?.length > 0 && !adapter.keywords.some((kw) => text.includes(kw))) return;
    const cleaned = text.trim().replace(/^for\s*\(;;\);\s*/, '');
    if (!cleaned.startsWith('{') && !cleaned.startsWith('[')) return;
    try {
      ingestJson(JSON.parse(cleaned));
    } catch (err) {
      log.debug(`JSON parse skipped on ${adapter.id}`, err);
    }
  }

  const scannedScripts = new WeakSet();
  function scanSsrScripts() {
    if (typeof adapter.scanPageGlobals === 'function') {
      adapter.scanPageGlobals(ingestJson);
    }
    if (!adapter.keywords?.length) return;
    for (const sc of document.querySelectorAll('script[type="application/json"], script#__NEXT_DATA__, script#__PWS_DATA__')) {
      if (scannedScripts.has(sc)) continue;
      scannedScripts.add(sc);
      if (sc.textContent && sc.textContent.length > 80) tryParseText(sc.textContent);
    }
  }

  if (adapter.apiPatterns?.length > 0) {
    try {
      const origFetch = window.fetch.bind(window);
      window.fetch = async function (...args) {
        const response = await origFetch(...args);
        try {
          const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
          if (typeof adapter.onNetworkUrl === 'function') {
            adapter.onNetworkUrl(reqUrl);
          }
          if (adapter.id === 'suno') {
            const audioRec = extractSunoRecordFromAudioUrl(reqUrl);
            if (audioRec) recordsById.set(audioRec.id, recordsById.get(audioRec.id) || audioRec);
          }
          if (adapter.apiPatterns.some((p) => reqUrl.includes(p))) {
            const ct = (response.headers?.get('content-type') || '').toLowerCase();
            if (response.ok && response.body && !response.bodyUsed && ct.includes('json')) {
              response.clone().text().then(tryParseText).catch((err) => log.debug('fetch clone skipped', err));
            }
          }
        } catch (err) {
          log.debug('fetch tap inspect skipped', err);
        }
        return response;
      };
    } catch (err) {
      log.warn(`fetch tap unavailable on ${adapter.id}`, err);
    }

    try {
      const origOpen = XMLHttpRequest.prototype.open;
      const origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        this.__sspPlUrl = typeof url === 'string' ? url : '';
        return origOpen.call(this, method, url, ...rest);
      };
      XMLHttpRequest.prototype.send = function (...args) {
        const u = this.__sspPlUrl || '';
        if (typeof adapter.onNetworkUrl === 'function') {
          adapter.onNetworkUrl(u);
        }
        if (adapter.id === 'suno') {
          const audioRec = extractSunoRecordFromAudioUrl(u);
          if (audioRec) recordsById.set(audioRec.id, recordsById.get(audioRec.id) || audioRec);
        }
        if (adapter.apiPatterns.some((p) => u.includes(p))) {
          this.addEventListener('load', () => {
            if (!this.responseType || this.responseType === 'text') tryParseText(this.responseText);
          });
        }
        return origSend.apply(this, args);
      };
    } catch (err) {
      log.warn(`XHR tap unavailable on ${adapter.id}`, err);
    }
  }

  if (adapter.id === 'suno') {
    document.addEventListener('play', (e) => {
      const target = e.target;
      if (target?.tagName === 'AUDIO') {
        const src = target.currentSrc || target.src || '';
        const audioRec = extractSunoRecordFromAudioUrl(src);
        if (audioRec && !recordsById.has(audioRec.id)) {
          recordsById.set(audioRec.id, audioRec);
          scheduleNotify();
        }
      }
    }, true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { scanSsrScripts(); setTimeout(scanSsrScripts, 1400); }, { once: true });
  } else {
    scanSsrScripts();
  }

  bridge.onMessage(async (type, payload) => {
    if (type === 'PL_CMD_RESOLVE_ITEM') {
      const itemId = payload.itemId || '';
      scanSsrScripts();
      let rec = itemId ? recordsById.get(itemId) : null;
      const needsUpgrade = rec && rec.items?.[0]?.kind === 'image' && rec.items[0].isExactOriginal === false;
      const needsMulti = Boolean(payload.preferMulti && rec && (adapter.alwaysResolveMulti || !rec.items || rec.items.length <= 1));
      if ((!rec || needsUpgrade || needsMulti || payload.forceResolve) && itemId && typeof adapter.resolveOnDemand === 'function') {
        const fresh = await adapter.resolveOnDemand(itemId);
        if (fresh?.id) {
          rec = fresh;
          recordsById.set(fresh.id, fresh);
        }
      }
      if (!rec && !itemId && recordsById.size > 0) {
        const all = Array.from(recordsById.values());
        rec = all[all.length - 1];
      }
      bridge.post('PL_MEDIA_RESOLVED', {
        requestId: payload.requestId,
        ok: Boolean(rec && (rec.items?.length > 0 || rec.redgifsSlug)),
        data: rec || null
      });
      return;
    }

    if (type === 'PL_CMD_GET_ALL') {
      scanSsrScripts();
      const all = Array.from(recordsById.values()).slice(-30).reverse();
      bridge.post('PL_MEDIA_RESOLVED', { requestId: payload.requestId, ok: all.length > 0, data: all });
    }
  });
}
