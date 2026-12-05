/* Built by Stream Studio Pro esbuild pipeline (do not edit bundle directly; edit src/) */
(() => {
  // src/shared/logger.js
  var LOG_RING = [];
  var MAX_RING = 120;
  function record(level, scope, message, detail) {
    const entry = {
      ts: Date.now(),
      level,
      scope,
      message: String(message || ""),
      detail: detail instanceof Error ? detail.message : detail
    };
    LOG_RING.push(entry);
    if (LOG_RING.length > MAX_RING) LOG_RING.shift();
    return entry;
  }
  function createLogger(scope) {
    return {
      debug(message, detail) {
        record("debug", scope, message, detail);
      },
      info(message, detail) {
        record("info", scope, message, detail);
      },
      warn(message, detail) {
        record("warn", scope, message, detail);
        if (typeof console !== "undefined" && typeof console.warn === "function") {
          console.warn(`[StreamStudio:${scope}] ${message}`, detail ?? "");
        }
      },
      error(message, detail) {
        record("error", scope, message, detail);
        if (typeof console !== "undefined" && typeof console.error === "function") {
          console.error(`[StreamStudio:${scope}] ${message}`, detail ?? "");
        }
      }
    };
  }

  // src/shared/bridge.js
  var log = createLogger("bridge");
  function generateNonce() {
    const bytes = new Uint8Array(16);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  function getOrCreatePageNonce(attrName = "data-ssp-nonce") {
    const root = document.documentElement;
    if (!root) return generateNonce();
    const existing = root.getAttribute(attrName);
    if (existing && existing.length >= 16) return existing;
    const fresh = generateNonce();
    root.setAttribute(attrName, fresh);
    return fresh;
  }
  function createWindowBridge(channel, side, attrName = "data-ssp-nonce") {
    const nonce = getOrCreatePageNonce(attrName);
    const origin = window.location && window.location.origin && window.location.origin !== "null" ? window.location.origin : "*";
    function post(type, payload = {}) {
      try {
        window.postMessage({ channel, from: side, nonce, type, payload }, origin);
      } catch (err) {
        log.warn(`postMessage failed on ${channel}`, err);
      }
    }
    function onMessage(handler) {
      const listener = (ev) => {
        if (ev.source !== window) return;
        if (origin !== "*" && ev.origin !== origin) return;
        const msg = ev.data;
        if (!msg || msg.channel !== channel || msg.from === side) return;
        if (msg.nonce !== nonce) return;
        handler(msg.type, msg.payload || {});
      };
      window.addEventListener("message", listener);
      return () => window.removeEventListener("message", listener);
    }
    return { post, onMessage, nonce };
  }

  // src/shared/pip_shield.js
  function extractMediaRouteKey(urlString) {
    if (!urlString) return null;
    try {
      const u = new URL(urlString, "https://localhost");
      const host = u.hostname.toLowerCase();
      const path = u.pathname;
      if (host.includes("instagram.com")) {
        const mediaMatch = path.match(/^\/(?:[^/]+\/)?(?:p|reel|reels)\/([A-Za-z0-9_-]+)/);
        if (mediaMatch) return `ig:media:${mediaMatch[1]}`;
        const storyMatch = path.match(/^\/stories\/([^/]+)\/(\d+)/);
        if (storyMatch) return `ig:story:${storyMatch[1]}:${storyMatch[2]}`;
        return null;
      }
      if (host.includes("tiktok.com")) {
        const videoMatch = path.match(/^\/@[^/]+\/(video|photo)\/(\d+)/);
        if (videoMatch) return `tt:${videoMatch[1]}:${videoMatch[2]}`;
        const shortMatch = path.match(/^\/t\/([A-Za-z0-9]+)/);
        if (shortMatch) return `tt:short:${shortMatch[1]}`;
        return null;
      }
      if (host.includes("youtube.com")) {
        const v = u.searchParams.get("v");
        if (path === "/watch" && v) return `yt:watch:${v}`;
        const shortsMatch = path.match(/^\/shorts\/([A-Za-z0-9_-]+)/);
        if (shortsMatch) return `yt:shorts:${shortsMatch[1]}`;
        return null;
      }
      if (host === "x.com" || host.endsWith(".x.com") || host.includes("twitter.com")) {
        const statusMatch = path.match(/^\/[^/]+\/status\/(\d+)/);
        if (statusMatch) return `x:status:${statusMatch[1]}`;
        return null;
      }
      if (host.includes("reddit.com")) {
        const redditMatch = path.match(/^\/r\/[^/]+\/comments\/([A-Za-z0-9]+)/);
        if (redditMatch) return `reddit:post:${redditMatch[1]}`;
        return null;
      }
    } catch (_) {
      return null;
    }
    return null;
  }
  function installPiPPlaybackShield() {
    if (typeof window === "undefined" || typeof HTMLMediaElement === "undefined") return;
    if (window.__sspPipShieldInstalled) return;
    window.__sspPipShieldInstalled = true;
    let pipMediaKey = null;
    let isExitingPiP = false;
    const origPause = HTMLMediaElement.prototype.pause;
    const origPlay = HTMLMediaElement.prototype.play;
    const setPipMediaKey = (key) => {
      pipMediaKey = key || null;
      try {
        if (pipMediaKey) {
          document.documentElement.dataset.sspPipMediaKey = pipMediaKey;
        } else {
          delete document.documentElement.dataset.sspPipMediaKey;
        }
      } catch (_) {
      }
    };
    const checkRouteTransition = () => {
      const pipEl = document.pictureInPictureElement;
      if (!pipEl) {
        if (pipMediaKey) setPipMediaKey(null);
        return;
      }
      if (isExitingPiP) return;
      const nextKey = extractMediaRouteKey(window.location.href);
      if (nextKey && pipMediaKey && nextKey !== pipMediaKey) {
        isExitingPiP = true;
        setPipMediaKey(null);
        document.exitPictureInPicture?.().catch(() => {
        }).finally(() => {
          isExitingPiP = false;
        });
      }
    };
    document.addEventListener("enterpictureinpicture", () => {
      isExitingPiP = false;
      setPipMediaKey(extractMediaRouteKey(window.location.href));
    }, true);
    document.addEventListener("leavepictureinpicture", () => {
      isExitingPiP = false;
      setPipMediaKey(null);
    }, true);
    const origPushState = window.history.pushState;
    window.history.pushState = function(...args) {
      const res = origPushState.apply(this, args);
      checkRouteTransition();
      return res;
    };
    const origReplaceState = window.history.replaceState;
    window.history.replaceState = function(...args) {
      const res = origReplaceState.apply(this, args);
      checkRouteTransition();
      return res;
    };
    window.addEventListener("popstate", checkRouteTransition);
    window.addEventListener("hashchange", checkRouteTransition);
    HTMLMediaElement.prototype.pause = function(...args) {
      try {
        if (document.pictureInPictureElement === this && this.dataset?.sspAllowPause !== "1") {
          return void 0;
        }
      } catch (_) {
      }
      return origPause.apply(this, args);
    };
    HTMLMediaElement.prototype.play = function(...args) {
      try {
        const pipEl = document.pictureInPictureElement;
        if (pipEl && !isExitingPiP && this !== pipEl && this.tagName === "VIDEO") {
          return Promise.resolve();
        }
      } catch (_) {
      }
      return origPlay.apply(this, args);
    };
    const pauseDuplicateVideo = (e) => {
      const target = e.target;
      const pipEl = document.pictureInPictureElement;
      if (!pipEl || isExitingPiP || !target || target === pipEl || target.tagName !== "VIDEO") return;
      target.dataset.sspAllowPause = "1";
      origPause.call(target);
      delete target.dataset.sspAllowPause;
    };
    document.addEventListener("play", pauseDuplicateVideo, true);
    document.addEventListener("playing", pauseDuplicateVideo, true);
    const mutedDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "muted");
    if (mutedDesc?.set && mutedDesc?.get) {
      Object.defineProperty(HTMLMediaElement.prototype, "muted", {
        configurable: true,
        enumerable: mutedDesc.enumerable,
        get() {
          return mutedDesc.get.call(this);
        },
        set(val) {
          if (val === true && document.pictureInPictureElement === this && this.dataset?.sspAllowMute !== "1") {
            return;
          }
          mutedDesc.set.call(this, val);
        }
      });
    }
    const rateDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "playbackRate");
    if (rateDesc?.set && rateDesc?.get) {
      Object.defineProperty(HTMLMediaElement.prototype, "playbackRate", {
        configurable: true,
        enumerable: rateDesc.enumerable,
        get() {
          return rateDesc.get.call(this);
        },
        set(val) {
          if (Number(val) === 0 && document.pictureInPictureElement === this && this.dataset?.sspAllowPause !== "1") {
            return;
          }
          rateDesc.set.call(this, val);
        }
      });
    }
  }

  // src/shared/lru_map.js
  var LruMap = class {
    constructor(maxSize = 300) {
      this.maxSize = Math.max(1, Number(maxSize) || 300);
      this._map = /* @__PURE__ */ new Map();
    }
    get size() {
      return this._map.size;
    }
    has(key) {
      return this._map.has(key);
    }
    get(key) {
      if (!this._map.has(key)) return void 0;
      const val = this._map.get(key);
      this._map.delete(key);
      this._map.set(key, val);
      return val;
    }
    set(key, value) {
      if (this._map.has(key)) {
        this._map.delete(key);
      }
      this._map.set(key, value);
      while (this._map.size > this.maxSize) {
        const oldestKey = this._map.keys().next().value;
        this._map.delete(oldestKey);
      }
      return this;
    }
    delete(key) {
      return this._map.delete(key);
    }
    values() {
      return this._map.values();
    }
    entries() {
      return this._map.entries();
    }
    clear() {
      this._map.clear();
    }
  };

  // src/tiktok/media_extractor.js
  function firstHttpUrl(val) {
    if (typeof val === "string" && val.startsWith("http")) return val;
    if (Array.isArray(val)) {
      const found = val.find((u) => typeof u === "string" && u.startsWith("http"));
      if (found) return found;
    }
    if (val && typeof val === "object") {
      return firstHttpUrl(val.urlList || val.UrlList || val.url_list || val.url);
    }
    return "";
  }
  function pickBestTikTokVideoUrl(video) {
    if (!video || typeof video !== "object") return null;
    const width = Number(video.width) || 0;
    const height = Number(video.height) || 0;
    if (Array.isArray(video.bitrateInfo) && video.bitrateInfo.length > 0) {
      const ranked = video.bitrateInfo.map((entry) => ({
        bitrate: Number(entry?.Bitrate || entry?.bitrate || 0),
        url: firstHttpUrl(entry?.PlayAddr || entry?.playAddr)
      })).filter((x) => Boolean(x.url)).sort((a, b) => b.bitrate - a.bitrate);
      if (ranked[0]) {
        return { url: ranked[0].url, width, height };
      }
    }
    const direct = firstHttpUrl(video.playAddr) || firstHttpUrl(video.downloadAddr) || firstHttpUrl(video.PlayAddrStruct);
    if (direct) return { url: direct, width, height };
    return null;
  }
  function normalizeTikTokItem(node) {
    if (!node || typeof node !== "object") return null;
    const id = String(node.id || node.aweme_id || "").trim();
    if (!id || !/^\d{6,}$/.test(id)) return null;
    const authorObj = typeof node.author === "object" && node.author ? node.author : {};
    const username = String(
      authorObj.uniqueId || authorObj.unique_id || node.authorUniqueId || (typeof node.author === "string" ? node.author : "") || "tiktok_user"
    ).trim().replace(/^@+/, "");
    const createTime = Number(node.createTime || node.create_time || 0) || 0;
    const caption = String(node.desc || "").slice(0, 140);
    const isStory = Boolean(node.isStory || node.is_story || node.storyInfo || node.story_info);
    const imageList = node.imagePost?.images || node.image_post_info?.images;
    if (Array.isArray(imageList) && imageList.length > 0) {
      const items = imageList.map((img, idx) => {
        const url = firstHttpUrl(img?.imageURL) || firstHttpUrl(img?.display_image) || firstHttpUrl(img?.thumbnail);
        if (!url) return null;
        return {
          index: idx,
          pk: `${id}_${idx + 1}`,
          kind: "image",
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
          postType: isStory ? "story" : items.length > 1 ? "slideshow" : "photo",
          caption,
          takenAt: createTime,
          audioUrl: firstHttpUrl(node.music?.playUrl) || "",
          items
        };
      }
    }
    const vid = pickBestTikTokVideoUrl(node.video);
    if (!vid) return null;
    const thumb = firstHttpUrl(node.video?.originCover) || firstHttpUrl(node.video?.cover) || firstHttpUrl(node.video?.dynamicCover) || "";
    return {
      id,
      username,
      postType: isStory ? "story" : "video",
      caption,
      takenAt: createTime,
      audioUrl: firstHttpUrl(node.music?.playUrl) || "",
      items: [{
        index: 0,
        pk: id,
        kind: "video",
        url: vid.url,
        thumb,
        width: vid.width,
        height: vid.height,
        takenAt: createTime
      }]
    };
  }

  // src/tiktok/vault.js
  var log2 = createLogger("tiktok-vault");
  function createTikTokVault(onUpdate) {
    const itemsById = new LruMap(350);
    const storiesByUser = new LruMap(100);
    function storeItem(record2) {
      if (!record2 || !record2.id || !record2.items?.length) return;
      const prev = itemsById.get(record2.id);
      const useIncoming = !prev || record2.items.length >= prev.items.length;
      const merged = useIncoming ? record2 : prev;
      itemsById.set(record2.id, merged);
      if (merged.postType === "story" && merged.username) {
        const key = merged.username.toLowerCase();
        const existingPack = storiesByUser.get(key) || { username: merged.username, items: [] };
        const byPk = new Map(existingPack.items.map((x) => [x.pk, x]));
        merged.items.forEach((it) => byPk.set(it.pk, it));
        const allItems = Array.from(byPk.values()).map((it, i) => ({ ...it, index: i }));
        storiesByUser.set(key, { username: merged.username, items: allItems });
      }
      onUpdate?.();
    }
    function scanJsonTree(obj, depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
      if (!obj || typeof obj !== "object" || depth > 20 || seen.has(obj)) return;
      seen.add(obj);
      if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) scanJsonTree(obj[i], depth + 1, seen);
        return;
      }
      if ((obj.id || obj.aweme_id) && (obj.video || obj.imagePost || obj.image_post_info)) {
        const rec = normalizeTikTokItem(obj);
        if (rec) storeItem(rec);
      }
      for (const k of Object.keys(obj)) {
        const val = obj[k];
        if (val && typeof val === "object") scanJsonTree(val, depth + 1, seen);
      }
    }
    function tryParseAndScanText(text) {
      if (!text || text.length < 60) return;
      if (!["playAddr", "downloadAddr", "bitrateInfo", "imagePost", "image_post_info", "itemList", "itemInfo"].some((kw) => text.includes(kw))) {
        return;
      }
      const trimmed = text.trim();
      if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return;
      try {
        scanJsonTree(JSON.parse(trimmed));
      } catch (err) {
        log2.debug("TikTok JSON parse skipped", err);
      }
    }
    return {
      itemsById,
      storiesByUser,
      storeItem,
      scanJsonTree,
      tryParseAndScanText
    };
  }

  // src/tiktok/main_entry.js
  var log3 = createLogger("tiktok-main");
  if (!window.__sspTikTokMainInitialized) {
    let scanSsrState = function() {
      const selectors = [
        "#__UNIVERSAL_DATA_FOR_REHYDRATION__",
        "#SIGI_STATE",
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
    };
    window.__sspTikTokMainInitialized = true;
    installPiPPlaybackShield();
    const bridge = createWindowBridge("SSP_TIKTOK_BRIDGE", "MAIN", "data-ssp-tiktok-nonce");
    let notifyTimer = null;
    const vault = createTikTokVault(() => {
      if (notifyTimer) return;
      notifyTimer = setTimeout(() => {
        notifyTimer = null;
        bridge.post("TT_VAULT_UPDATED", {
          itemCount: vault.itemsById.size,
          storyCount: vault.storiesByUser.size
        });
      }, 450);
    });
    const scannedScripts = /* @__PURE__ */ new WeakSet();
    async function resolveItemOnDemand(itemId, itemUrl = "") {
      if (itemId && vault.itemsById.has(itemId)) return vault.itemsById.get(itemId);
      scanSsrState();
      if (itemId && vault.itemsById.has(itemId)) return vault.itemsById.get(itemId);
      if (itemId && /^\d{6,}$/.test(itemId)) {
        try {
          const resp = await fetch(`https://www.tiktok.com/api/item/detail/?itemId=${encodeURIComponent(itemId)}`, {
            method: "GET",
            credentials: "include"
          });
          if (resp.ok) {
            const text = await resp.text();
            vault.tryParseAndScanText(text);
            if (vault.itemsById.has(itemId)) return vault.itemsById.get(itemId);
          }
        } catch (err) {
          log3.debug("TikTok item detail fallback skipped", err);
        }
        if (itemUrl && itemUrl.startsWith("https://www.tiktok.com/")) {
          try {
            const res = await fetch(itemUrl, { credentials: "include" });
            if (res.ok) {
              const html = await res.text();
              const doc = new DOMParser().parseFromString(html, "text/html");
              const uni = doc.getElementById("__UNIVERSAL_DATA_FOR_REHYDRATION__");
              if (uni?.textContent) vault.tryParseAndScanText(uni.textContent);
              if (vault.itemsById.has(itemId)) return vault.itemsById.get(itemId);
            }
          } catch (err) {
            log3.debug("TikTok HTML page fallback skipped", err);
          }
        }
      }
      return null;
    }
    try {
      const origFetch = window.fetch.bind(window);
      window.fetch = async function(...args) {
        const response = await origFetch(...args);
        try {
          const reqUrl = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
          if (["/api/recommend/", "/api/post/", "/api/item/", "/api/following/", "/api/explore/", "/api/search/", "/api/related/", "/api/favorite/", "/api/story/"].some((p) => reqUrl.includes(p))) {
            const ct = (response.headers?.get("content-type") || "").toLowerCase();
            if (response.ok && response.body && !response.bodyUsed && ct.includes("json")) {
              response.clone().text().then(vault.tryParseAndScanText).catch((err) => log3.debug("TikTok fetch clone skipped", err));
            }
          }
        } catch (err) {
          log3.debug("TikTok fetch inspection skipped", err);
        }
        return response;
      };
    } catch (err) {
      log3.warn("TikTok fetch tap unavailable", err);
    }
    try {
      const origOpen = XMLHttpRequest.prototype.open;
      const origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function(method, url, ...rest) {
        this.__sspTtUrl = typeof url === "string" ? url : "";
        return origOpen.call(this, method, url, ...rest);
      };
      XMLHttpRequest.prototype.send = function(...args) {
        const u = this.__sspTtUrl || "";
        if (u.includes("/api/")) {
          this.addEventListener("load", () => {
            if (!this.responseType || this.responseType === "text") vault.tryParseAndScanText(this.responseText);
          });
        }
        return origSend.apply(this, args);
      };
    } catch (err) {
      log3.warn("TikTok XHR tap unavailable", err);
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        scanSsrState();
        setTimeout(scanSsrState, 1400);
      }, { once: true });
    } else {
      scanSsrState();
    }
    bridge.onMessage(async (type, payload) => {
      if (type === "TT_CMD_RESCAN_SSR") {
        scanSsrState();
        return;
      }
      if (type === "TT_CMD_RESOLVE_ITEM") {
        const rec = await resolveItemOnDemand(payload.itemId || "", payload.itemUrl || "");
        bridge.post("TT_MEDIA_RESOLVED", { requestId: payload.requestId, ok: Boolean(rec), data: rec || null });
        return;
      }
      if (type === "TT_CMD_RESOLVE_STORY") {
        scanSsrState();
        const user = String(payload.username || "").toLowerCase().replace(/^@+/, "");
        const pack = user ? vault.storiesByUser.get(user) : null;
        bridge.post("TT_MEDIA_RESOLVED", { requestId: payload.requestId, ok: Boolean(pack?.items?.length), data: pack || null });
        return;
      }
      if (type === "TT_CMD_FIND_LATEST") {
        scanSsrState();
        const all = Array.from(vault.itemsById.values());
        const matched = payload.username ? all.reverse().find((x) => x.username.toLowerCase() === String(payload.username).toLowerCase()) : all[all.length - 1];
        bridge.post("TT_MEDIA_RESOLVED", { requestId: payload.requestId, ok: Boolean(matched), data: matched || null });
      }
    });
  }
})();
