import { createWindowBridge } from '../shared/bridge.js';
import { createLogger } from '../shared/logger.js';
import { installPiPPlaybackShield } from '../shared/pip_shield.js';
import { createTikTokVault } from './vault.js';

const log = createLogger('tiktok-main');

if (!window.__sspTikTokMainInitialized) {
  window.__sspTikTokMainInitialized = true;
  installPiPPlaybackShield();

  const bridge = createWindowBridge('SSP_TIKTOK_BRIDGE', 'MAIN', 'data-ssp-tiktok-nonce');

  let notifyTimer = null;
  const vault = createTikTokVault(() => {
    if (notifyTimer) return;
    notifyTimer = setTimeout(() => {
      notifyTimer = null;
      bridge.post('TT_VAULT_UPDATED', {
        itemCount: vault.itemsById.size,
        storyCount: vault.storiesByUser.size
      });
    }, 450);
  });

  const scannedScripts = new WeakSet();
  function scanSsrState() {
    const selectors = [
      '#__UNIVERSAL_DATA_FOR_REHYDRATION__',
      '#SIGI_STATE',
      'script[type="application/json"]'
    ];
    for (const sel of selectors) {
      for (const sc of document.querySelectorAll(sel)) {
        if (scannedScripts.has(sc)) continue;
        scannedScripts.add(sc);
        if (sc.textContent && sc.textContent.length > 80) {
          vault.tryParseAndScanText(sc.textContent);
        }
      }
    }
  }

  async function resolveItemOnDemand(itemId, itemUrl = '') {
    if (itemId && vault.itemsById.has(itemId)) return vault.itemsById.get(itemId);
    scanSsrState();
    if (itemId && vault.itemsById.has(itemId)) return vault.itemsById.get(itemId);

    if (itemId && /^\d{6,}$/.test(itemId)) {
      try {
        const resp = await fetch(`https://www.tiktok.com/api/item/detail/?itemId=${encodeURIComponent(itemId)}`, {
          method: 'GET',
          credentials: 'include'
        });
        if (resp.ok) {
          const text = await resp.text();
          vault.tryParseAndScanText(text);
          if (vault.itemsById.has(itemId)) return vault.itemsById.get(itemId);
        }
      } catch (err) {
        log.debug('TikTok item detail fallback skipped', err);
      }
      if (itemUrl && itemUrl.startsWith('https://www.tiktok.com/')) {
        try {
          const res = await fetch(itemUrl, { credentials: 'include' });
          if (res.ok) {
            const html = await res.text();
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const uni = doc.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
            if (uni?.textContent) vault.tryParseAndScanText(uni.textContent);
            if (vault.itemsById.has(itemId)) return vault.itemsById.get(itemId);
          }
        } catch (err) {
          log.debug('TikTok HTML page fallback skipped', err);
        }
      }
    }
    return null;
  }

  // Passive fetch tap for TikTok feed / profile / search / detail APIs
  try {
    const origFetch = window.fetch.bind(window);
    window.fetch = async function (...args) {
      const response = await origFetch(...args);
      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        if (['/api/recommend/', '/api/post/', '/api/item/', '/api/following/', '/api/explore/', '/api/search/', '/api/related/', '/api/favorite/', '/api/story/'].some((p) => reqUrl.includes(p))) {
          const ct = (response.headers?.get('content-type') || '').toLowerCase();
          if (response.ok && response.body && !response.bodyUsed && ct.includes('json')) {
            response.clone().text().then(vault.tryParseAndScanText).catch((err) => log.debug('TikTok fetch clone skipped', err));
          }
        }
      } catch (err) {
        log.debug('TikTok fetch inspection skipped', err);
      }
      return response;
    };
  } catch (err) {
    log.warn('TikTok fetch tap unavailable', err);
  }

  // Passive XHR tap
  try {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__sspTtUrl = typeof url === 'string' ? url : '';
      return origOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      const u = this.__sspTtUrl || '';
      if (u.includes('/api/')) {
        this.addEventListener('load', () => {
          if (!this.responseType || this.responseType === 'text') vault.tryParseAndScanText(this.responseText);
        });
      }
      return origSend.apply(this, args);
    };
  } catch (err) {
    log.warn('TikTok XHR tap unavailable', err);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { scanSsrState(); setTimeout(scanSsrState, 1400); }, { once: true });
  } else {
    scanSsrState();
  }

  bridge.onMessage(async (type, payload) => {
    if (type === 'TT_CMD_RESCAN_SSR') { scanSsrState(); return; }
    if (type === 'TT_CMD_RESOLVE_ITEM') {
      const rec = await resolveItemOnDemand(payload.itemId || '', payload.itemUrl || '');
      bridge.post('TT_MEDIA_RESOLVED', { requestId: payload.requestId, ok: Boolean(rec), data: rec || null });
      return;
    }
    if (type === 'TT_CMD_RESOLVE_STORY') {
      scanSsrState();
      const user = String(payload.username || '').toLowerCase().replace(/^@+/, '');
      const pack = user ? vault.storiesByUser.get(user) : null;
      bridge.post('TT_MEDIA_RESOLVED', { requestId: payload.requestId, ok: Boolean(pack?.items?.length), data: pack || null });
      return;
    }
    if (type === 'TT_CMD_FIND_LATEST') {
      scanSsrState();
      const all = Array.from(vault.itemsById.values());
      const matched = payload.username
        ? all.reverse().find((x) => x.username.toLowerCase() === String(payload.username).toLowerCase())
        : all[all.length - 1];
      bridge.post('TT_MEDIA_RESOLVED', { requestId: payload.requestId, ok: Boolean(matched), data: matched || null });
    }
  });
}
