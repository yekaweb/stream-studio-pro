import { createWindowBridge } from '../shared/bridge.js';
import { createLogger } from '../shared/logger.js';
import { shortcodeToMediaId, normalizePostNode } from './media_extractor.js';
import { createMediaVault } from './vault.js';

const log = createLogger('social-main');

if (!window.__sspSocialMainInitialized) {
  window.__sspSocialMainInitialized = true;

  const IG_APP_ID = '936619743392459';
  const bridge = createWindowBridge('SSP_SOCIAL_BRIDGE', 'MAIN', 'data-ssp-social-nonce');

  let notifyTimer = null;
  const vault = createMediaVault(() => {
    if (notifyTimer) return;
    notifyTimer = setTimeout(() => {
      notifyTimer = null;
      bridge.post('IG_VAULT_UPDATED', {
        postCount: vault.postsByShortcode.size,
        storyTrayCount: vault.storiesByUser.size + vault.storiesByHighlight.size
      });
    }, 450);
  });

  function getCsrfToken() {
    const m = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  const scannedScripts = new WeakSet();
  function scanSsrScripts() {
    try {
      for (const sc of document.querySelectorAll('script[type="application/json"]')) {
        if (scannedScripts.has(sc)) continue;
        scannedScripts.add(sc);
        if (sc.textContent && sc.textContent.length > 100) vault.tryParseAndScanText(sc.textContent);
      }
    } catch (err) {
      log.debug('SSR script scan error', err);
    }
  }

  async function apiFetchJson(url) {
    const headers = { 'X-IG-App-ID': IG_APP_ID, 'X-Requested-With': 'XMLHttpRequest', Accept: '*/*' };
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRFToken'] = csrf;
    const resp = await fetch(url, { method: 'GET', credentials: 'include', headers });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const text = await resp.text();
    return JSON.parse(text.replace(/^for\s*\(;;\);\s*/, ''));
  }

  async function resolvePostOnDemand(shortcode, mediaIdHint = '') {
    if (shortcode && vault.postsByShortcode.has(shortcode)) return vault.postsByShortcode.get(shortcode);
    if (mediaIdHint && vault.postsByPk.has(mediaIdHint)) return vault.postsByPk.get(mediaIdHint);

    scanSsrScripts();
    if (shortcode && vault.postsByShortcode.has(shortcode)) return vault.postsByShortcode.get(shortcode);

    const mediaId = mediaIdHint || shortcodeToMediaId(shortcode);
    if (mediaId) {
      try {
        const json = await apiFetchJson(`https://www.instagram.com/api/v1/media/${mediaId}/info/`);
        vault.scanJsonTree(json);
        if (shortcode && vault.postsByShortcode.has(shortcode)) return vault.postsByShortcode.get(shortcode);
        if (vault.postsByPk.has(mediaId)) return vault.postsByPk.get(mediaId);
        if (Array.isArray(json?.items) && json.items[0]) {
          const rec = normalizePostNode(json.items[0]);
          if (rec) { vault.storePostRecord(rec); return rec; }
        }
      } catch (err) {
        log.debug('media info fallback skipped', err);
      }
    }

    if (shortcode) {
      try {
        const json = await apiFetchJson(`https://www.instagram.com/p/${encodeURIComponent(shortcode)}/?__a=1&__d=dis`);
        vault.scanJsonTree(json);
        if (vault.postsByShortcode.has(shortcode)) return vault.postsByShortcode.get(shortcode);
      } catch (err) {
        log.debug('shortcode json fallback skipped', err);
      }
    }
    return null;
  }

  async function resolveStoryOnDemand({ username = '', storyId = '', highlightId = '' }) {
    scanSsrScripts();
    if (highlightId && vault.storiesByHighlight.has(highlightId)) {
      return { tray: vault.storiesByHighlight.get(highlightId), activeStoryId: storyId };
    }
    if (storyId && vault.storyItemByPk.has(storyId)) {
      const ref = vault.storyItemByPk.get(storyId);
      const tray = ref.trayType === 'highlight' ? vault.storiesByHighlight.get(ref.trayKey) : vault.storiesByUser.get(ref.trayKey);
      if (tray) return { tray, activeStoryId: storyId };
    }
    const cleanUser = username.toLowerCase().trim();
    if (cleanUser && vault.storiesByUser.has(cleanUser)) {
      return { tray: vault.storiesByUser.get(cleanUser), activeStoryId: storyId };
    }

    if (highlightId) {
      try {
        const json = await apiFetchJson(`https://www.instagram.com/api/v1/feed/reels_media/?reel_ids=highlight:${encodeURIComponent(highlightId)}`);
        vault.scanJsonTree(json);
        if (vault.storiesByHighlight.has(highlightId)) return { tray: vault.storiesByHighlight.get(highlightId), activeStoryId: storyId };
      } catch (err) {
        log.debug('highlight fallback skipped', err);
      }
    }

    if (cleanUser) {
      try {
        let uid = vault.userIdsByUsername.get(cleanUser) || '';
        if (!uid) {
          const prof = await apiFetchJson(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(cleanUser)}`);
          uid = String(prof?.data?.user?.id || '').split('_')[0];
          if (uid) vault.userIdsByUsername.set(cleanUser, uid);
        }
        if (uid) {
          const json = await apiFetchJson(`https://www.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(uid)}`);
          vault.scanJsonTree(json);
          if (vault.storiesByUser.has(cleanUser)) return { tray: vault.storiesByUser.get(cleanUser), activeStoryId: storyId };
          const trayNode = Array.isArray(json?.reels_media) ? json.reels_media[0] : json?.reels?.[uid];
          if (trayNode) {
            vault.storeStoryTray(trayNode);
            if (vault.storiesByUser.has(cleanUser)) return { tray: vault.storiesByUser.get(cleanUser), activeStoryId: storyId };
          }
        }
      } catch (err) {
        log.debug('story user fallback skipped', err);
      }
    }
    return null;
  }

  // Passive fetch tap
  try {
    const origFetch = window.fetch.bind(window);
    window.fetch = async function (...args) {
      const response = await origFetch(...args);
      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        if (['/graphql', '/api/v1/', '__a=1', 'reels_media', '/media/', '/clips/'].some((p) => reqUrl.includes(p))) {
          const ct = (response.headers?.get('content-type') || '').toLowerCase();
          if (response.ok && response.body && !response.bodyUsed && ct.includes('json')) {
            response.clone().text().then(vault.tryParseAndScanText).catch((err) => log.debug('fetch clone skipped', err));
          }
        }
      } catch (err) {
        log.debug('fetch tap inspection skipped', err);
      }
      return response;
    };
  } catch (err) {
    log.warn('fetch tap unavailable', err);
  }

  // Passive XHR tap
  try {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__sspUrl = typeof url === 'string' ? url : '';
      return origOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      const u = this.__sspUrl || '';
      if (['/graphql', '/api/v1/', '__a=1', 'reels_media'].some((p) => u.includes(p))) {
        this.addEventListener('load', () => {
          if (!this.responseType || this.responseType === 'text') vault.tryParseAndScanText(this.responseText);
        });
      }
      return origSend.apply(this, args);
    };
  } catch (err) {
    log.warn('XHR tap unavailable', err);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { scanSsrScripts(); setTimeout(scanSsrScripts, 1500); }, { once: true });
  } else {
    scanSsrScripts();
  }

  bridge.onMessage(async (type, payload) => {
    if (type === 'IG_CMD_RESCAN_SSR') { scanSsrScripts(); return; }
    if (type === 'IG_CMD_RESOLVE_POST') {
      try {
        const rec = await resolvePostOnDemand(payload.shortcode || '', payload.mediaId || '');
        bridge.post('IG_MEDIA_RESOLVED', { requestId: payload.requestId, ok: Boolean(rec), data: rec || null });
      } catch (err) {
        bridge.post('IG_MEDIA_RESOLVED', { requestId: payload.requestId, ok: false, data: null, error: err?.message });
      }
      return;
    }
    if (type === 'IG_CMD_RESOLVE_STORY') {
      try {
        const res = await resolveStoryOnDemand(payload);
        bridge.post('IG_MEDIA_RESOLVED', { requestId: payload.requestId, ok: Boolean(res?.tray), data: res || null });
      } catch (err) {
        bridge.post('IG_MEDIA_RESOLVED', { requestId: payload.requestId, ok: false, data: null, error: err?.message });
      }
    }
  });
}
