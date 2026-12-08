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

  // src/platforms/adapters/x.js
  function parseTwitterDate(createdAt) {
    if (!createdAt) return 0;
    const ms = Date.parse(createdAt);
    return Number.isFinite(ms) ? Math.floor(ms / 1e3) : 0;
  }
  function upgradeTwitterImageUrl(rawUrl) {
    if (!rawUrl || !rawUrl.startsWith("http")) return "";
    try {
      const u = new URL(rawUrl);
      if (u.hostname.includes("twimg.com") && u.pathname.includes("/media/")) {
        u.searchParams.set("name", "orig");
        return u.toString();
      }
    } catch (err) {
      return rawUrl;
    }
    return rawUrl;
  }
  function pickBestTwitterMp4(variants) {
    if (!Array.isArray(variants)) return "";
    const mp4s = variants.filter((v) => v && (v.content_type === "video/mp4" || String(v.url || "").includes(".mp4")) && typeof v.url === "string").sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
    return mp4s[0]?.url || "";
  }
  function extractXRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 22 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractXRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const legacy = obj.legacy && typeof obj.legacy === "object" ? obj.legacy : obj;
    if (obj.legacy && typeof obj.legacy === "object") seen.add(obj.legacy);
    const mediaList = legacy?.extended_entities?.media || legacy?.entities?.media;
    const tweetId = String(legacy?.id_str || obj.rest_id || "").trim();
    if (tweetId && /^\d{8,}$/.test(tweetId) && Array.isArray(mediaList) && mediaList.length > 0) {
      const userLegacy = obj.core?.user_results?.result?.legacy || obj.core?.user_results?.result?.core || {};
      const username = String(userLegacy.screen_name || obj.screen_name || "x_user").trim();
      const takenAt = parseTwitterDate(legacy.created_at);
      const items = mediaList.map((m, idx) => {
        if (m.type === "video" || m.type === "animated_gif") {
          const url = pickBestTwitterMp4(m.video_info?.variants);
          if (!url) return null;
          return {
            index: idx,
            pk: String(m.id_str || `${tweetId}_${idx + 1}`),
            kind: "video",
            url,
            thumb: m.media_url_https || "",
            takenAt
          };
        }
        const imgUrl = upgradeTwitterImageUrl(m.media_url_https || m.media_url || "");
        if (!imgUrl) return null;
        return {
          index: idx,
          pk: String(m.id_str || `${tweetId}_${idx + 1}`),
          kind: "image",
          url: imgUrl,
          thumb: m.media_url_https || imgUrl,
          takenAt
        };
      }).filter(Boolean);
      if (items.length > 0) {
        out.push({
          id: tweetId,
          username,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractXRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var xAdapter = {
    id: "x",
    code: "X",
    name: "X (Twitter)",
    folderName: "X_Twitter",
    hosts: ["x.com", "twitter.com"],
    apiPatterns: ["/graphql/", "/i/api/", "TweetDetail", "HomeTimeline", "UserTweets", "SearchTimeline"],
    keywords: ["extended_entities", "video_info", "media_url_https"],
    cardSelector: 'article[data-testid="tweet"]',
    extractRecordsFromJson: extractXRecordsFromJson,
    parseRoute(pathname) {
      const live = pathname.match(/^\/i\/broadcasts\/([A-Za-z0-9_-]+)/);
      if (live) return { kind: "live", username: "x_broadcast", itemId: live[1] };
      const status = pathname.match(/^\/([^/]+)\/status\/(\d+)/);
      if (status) return { kind: "post", username: status[1], itemId: status[2] };
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard(card) {
      for (const a of card.querySelectorAll('a[href*="/status/"]')) {
        const m = (a.getAttribute("href") || "").match(/\/status\/(\d+)/);
        if (m?.[1]) return m[1];
      }
      return "";
    },
    extractUserFromCard(card) {
      for (const a of card.querySelectorAll('a[href*="/status/"]')) {
        const m = (a.getAttribute("href") || "").match(/^\/([^/]+)\/status\//);
        if (m?.[1]) return m[1];
      }
      return "x_user";
    },
    extractDomFallback(card, itemId, username) {
      const items = [];
      const imgs = Array.from(card.querySelectorAll('img[src*="pbs.twimg.com/media/"]'));
      imgs.forEach((img, idx) => {
        items.push({ index: idx, pk: `${itemId || Date.now()}_${idx + 1}`, kind: "image", url: upgradeTwitterImageUrl(img.src), thumb: img.src, takenAt: 0 });
      });
      if (items.length > 0) {
        return { id: itemId || String(Date.now()), username, postType: items.length > 1 ? "carousel" : "post", takenAt: 0, items };
      }
      return null;
    }
  };

  // src/social/media_extractor.js
  function pickBestVideoUrl(node) {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node.video_versions) && node.video_versions.length > 0) {
      const sorted = node.video_versions.filter((v) => v && typeof v.url === "string" && v.url.startsWith("http")).sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));
      if (sorted[0]) {
        return { url: sorted[0].url, width: sorted[0].width || 0, height: sorted[0].height || 0 };
      }
    }
    if (typeof node.video_url === "string" && node.video_url.startsWith("http")) {
      return {
        url: node.video_url,
        width: node.dimensions?.width || node.original_width || 0,
        height: node.dimensions?.height || node.original_height || 0
      };
    }
    return null;
  }
  function pickBestImageUrl(node) {
    if (!node || typeof node !== "object") return null;
    const candidates = node.image_versions2?.candidates;
    if (Array.isArray(candidates) && candidates.length > 0) {
      const valid = candidates.filter((c) => c && typeof c.url === "string" && c.url.startsWith("http"));
      if (valid.length > 0) {
        const sorted = valid.slice().sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));
        return {
          url: sorted[0].url,
          thumb: sorted[sorted.length - 1]?.url || sorted[0].url,
          width: sorted[0].width || 0,
          height: sorted[0].height || 0
        };
      }
    }
    if (Array.isArray(node.display_resources) && node.display_resources.length > 0) {
      const valid = node.display_resources.filter((r) => r && typeof r.src === "string" && r.src.startsWith("http"));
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
    if (typeof node.display_url === "string" && node.display_url.startsWith("http")) {
      return {
        url: node.display_url,
        thumb: node.thumbnail_src || node.display_url,
        width: node.dimensions?.width || node.original_width || 0,
        height: node.dimensions?.height || node.original_height || 0
      };
    }
    return null;
  }
  function extractSingleItem(node, idx = 0) {
    if (!node || typeof node !== "object") return null;
    const vid = pickBestVideoUrl(node);
    const img = pickBestImageUrl(node);
    const isVideo = Boolean(vid) || node.media_type === 2 || node.is_video === true;
    if (isVideo && vid) {
      return {
        index: idx,
        pk: String(node.pk || node.id || idx).split("_")[0],
        kind: "video",
        url: vid.url,
        thumb: img?.thumb || img?.url || "",
        width: vid.width || img?.width || 0,
        height: vid.height || img?.height || 0,
        takenAt: node.taken_at || node.taken_at_timestamp || 0
      };
    }
    if (img) {
      return {
        index: idx,
        pk: String(node.pk || node.id || idx).split("_")[0],
        kind: "image",
        url: img.url,
        thumb: img.thumb || img.url,
        width: img.width || 0,
        height: img.height || 0,
        takenAt: node.taken_at || node.taken_at_timestamp || 0
      };
    }
    return null;
  }
  function normalizePostNode(node) {
    if (!node || typeof node !== "object") return null;
    const shortcode = typeof node.code === "string" && node.code.length >= 5 ? node.code : typeof node.shortcode === "string" && node.shortcode.length >= 5 ? node.shortcode : "";
    const rawPk = node.pk || node.id || "";
    const pk = rawPk ? String(rawPk).split("_")[0] : "";
    if (!shortcode && !pk) return null;
    const username = (node.user?.username || node.owner?.username || "").trim();
    const userId = String(node.user?.pk || node.user?.id || node.owner?.id || "").split("_")[0];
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
    let postType = "photo";
    if (items.length > 1 || node.media_type === 8) postType = "carousel";
    else if (node.product_type === "clips" || node.clips_metadata || items[0].kind === "video") {
      postType = node.product_type === "clips" ? "reel" : "video";
    }
    const isIncompleteVideo = (postType === "reel" || postType === "video" || node.media_type === 2 || node.is_video === true) && items[0]?.kind !== "video";
    const isIncompleteCarousel = (postType === "carousel" || node.media_type === 8 || Number(node.carousel_media_count) > 1) && items.length <= 1;
    const needsFullFetch = isIncompleteVideo || isIncompleteCarousel;
    const caption = (node.caption?.text || node.edge_media_to_caption?.edges?.[0]?.node?.text || "").slice(0, 140);
    return {
      shortcode,
      pk,
      username: username || "creator",
      userId,
      postType,
      needsFullFetch,
      caption,
      takenAt: node.taken_at || node.taken_at_timestamp || Date.now() / 1e3,
      items
    };
  }

  // src/platforms/adapters/threads.js
  function extractThreadsRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 22 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractThreadsRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const hasMedia = Array.isArray(obj.carousel_media) || Array.isArray(obj.video_versions) || Array.isArray(obj.image_versions2?.candidates);
    if (hasMedia && typeof obj.code === "string" && obj.code.length >= 4) {
      const rec = normalizePostNode(obj);
      if (rec) {
        out.push({
          id: rec.shortcode || rec.pk,
          username: rec.username,
          postType: rec.items.length > 1 ? "carousel" : rec.items[0].kind === "video" ? "video" : "post",
          takenAt: rec.takenAt || 0,
          items: rec.items
        });
        return out;
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractThreadsRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var threadsAdapter = {
    id: "threads",
    code: "TH",
    name: "Threads",
    folderName: "Threads",
    hosts: ["threads.net", "threads.com"],
    apiPatterns: ["/api/graphql", "/graphql", "/ajax/"],
    keywords: ["image_versions2", "video_versions", "carousel_media"],
    cardSelector: 'div[data-pressable-container="true"], article',
    extractRecordsFromJson: extractThreadsRecordsFromJson,
    parseRoute(pathname) {
      const post = pathname.match(/^\/@([^/]+)\/post\/([A-Za-z0-9_-]+)/);
      if (post) return { kind: "post", username: post[1], itemId: post[2] };
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard(card) {
      for (const a of card.querySelectorAll('a[href*="/post/"]')) {
        const m = (a.getAttribute("href") || "").match(/\/post\/([A-Za-z0-9_-]+)/);
        if (m?.[1]) return m[1];
      }
      return "";
    },
    extractUserFromCard(card) {
      for (const a of card.querySelectorAll('a[href^="/@"]')) {
        const m = (a.getAttribute("href") || "").match(/^\/@([^/?#]+)/);
        if (m?.[1]) return m[1];
      }
      return "threads_user";
    },
    extractDomFallback(card, itemId, username) {
      const items = [];
      const videos = Array.from(card.querySelectorAll("video")).filter((v) => v.currentSrc || v.src);
      videos.forEach((v) => {
        const src = v.currentSrc || v.src;
        if (src.startsWith("http")) items.push({ index: items.length, pk: `${itemId}_v${items.length}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
      });
      const imgs = Array.from(card.querySelectorAll("img")).filter((img) => {
        const r = img.getBoundingClientRect();
        return r.width >= 180 && r.height >= 150 && (img.currentSrc || img.src || "").startsWith("http");
      });
      imgs.forEach((img) => {
        items.push({ index: items.length, pk: `${itemId}_i${items.length}`, kind: "image", url: img.currentSrc || img.src, thumb: img.src, takenAt: 0 });
      });
      return items.length ? { id: itemId || String(Date.now()), username, postType: items.length > 1 ? "carousel" : items[0].kind, takenAt: 0, items } : null;
    }
  };

  // src/platforms/adapters/reddit.js
  function unescapeRedditUrl(u) {
    return String(u || "").replace(/&amp;/g, "&");
  }
  function extractRedgifsSlug(rawUrl) {
    const s = unescapeRedditUrl(rawUrl);
    const m = s.match(/redgifs\.com\/(?:watch|ifr|i)\/([A-Za-z0-9_-]+)/i);
    return m?.[1] ? m[1].toLowerCase() : "";
  }
  function querySelectorAllDeep(root, selector) {
    const results = [];
    if (!root) return results;
    const walk = (node) => {
      if (!node || typeof node.querySelectorAll !== "function") return;
      results.push(...Array.from(node.querySelectorAll(selector)));
      for (const el of node.querySelectorAll("*")) {
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(root);
    return results;
  }
  function extractPackagedMediaMp4(packagedJsonStr) {
    if (!packagedJsonStr || typeof packagedJsonStr !== "string") return "";
    try {
      const data = JSON.parse(packagedJsonStr);
      const perms = data?.playbackMp4s?.permutations;
      if (Array.isArray(perms) && perms.length > 0) {
        const ranked = perms.map((p) => ({
          area: (Number(p?.source?.dimensions?.width) || 0) * (Number(p?.source?.dimensions?.height) || 0),
          url: unescapeRedditUrl(p?.source?.url || "")
        })).filter((x) => x.url.startsWith("http")).sort((a, b) => b.area - a.area);
        if (ranked[0]) return ranked[0].url;
      }
    } catch (err) {
      return "";
    }
    return "";
  }
  function extractRedditRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 18 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractRedditRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const post = obj.kind === "t3" && obj.data ? obj.data : obj;
    if (obj.kind === "t3" && obj.data) seen.add(obj.data);
    const id = String(post.id || "").trim();
    if (id && post.subreddit && (post.is_gallery || post.media || post.secure_media || post.url_overridden_by_dest || post.preview || Array.isArray(post.crosspost_parent_list))) {
      const username = String(post.author || post.subreddit || "reddit_user").trim();
      const takenAt = Number(post.created_utc || 0) || 0;
      const xpost = Array.isArray(post.crosspost_parent_list) ? post.crosspost_parent_list[0] : null;
      const items = [];
      const redgifsSlug = extractRedgifsSlug(post.url_overridden_by_dest) || extractRedgifsSlug(post.url) || extractRedgifsSlug(xpost?.url_overridden_by_dest) || extractRedgifsSlug(post.media?.oembed?.html) || extractRedgifsSlug(post.secure_media?.oembed?.html) || "";
      const gallerySrc = post.is_gallery ? post : xpost?.is_gallery ? xpost : null;
      if (gallerySrc && Array.isArray(gallerySrc.gallery_data?.items) && gallerySrc.media_metadata) {
        gallerySrc.gallery_data.items.forEach((gItem, idx) => {
          const meta = gallerySrc.media_metadata[gItem.media_id];
          const s = meta?.s;
          const url = unescapeRedditUrl(s?.u || s?.mp4 || s?.gif || "");
          if (url && url.startsWith("http")) {
            const isVid = Boolean(s?.mp4) && !s?.u;
            items.push({
              index: idx,
              pk: gItem.media_id,
              kind: isVid ? "video" : "image",
              url,
              thumb: unescapeRedditUrl(meta?.p?.[0]?.u || url),
              takenAt
            });
          }
        });
      }
      const rVid = post.secure_media?.reddit_video || post.media?.reddit_video || xpost?.secure_media?.reddit_video || xpost?.media?.reddit_video;
      if (items.length === 0 && rVid?.fallback_url) {
        items.push({
          index: 0,
          pk: id,
          kind: "video",
          url: unescapeRedditUrl(rVid.fallback_url),
          thumb: unescapeRedditUrl(post.thumbnail || ""),
          takenAt
        });
      }
      const vidPreview = post.preview?.reddit_video_preview || xpost?.preview?.reddit_video_preview;
      if (items.length === 0 && vidPreview?.fallback_url) {
        const fUrl = unescapeRedditUrl(vidPreview.fallback_url);
        if (fUrl.startsWith("http")) {
          items.push({
            index: 0,
            pk: id,
            kind: "video",
            url: fUrl,
            thumb: unescapeRedditUrl(post.preview?.images?.[0]?.source?.url || ""),
            takenAt
          });
        }
      }
      if (items.length === 0 && redgifsSlug) {
        out.push({
          id,
          username,
          postType: "video",
          takenAt,
          redgifsSlug,
          items: []
        });
        return out;
      }
      const previewImg0 = post.preview?.images?.[0] || xpost?.preview?.images?.[0];
      const variantMp4 = unescapeRedditUrl(previewImg0?.variants?.mp4?.source?.url || "");
      if (items.length === 0 && variantMp4.startsWith("http")) {
        items.push({
          index: 0,
          pk: id,
          kind: "video",
          url: variantMp4,
          thumb: unescapeRedditUrl(previewImg0?.source?.url || ""),
          takenAt
        });
      }
      if (items.length === 0) {
        const direct = unescapeRedditUrl(post.url_overridden_by_dest || post.url || "");
        if (/\.(jpg|jpeg|png|webp|gif|mp4)(\?|$)/i.test(direct) && direct.startsWith("http")) {
          const isVid = /\.mp4(\?|$)/i.test(direct);
          items.push({ index: 0, pk: id, kind: isVid ? "video" : "image", url: direct, thumb: direct, takenAt });
        }
      }
      if (items.length === 0 && previewImg0?.source?.url) {
        const pUrl = unescapeRedditUrl(previewImg0.source.url);
        if (pUrl.startsWith("http")) {
          items.push({ index: 0, pk: id, kind: "image", url: pUrl, thumb: pUrl, takenAt });
        }
      }
      if (items.length > 0) {
        out.push({
          id,
          username,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt,
          redgifsSlug,
          items
        });
        return out;
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractRedditRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var redditAdapter = {
    id: "reddit",
    code: "RD",
    name: "Reddit",
    folderName: "Reddit",
    hosts: ["reddit.com"],
    apiPatterns: [".json", "/svc/shreddit/", "/api/", "graphql"],
    keywords: ["reddit_video", "reddit_video_preview", "gallery_data", "media_metadata", "url_overridden_by_dest"],
    cardSelector: 'shreddit-post, [data-testid="post-container"]',
    extractRecordsFromJson: extractRedditRecordsFromJson,
    getButtonHost(card) {
      return card.querySelector('[slot="post-media-container"], shreddit-media-lightbox-listener') || card;
    },
    parseRoute(pathname) {
      const m = pathname.match(/^\/r\/([^/]+)\/comments\/([a-z0-9]+)/i);
      if (m) return { kind: "post", username: m[1], itemId: m[2] };
      return { kind: "feed", username: "", itemId: "" };
    },
    async resolveOnDemand(itemId) {
      if (!itemId) return null;
      try {
        const cleanId = String(itemId).replace(/^t3_/i, "");
        const resp = await fetch(`https://www.reddit.com/comments/${encodeURIComponent(cleanId)}.json?raw_json=1`, {
          method: "GET",
          credentials: "include"
        });
        if (!resp.ok) return null;
        const json = await resp.json();
        const recs = extractRedditRecordsFromJson(json);
        return recs[0] || null;
      } catch (err) {
        return null;
      }
    },
    extractIdFromCard(card) {
      const rawId = card.getAttribute?.("id") || card.getAttribute?.("post-id") || "";
      const m = rawId.match(/t3_([a-z0-9]+)/i);
      if (m?.[1]) return m[1];
      const permalink = card.getAttribute?.("permalink") || "";
      const mPerm = permalink.match(/\/comments\/([a-z0-9]+)/i);
      if (mPerm?.[1]) return mPerm[1];
      const link = card.querySelector('a[href*="/comments/"]');
      const m2 = (link?.getAttribute("href") || "").match(/\/comments\/([a-z0-9]+)/i);
      return m2?.[1] || "";
    },
    extractUserFromCard(card) {
      return card.getAttribute?.("author") || card.getAttribute?.("subreddit-name") || "reddit_user";
    },
    extractDomFallback(card, itemId, username) {
      const scope = card || document;
      const rawTs = card?.getAttribute?.("created-timestamp") || "";
      const takenAt = rawTs ? Math.floor(Date.parse(rawTs) / 1e3) || 0 : 0;
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      let redgifsSlug = extractRedgifsSlug(card?.getAttribute?.("content-href") || "");
      if (!redgifsSlug) {
        const embeds = querySelectorAllDeep(scope, 'iframe[src*="redgifs.com"], a[href*="redgifs.com"], shreddit-embed[html*="redgifs.com"]');
        for (const el of embeds) {
          const candidate = el.getAttribute("src") || el.getAttribute("href") || el.getAttribute("html") || "";
          redgifsSlug = extractRedgifsSlug(candidate);
          if (redgifsSlug) break;
        }
      }
      if (redgifsSlug) {
        return { id: itemId || redgifsSlug, username: username || "reddit_user", postType: "video", takenAt, redgifsSlug, items: [] };
      }
      const players = querySelectorAllDeep(scope, "shreddit-player, shreddit-player-2");
      for (const pl of players) {
        const mp4 = extractPackagedMediaMp4(pl.getAttribute("packaged-media-json") || "");
        if (mp4 && !seen.has(mp4)) {
          seen.add(mp4);
          items.push({ index: items.length, pk: `${itemId}_p${items.length + 1}`, kind: "video", url: mp4, thumb: pl.getAttribute("poster") || "", takenAt });
        }
        const pSrc = unescapeRedditUrl(pl.getAttribute("src") || "");
        if (pSrc.startsWith("http") && /\.(mp4|webm)(\?|$)/i.test(pSrc) && !seen.has(pSrc)) {
          seen.add(pSrc);
          items.push({ index: items.length, pk: `${itemId}_s${items.length + 1}`, kind: "video", url: pSrc, thumb: pl.getAttribute("poster") || "", takenAt });
        }
      }
      if (items.length === 0) {
        const videos = querySelectorAllDeep(scope, "video");
        for (const v of videos) {
          const src = unescapeRedditUrl(v.currentSrc || v.src || v.querySelector("source")?.src || "");
          if (src.startsWith("https://") && !src.includes(".m3u8") && !seen.has(src)) {
            seen.add(src);
            items.push({ index: items.length, pk: `${itemId}_v${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt });
          }
        }
      }
      if (items.length === 0 && card?.getAttribute) {
        const href = unescapeRedditUrl(card.getAttribute("content-href") || "");
        if (href.startsWith("http") && /\.(jpg|jpeg|png|webp|gif|mp4)(\?|$)/i.test(href)) {
          const isVid = /\.mp4(\?|$)/i.test(href);
          items.push({ index: 0, pk: itemId || String(Date.now()), kind: isVid ? "video" : "image", url: href, thumb: href, takenAt });
        }
      }
      if (items.length === 0) {
        const imgs = querySelectorAllDeep(scope, 'img[src*="i.redd.it"], img[src*="preview.redd.it"], img[src*="external-preview.redd.it"]').filter((img) => {
          const r = img.getBoundingClientRect();
          return r.width >= 140 && r.height >= 140;
        });
        for (const img of imgs) {
          const url = unescapeRedditUrl(img.currentSrc || img.src || "");
          if (url.startsWith("http") && !seen.has(url)) {
            seen.add(url);
            items.push({ index: items.length, pk: `${itemId}_i${items.length + 1}`, kind: "image", url, thumb: url, takenAt });
          }
        }
      }
      if (items.length > 0) {
        return {
          id: itemId || String(Date.now()),
          username: username || "reddit_user",
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt,
          items
        };
      }
      return null;
    }
  };

  // src/platforms/adapters/pinterest.js
  var log2 = createLogger("pinterest");
  function upgradePinImage(url) {
    if (!url || !url.startsWith("http")) return "";
    if (url.includes("i.pinimg.com/")) {
      return url.replace(/i\.pinimg\.com\/(?:\d+x(?:_[A-Za-z0-9]+)?|\d+x\d+(?:_[A-Za-z0-9]+)?)\//, "i.pinimg.com/originals/");
    }
    return url;
  }
  function extractPinterestRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 20 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractPinterestRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const id = String(obj.id || obj.pin_id || "").trim();
    if (id && /^[A-Za-z0-9_-]{8,}$/.test(id) && (obj.images || obj.videos || obj.story_pin_data || obj.carousel_data)) {
      const username = String(obj.pinner?.username || obj.native_creator?.username || "pinterest_user").trim();
      const takenAt = obj.created_at ? Math.floor(Date.parse(obj.created_at) / 1e3) || 0 : 0;
      const items = [];
      const cSlots = Array.isArray(obj.carousel_data?.carousel_slots) ? obj.carousel_data.carousel_slots : Array.isArray(obj.carousel_data?.rich_carousel_slots) ? obj.carousel_data.rich_carousel_slots : [];
      if (cSlots.length > 0) {
        cSlots.forEach((slot, idx) => {
          const sVList = slot?.videos?.video_list;
          if (sVList) {
            const mp4 = Object.values(sVList).filter((v) => v?.url && String(v.url).includes(".mp4")).sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
            if (mp4?.url) {
              items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: "video", url: mp4.url, thumb: mp4.thumbnail || "", isExactOriginal: true, takenAt });
              return;
            }
          }
          const imgs = slot?.images;
          if (imgs) {
            const exactObj = imgs.orig || imgs.originals || null;
            const bestObj = exactObj || imgs["1200x"] || imgs["736x"] || imgs["564x"] || imgs["474x"] || imgs["236x"] || null;
            const bestUrl = exactObj?.url || bestObj?.url || "";
            const thumbUrl = imgs["474x"]?.url || imgs["236x"]?.url || imgs["736x"]?.url || bestUrl;
            if (bestUrl) {
              items.push({
                index: idx,
                pk: `${id}_${idx + 1}`,
                kind: "image",
                url: exactObj?.url || upgradePinImage(bestUrl),
                thumb: thumbUrl,
                width: Number(bestObj?.width) || 0,
                height: Number(bestObj?.height) || 0,
                isExactOriginal: Boolean(exactObj?.url),
                takenAt
              });
            }
          }
        });
      }
      if (items.length === 0 && Array.isArray(obj.story_pin_data?.pages) && obj.story_pin_data.pages.length > 0) {
        obj.story_pin_data.pages.forEach((page, idx) => {
          const pageVList = page.video?.video_list;
          if (pageVList) {
            const mp4 = Object.values(pageVList).filter((v) => v?.url && String(v.url).includes(".mp4")).sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
            if (mp4?.url) {
              items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: "video", url: mp4.url, thumb: mp4.thumbnail || "", takenAt });
              return;
            }
          }
          const blocks = Array.isArray(page.blocks) ? page.blocks : [];
          for (const blk of blocks) {
            const vList = blk.video?.video_list;
            if (vList) {
              const mp4 = Object.values(vList).filter((v) => v?.url && String(v.url).includes(".mp4")).sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
              if (mp4?.url) {
                items.push({ index: idx, pk: `${id}_${idx + 1}`, kind: "video", url: mp4.url, thumb: mp4.thumbnail || "", takenAt });
                return;
              }
            }
            const blkImgs = blk.image?.images || page.image?.images;
            const exactBlk = blkImgs?.originals?.url || blkImgs?.orig?.url || "";
            const fallbackBlk = exactBlk || blkImgs?.["1200x"]?.url || blkImgs?.["736x"]?.url || blkImgs?.["564x"]?.url || blkImgs?.["474x"]?.url || "";
            if (fallbackBlk) {
              items.push({
                index: idx,
                pk: `${id}_${idx + 1}`,
                kind: "image",
                url: exactBlk || upgradePinImage(fallbackBlk),
                thumb: blkImgs?.["474x"]?.url || blkImgs?.["236x"]?.url || fallbackBlk,
                isExactOriginal: Boolean(exactBlk),
                takenAt
              });
              return;
            }
          }
        });
      }
      if (items.length === 0 && obj.videos?.video_list) {
        const mp4 = Object.values(obj.videos.video_list).filter((v) => v?.url && String(v.url).includes(".mp4")).sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0];
        if (mp4?.url) {
          items.push({ index: 0, pk: id, kind: "video", url: mp4.url, thumb: mp4.thumbnail || obj.images?.orig?.url || "", takenAt });
        }
      }
      if (items.length === 0 && obj.images && !obj.videos?.video_list) {
        const exactOrigObj = obj.images.orig || null;
        const bestObj = exactOrigObj || obj.images["1200x"] || obj.images["736x"] || obj.images["564x"] || obj.images["474x"] || obj.images["236x"] || null;
        const exactOrig = exactOrigObj?.url || "";
        const bestUrl = exactOrig || bestObj?.url || "";
        const thumbUrl = obj.images["474x"]?.url || obj.images["236x"]?.url || obj.images["736x"]?.url || bestUrl;
        if (bestUrl) {
          items.push({
            index: 0,
            pk: id,
            kind: "image",
            url: exactOrig || upgradePinImage(bestUrl),
            thumb: thumbUrl,
            width: Number(bestObj?.width) || 0,
            height: Number(bestObj?.height) || 0,
            isExactOriginal: Boolean(exactOrig),
            takenAt
          });
        }
      }
      if (items.length > 0) {
        out.push({
          id,
          username,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractPinterestRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var pinterestAdapter = {
    id: "pinterest",
    code: "PIN",
    name: "Pinterest",
    folderName: "Pinterest",
    hosts: ["pinterest.com"],
    apiPatterns: ["/resource/", "/api/", "PinResource", "UserPinsResource", "HomefeedResource"],
    keywords: ["i.pinimg.com", "video_list", "story_pin_data"],
    cardSelector: '[data-test-id="pin"], [data-test-id="closeup-body-image-container"], [data-test-id="story-pin-closeup-page"], [data-test-id="pin-visual-wrapper"], [data-test-id="closeup-container"]',
    extractRecordsFromJson: extractPinterestRecordsFromJson,
    parseRoute(pathname) {
      const m = pathname.match(/^\/pin\/([A-Za-z0-9_-]+)/);
      if (m) return { kind: "post", username: "pinterest", itemId: m[1] };
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard(card) {
      const pageMatch = window.location.pathname.match(/^\/pin\/([A-Za-z0-9_-]+)/);
      if (pageMatch?.[1] && card?.matches?.('[data-test-id="closeup-container"], [data-test-id="story-pin-closeup-page"], [data-test-id="closeup-body-image-container"], [data-test-id="pin-visual-wrapper"]')) {
        return pageMatch[1];
      }
      const idAttr = card.getAttribute?.("data-test-pin-id") || "";
      if (idAttr) return idAttr;
      const a = card.querySelector('a[href*="/pin/"]');
      const m = (a?.getAttribute("href") || "").match(/\/pin\/([A-Za-z0-9_-]+)/);
      if (m?.[1]) return m[1];
      return pageMatch?.[1] || "";
    },
    extractUserFromCard() {
      return "pinterest";
    },
    extractDomFallback(card, itemId, username) {
      const scope = card === document ? document.querySelector('[data-test-id="closeup-container"], [data-test-id="story-pin-closeup-page"], [data-test-id="closeup-body-image-container"], main') || document : card;
      const vid = scope.querySelector("video");
      const vidSrc = vid?.currentSrc || vid?.src || "";
      if (vidSrc && vidSrc.startsWith("http") && vidSrc.includes(".mp4")) {
        return {
          id: itemId || String(Date.now()),
          username,
          postType: "video",
          takenAt: 0,
          items: [{ index: 0, pk: itemId || String(Date.now()), kind: "video", url: vidSrc, thumb: vid?.poster || "", isExactOriginal: true, takenAt: 0 }]
        };
      }
      if (vid && card === document) return null;
      const closeupScope = scope.closest?.('[data-test-id="closeup-container"]') || (window.location.pathname.startsWith("/pin/") ? document.querySelector('[data-test-id="closeup-container"]') : null) || scope;
      const carouselImgs = Array.from(closeupScope.querySelectorAll('[role="tablist"] img[src*="i.pinimg.com"], [data-test-id*="carousel" i] img[src*="i.pinimg.com"], [data-test-id="story-pin-closeup-page"] img[src*="i.pinimg.com"]'));
      if (carouselImgs.length > 1) {
        const seenKeys = /* @__PURE__ */ new Set();
        const slideItems = [];
        for (const im of carouselImgs) {
          if (!im.src || im.src.includes("75x75_RS") || im.src.includes("30x30_RS")) continue;
          const orig2 = upgradePinImage(im.src);
          const key = orig2.replace(/^https?:\/\/i\.pinimg\.com\/[^/]+\//, "");
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          slideItems.push({
            index: slideItems.length,
            pk: `${itemId || "pin"}_${slideItems.length + 1}`,
            kind: "image",
            url: orig2,
            thumb: im.src,
            isExactOriginal: im.src.includes("/originals/"),
            takenAt: 0
          });
        }
        if (slideItems.length > 1) {
          return {
            id: itemId || String(Date.now()),
            username,
            postType: "carousel",
            takenAt: 0,
            items: slideItems
          };
        }
      }
      const img = scope.querySelector('img[src*="i.pinimg.com"]');
      if (!img?.src) return null;
      const orig = upgradePinImage(img.src);
      return {
        id: itemId || String(Date.now()),
        username,
        postType: "post",
        takenAt: 0,
        items: [{ index: 0, pk: itemId || String(Date.now()), kind: "image", url: orig, thumb: img.src, isExactOriginal: img.src.includes("/originals/"), takenAt: 0 }]
      };
    },
    async resolveOnDemand(itemId) {
      const pinId = String(itemId || "").trim();
      if (!pinId || !/^[A-Za-z0-9_-]{8,}$/.test(pinId)) return null;
      try {
        const dataParam = JSON.stringify({ options: { id: pinId, field_set_key: "detailed" }, context: {} });
        const apiUrl = `https://www.pinterest.com/resource/PinResource/get/?source_url=${encodeURIComponent(`/pin/${pinId}/`)}&data=${encodeURIComponent(dataParam)}`;
        const res = await fetch(apiUrl, {
          credentials: "include",
          headers: { "X-Requested-With": "XMLHttpRequest", "X-Pinterest-AppState": "active" }
        });
        if (res.ok) {
          const json = await res.json();
          const records = extractPinterestRecordsFromJson(json);
          const match = records.find((r) => r.id === pinId) || records[0];
          if (match?.items?.length) return match;
        }
      } catch (err) {
        log2.debug("PinResource fetch fallback", err);
      }
      try {
        const res = await fetch(`https://www.pinterest.com/pin/${pinId}/`, { credentials: "include" });
        if (!res.ok) return null;
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, "text/html");
        for (const sc of doc.querySelectorAll('script[type="application/json"], script#__PWS_DATA__')) {
          const txt = sc.textContent?.trim();
          if (!txt || !txt.includes("i.pinimg.com") && !txt.includes("v1.pinimg.com")) continue;
          try {
            const records = extractPinterestRecordsFromJson(JSON.parse(txt));
            const match = records.find((r) => r.id === pinId) || records[0];
            if (match?.items?.length) return match;
          } catch (err) {
            log2.debug("Pin HTML JSON parse skipped", err);
          }
        }
        const mp4Match = html.match(/https:\/\/v\d*\.pinimg\.com\/videos\/[^"'\s\\<>]+\.mp4/);
        if (mp4Match) {
          return {
            id: pinId,
            username: "pinterest",
            postType: "video",
            takenAt: 0,
            items: [{ index: 0, pk: pinId, kind: "video", url: mp4Match[0], thumb: "", isExactOriginal: true, takenAt: 0 }]
          };
        }
        const origMatch = html.match(/https:\/\/i\.pinimg\.com\/originals\/[^"'\s\\<>]+/);
        if (origMatch) {
          return {
            id: pinId,
            username: "pinterest",
            postType: "post",
            takenAt: 0,
            items: [{ index: 0, pk: pinId, kind: "image", url: origMatch[0], thumb: origMatch[0], isExactOriginal: true, takenAt: 0 }]
          };
        }
      } catch (err) {
        log2.debug("Pin HTML fallback failed", err);
      }
      return null;
    }
  };

  // src/platforms/adapters/twitch_kick.js
  var twitchAdapter = {
    id: "twitch",
    code: "TW",
    name: "Twitch",
    folderName: "Twitch",
    hosts: ["twitch.tv"],
    apiPatterns: ["gql.twitch.tv"],
    keywords: ["videoQualities", "playbackAccessToken"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      const segs = pathname.split("/").filter(Boolean);
      if (segs.length === 0 || ["directory", "downloads", "settings", "subscriptions"].includes(segs[0].toLowerCase())) {
        return { kind: "feed", username: "", itemId: "" };
      }
      if (segs[0] === "videos" && segs[1]) {
        return { kind: "live", username: `vod_${segs[1]}`, itemId: segs[1] };
      }
      if (segs[1] === "clip" && segs[2]) {
        return { kind: "live", username: segs[0], itemId: segs[2] };
      }
      return { kind: "live", username: segs[0], itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => "twitch_channel",
    extractDomFallback: () => null
  };
  var kickAdapter = {
    id: "kick",
    code: "KK",
    name: "Kick",
    folderName: "Kick",
    hosts: ["kick.com"],
    apiPatterns: ["/api/v2/channels/", "/api/v1/"],
    keywords: ["playback_url", "livestream"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      const segs = pathname.split("/").filter(Boolean);
      if (segs.length === 0 || ["browse", "categories", "following", "transactions"].includes(segs[0].toLowerCase())) {
        return { kind: "feed", username: "", itemId: "" };
      }
      return { kind: "live", username: segs[0], itemId: segs[2] || "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => "kick_channel",
    extractDomFallback: () => null
  };

  // src/platforms/adapters/aparat.js
  function extractAparatRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 14 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractAparatRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const attrs = obj.attributes && typeof obj.attributes === "object" ? obj.attributes : obj;
    if (obj.attributes && typeof obj.attributes === "object") seen.add(obj.attributes);
    const uid = String(attrs.uid || obj.uid || "").trim();
    const links = attrs.file_link_all || obj.file_link_all;
    if (uid && Array.isArray(links) && links.length > 0) {
      const sorted = links.map((entry) => ({
        quality: parseInt(String(entry?.profile || "").replace(/[^\d]/g, ""), 10) || 0,
        url: Array.isArray(entry?.urls) ? entry.urls.find((u) => typeof u === "string" && u.startsWith("http")) : ""
      })).filter((x) => Boolean(x.url)).sort((a, b) => b.quality - a.quality);
      if (sorted[0]) {
        const username = String(attrs.username || attrs.sender_name || "aparat_channel").trim();
        const takenAt = attrs.sdate_timediff ? Math.floor(Date.now() / 1e3) - Number(attrs.sdate_timediff) : 0;
        out.push({
          id: uid,
          username,
          postType: "video",
          takenAt: takenAt > 0 ? takenAt : 0,
          items: [{
            index: 0,
            pk: uid,
            kind: "video",
            url: sorted[0].url,
            thumb: attrs.big_poster || attrs.small_poster || "",
            takenAt: takenAt > 0 ? takenAt : 0
          }]
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractAparatRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var aparatAdapter = {
    id: "aparat",
    code: "AP",
    name: "Aparat",
    folderName: "Aparat",
    hosts: ["aparat.com"],
    apiPatterns: ["/api/fa/v1/video/video/show/", "/api/fa/v1/", "videohash"],
    keywords: ["file_link_all", "big_poster", "file_link"],
    cardSelector: "",
    extractRecordsFromJson: extractAparatRecordsFromJson,
    parseRoute(pathname) {
      const live = pathname.match(/^\/([^/]+)\/live\/?$/i);
      if (live) return { kind: "live", username: live[1], itemId: "" };
      const vid = pathname.match(/^\/v\/([A-Za-z0-9_-]+)/);
      if (vid) return { kind: "post", username: "aparat", itemId: vid[1] };
      return { kind: "feed", username: "", itemId: "" };
    },
    async resolveOnDemand(itemId) {
      if (!itemId) return null;
      try {
        const resp = await fetch(`https://www.aparat.com/api/fa/v1/video/video/show/videohash/${encodeURIComponent(itemId)}`);
        if (!resp.ok) return null;
        const json = await resp.json();
        const recs = extractAparatRecordsFromJson(json);
        return recs[0] || null;
      } catch (err) {
        return null;
      }
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => {
      const el = document.querySelector('.channel-title, a[href^="/"] .name, .single-details a[href^="/"]');
      return (el?.textContent || "").trim() || "aparat_channel";
    },
    extractDomFallback: () => null
  };

  // src/platforms/adapters/telegram.js
  function detectTelegramChatName() {
    const selectors = [
      ".chat-info .peer-title",
      ".ChatInfo .fullName",
      "#MiddleColumn .Header .title",
      "header .peer-title"
    ];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").trim();
      if (txt && txt.length <= 60) return txt;
    }
    return "telegram_chat";
  }
  function collectTelegramMediaFromDom() {
    const items = [];
    const seen = /* @__PURE__ */ new Set();
    for (const v of document.querySelectorAll("video")) {
      const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
      if (!src || seen.has(src)) continue;
      const r = v.getBoundingClientRect();
      if (r.width < 80 && r.height < 80 && v.videoWidth < 80) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `tg_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
    }
    for (const img of document.querySelectorAll('img.full-media, .media-photo img, .Message img[src^="blob:"], .message img[src^="blob:"], .media-viewer-aspecter img')) {
      const src = img.currentSrc || img.src || "";
      if (!src || seen.has(src)) continue;
      const r = img.getBoundingClientRect();
      if (r.width < 120 || r.height < 120) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `tg_i_${items.length + 1}`, kind: "image", url: src, thumb: src, takenAt: 0 });
    }
    return items;
  }
  var telegramAdapter = {
    id: "telegram",
    code: "TG",
    name: "Telegram Web",
    folderName: "Telegram",
    hosts: ["web.telegram.org"],
    apiPatterns: [],
    keywords: [],
    cardSelector: ".media-viewer-whole, .MediaViewer, .message .attachment, .Message .content-inner",
    preferInPageBlobFetch: true,
    extractRecordsFromJson: () => [],
    parseRoute() {
      return { kind: "chat", username: detectTelegramChatName(), itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: detectTelegramChatName,
    extractDomFallback(card, itemId, username) {
      const scope = card || document;
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      const videos = Array.from(scope.querySelectorAll("video")).filter((v) => v.currentSrc || v.src);
      videos.forEach((v) => {
        const src = v.currentSrc || v.src;
        if (src && !seen.has(src)) {
          seen.add(src);
          items.push({ index: items.length, pk: `tg_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
        }
      });
      const imgs = Array.from(scope.querySelectorAll("img")).filter((img) => {
        const r = img.getBoundingClientRect();
        const s = img.currentSrc || img.src || "";
        return r.width >= 120 && r.height >= 120 && (s.startsWith("blob:") || s.startsWith("http"));
      });
      imgs.forEach((img) => {
        const src = img.currentSrc || img.src;
        if (!seen.has(src)) {
          seen.add(src);
          items.push({ index: items.length, pk: `tg_i_${items.length + 1}`, kind: "image", url: src, thumb: src, takenAt: 0 });
        }
      });
      const finalItems = items.length > 0 ? items : collectTelegramMediaFromDom();
      if (!finalItems.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || detectTelegramChatName(),
        postType: finalItems.length > 1 ? "carousel" : finalItems[0].kind === "video" ? "video" : "post",
        takenAt: 0,
        items: finalItems
      };
    }
  };

  // src/platforms/adapters/rubika_bale.js
  function createIranianMessengerAdapter({ id, code, name, folderName, hosts }) {
    function detectChatName() {
      const selectors = ["header h1", "header h2", "header .title", ".chat-header .name", ".peer-title", '[class*="Header"] [class*="Title"]'];
      for (const sel of selectors) {
        const txt = (document.querySelector(sel)?.textContent || "").trim();
        if (txt && txt.length <= 60) return txt;
      }
      return `${id}_channel`;
    }
    return {
      id,
      code,
      name,
      folderName,
      hosts,
      apiPatterns: [],
      keywords: [],
      cardSelector: "",
      preferInPageBlobFetch: true,
      extractRecordsFromJson: () => [],
      parseRoute() {
        return { kind: "chat", username: detectChatName(), itemId: "" };
      },
      extractIdFromCard: () => "",
      extractUserFromCard: detectChatName,
      extractDomFallback(card, itemId, username) {
        const scope = card || document;
        const items = [];
        const seen = /* @__PURE__ */ new Set();
        for (const v of scope.querySelectorAll("video")) {
          const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
          if (!src || seen.has(src)) continue;
          const r = v.getBoundingClientRect();
          if (r.width < 80 && r.height < 80 && v.videoWidth < 80) continue;
          seen.add(src);
          items.push({ index: items.length, pk: `${id}_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
        }
        for (const img of scope.querySelectorAll("img")) {
          const src = img.currentSrc || img.src || "";
          if (!src || seen.has(src) || src.startsWith("data:")) continue;
          const r = img.getBoundingClientRect();
          if (r.width < 140 || r.height < 140) continue;
          seen.add(src);
          items.push({ index: items.length, pk: `${id}_i_${items.length + 1}`, kind: "image", url: src, thumb: src, takenAt: 0 });
        }
        if (!items.length) return null;
        return {
          id: itemId || String(Date.now()),
          username: username || detectChatName(),
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt: 0,
          items
        };
      }
    };
  }
  var rubikaAdapter = createIranianMessengerAdapter({
    id: "rubika",
    code: "RB",
    name: "Rubika Web",
    folderName: "Rubika",
    hosts: ["web.rubika.ir", "rubika.ir"]
  });
  var baleAdapter = createIranianMessengerAdapter({
    id: "bale",
    code: "BL",
    name: "Bale Web",
    folderName: "Bale",
    hosts: ["web.bale.ai", "bale.ai"]
  });
  var eitaaAdapter = createIranianMessengerAdapter({
    id: "eitaa",
    code: "ET",
    name: "Eitaa Web",
    folderName: "Eitaa",
    hosts: ["web.eitaa.com", "eitaa.com"]
  });

  // src/platforms/adapters/dating.js
  function extractTinderRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 16 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractTinderRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const user = obj.user && Array.isArray(obj.user.photos) ? obj.user : Array.isArray(obj.photos) ? obj : null;
    if (obj.user && Array.isArray(obj.user.photos)) seen.add(obj.user);
    if (user && (user._id || user.id) && user.name) {
      const id = String(user._id || user.id).trim();
      const username = String(user.name).trim();
      const items = user.photos.map((p, idx) => {
        const processed = Array.isArray(p?.processedVideos) && p.processedVideos[0]?.url;
        if (processed) {
          return { index: idx, pk: String(p.id || `${id}_${idx + 1}`), kind: "video", url: processed, thumb: p.url || "", takenAt: 0 };
        }
        const bestImg = p?.url || (Array.isArray(p?.processedFiles) ? p.processedFiles[0]?.url : "");
        if (!bestImg || !bestImg.startsWith("http")) return null;
        return { index: idx, pk: String(p.id || `${id}_${idx + 1}`), kind: "image", url: bestImg, thumb: bestImg, takenAt: 0 };
      }).filter(Boolean);
      if (items.length > 0) {
        out.push({
          id,
          username,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt: 0,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractTinderRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  function extractBadooRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 18 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractBadooRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const albums = obj.albums || obj.profile_photos;
    const uid = String(obj.user_id || obj.id || "").trim();
    const name = String(obj.name || "").trim();
    if (uid && name && Array.isArray(albums) && albums.length > 0) {
      const rawPhotos = [];
      for (const entry of albums) {
        if (Array.isArray(entry?.photos)) rawPhotos.push(...entry.photos);
        else if (entry?.large_url || entry?.preview_url) rawPhotos.push(entry);
      }
      const items = rawPhotos.map((p, idx) => {
        const vUrl = p?.video_url || p?.large_video_url || "";
        if (vUrl && vUrl.startsWith("http")) {
          return { index: idx, pk: String(p.id || `${uid}_${idx + 1}`), kind: "video", url: vUrl, thumb: p.large_url || p.preview_url || "", takenAt: 0 };
        }
        const rawUrl = p?.large_url || p?.url || p?.preview_url || "";
        const fixedUrl = rawUrl.startsWith("//") ? `https:${rawUrl}` : rawUrl;
        if (!fixedUrl || !fixedUrl.startsWith("http")) return null;
        return { index: idx, pk: String(p.id || `${uid}_${idx + 1}`), kind: "image", url: fixedUrl, thumb: fixedUrl, takenAt: 0 };
      }).filter(Boolean);
      if (items.length > 0) {
        out.push({
          id: uid,
          username: name,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt: 0,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractBadooRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  function collectBackgroundAndImgUrls(prefix) {
    const items = [];
    const seen = /* @__PURE__ */ new Set();
    for (const v of document.querySelectorAll("video")) {
      const src = v.currentSrc || v.src || "";
      if (src && (src.startsWith("http") || src.startsWith("blob:")) && !seen.has(src)) {
        seen.add(src);
        items.push({ index: items.length, pk: `${prefix}_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
      }
    }
    for (const el of document.querySelectorAll('div[style*="background-image"], img')) {
      const r = el.getBoundingClientRect();
      if (r.width < 150 || r.height < 180) continue;
      let url = "";
      if (el.tagName === "IMG") {
        url = el.currentSrc || el.src || "";
      } else {
        const m = (el.style.backgroundImage || "").match(/url\(["']?(https?:[^"')]+)["']?\)/i);
        if (m?.[1]) url = m[1];
      }
      if (url && url.startsWith("http") && !seen.has(url)) {
        seen.add(url);
        items.push({ index: items.length, pk: `${prefix}_i_${items.length + 1}`, kind: "image", url, thumb: url, takenAt: 0 });
      }
    }
    return items;
  }
  var tinderAdapter = {
    id: "tinder",
    code: "TN",
    name: "Tinder",
    folderName: "Tinder",
    hosts: ["tinder.com"],
    apiPatterns: ["/v2/recs/", "/v2/matches", "/user/", "api.gotinder.com"],
    keywords: ["processedFiles", "processedVideos", "gotinder"],
    cardSelector: "",
    extractRecordsFromJson: extractTinderRecordsFromJson,
    parseRoute() {
      const nameEl = document.querySelector('[itemprop="name"], h1 span');
      return { kind: "profile", username: (nameEl?.textContent || "").trim() || "tinder_profile", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => {
      const el = document.querySelector('[itemprop="name"], h1 span');
      return (el?.textContent || "").trim() || "tinder_profile";
    },
    extractDomFallback(card, itemId, username) {
      const items = collectBackgroundAndImgUrls("tn");
      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || "tinder_profile",
        postType: items.length > 1 ? "carousel" : items[0].kind,
        takenAt: 0,
        items
      };
    }
  };
  var badooAdapter = {
    id: "badoo",
    code: "BD",
    name: "Badoo",
    folderName: "Badoo",
    hosts: ["badoo.com"],
    apiPatterns: ["/webapi.phtml", "SERVER_GET_ENCOUNTERS", "SERVER_GET_USER"],
    keywords: ["large_url", "profile_photos", "albums"],
    cardSelector: "",
    extractRecordsFromJson: extractBadooRecordsFromJson,
    parseRoute() {
      const nameEl = document.querySelector('.profile-header__user-name, [data-qa="profile-info__name"], h1');
      return { kind: "profile", username: (nameEl?.textContent || "").trim() || "badoo_profile", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => {
      const el = document.querySelector('.profile-header__user-name, [data-qa="profile-info__name"], h1');
      return (el?.textContent || "").trim() || "badoo_profile";
    },
    extractDomFallback(card, itemId, username) {
      const items = collectBackgroundAndImgUrls("bd");
      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || "badoo_profile",
        postType: items.length > 1 ? "carousel" : items[0].kind,
        takenAt: 0,
        items
      };
    }
  };

  // src/platforms/adapters/gaming_live.js
  function firstMatchingText(selectors, fallback) {
    if (typeof document === "undefined") return fallback;
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").trim();
      if (txt && txt.length <= 80) return txt;
    }
    return fallback;
  }
  function collectHttpMp4DomFallback(id, itemId, username) {
    if (typeof document === "undefined") return null;
    const items = [];
    const seen = /* @__PURE__ */ new Set();
    for (const v of document.querySelectorAll("video")) {
      const src = v.currentSrc || v.src || v.querySelector('source[type="video/mp4"]')?.src || v.querySelector("source")?.src || "";
      if (!src || !/^https?:\/\//i.test(src) || /\.m3u8(\?|$)/i.test(src) || seen.has(src)) continue;
      seen.add(src);
      items.push({ index: items.length, pk: `${id}_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
    }
    if (!items.length) return null;
    return {
      id: itemId || String(Date.now()),
      username: username || `${id}_channel`,
      postType: "video",
      takenAt: 0,
      items
    };
  }
  function pickBestRumbleMp4(mp4Map) {
    if (!mp4Map || typeof mp4Map !== "object") return "";
    const ranked = Object.entries(mp4Map).map(([res, entry]) => ({
      quality: parseInt(String(res).replace(/[^\d]/g, ""), 10) || 0,
      url: typeof entry?.url === "string" ? entry.url : typeof entry === "string" ? entry : ""
    })).filter((x) => /^https?:\/\//i.test(x.url) && !/\.m3u8(\?|$)/i.test(x.url)).sort((a, b) => b.quality - a.quality);
    return ranked[0]?.url || "";
  }
  function extractRumbleRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 14 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractRumbleRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const mp4Map = obj.ua?.mp4 || obj.mp4;
    if (obj.ua && typeof obj.ua === "object") seen.add(obj.ua);
    const directUrl = pickBestRumbleMp4(mp4Map);
    const vid = String(obj.vid || obj.id || obj.v || "").trim();
    if (directUrl && !obj.live) {
      const channel = String(obj.author?.name || obj.channel?.name || "rumble_channel").trim();
      out.push({
        id: vid || `rmb_${out.length + 1}`,
        username: channel,
        postType: "video",
        takenAt: Number(obj.pubDate || 0) || 0,
        items: [{
          index: 0,
          pk: vid || `rmb_v_${out.length + 1}`,
          kind: "video",
          url: directUrl,
          thumb: typeof obj.i === "string" ? obj.i : "",
          takenAt: Number(obj.pubDate || 0) || 0
        }]
      });
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractRumbleRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  function extractTrovoRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 14 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractTrovoRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    const clip = obj.clipInfo || obj.vodInfo;
    if (clip && typeof clip === "object" && !seen.has(clip)) {
      seen.add(clip);
      const playUrl = [clip.playUrl, clip.videoUrl, clip.url].find((u) => typeof u === "string" && /^https?:\/\//i.test(u) && !/\.m3u8(\?|$)/i.test(u));
      const clipId = String(clip.clipID || clip.vid || clip.id || "").trim();
      if (playUrl && clipId) {
        out.push({
          id: clipId,
          username: String(clip.makerName || clip.streamerName || "trovo_channel").trim(),
          postType: "video",
          takenAt: Number(clip.createTime || 0) || 0,
          items: [{
            index: 0,
            pk: clipId,
            kind: "video",
            url: playUrl,
            thumb: typeof clip.coverUrl === "string" ? clip.coverUrl : "",
            takenAt: Number(clip.createTime || 0) || 0
          }]
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractTrovoRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var trovoAdapter = {
    id: "trovo",
    code: "TRV",
    name: "Trovo",
    folderName: "Trovo",
    hosts: ["trovo.live"],
    apiPatterns: ["api-web.trovo.live", "gql.trovo.live"],
    keywords: ["liveInfo", "programInfo", "clipInfo", "vodInfo"],
    cardSelector: "",
    extractRecordsFromJson: extractTrovoRecordsFromJson,
    parseRoute(pathname) {
      const segs = String(pathname || "").split("/").filter(Boolean);
      if (segs.length === 0 || ["browse", "categories", "following", "subscriptions", "search", "clip"].includes(segs[0].toLowerCase()) && !segs[1]) {
        return { kind: "feed", username: "", itemId: "" };
      }
      if (segs[0].toLowerCase() === "clip" && segs[1]) {
        return { kind: "post", username: "trovo", itemId: segs[1] };
      }
      if (segs[0].toLowerCase() === "s" && segs[1]) {
        return { kind: "live", username: segs[1], itemId: segs[2] || "" };
      }
      return { kind: "live", username: segs[0], itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => firstMatchingText([".streamer-name", ".nick-name", '[class*="streamer"] h1', "h1"], "trovo_channel"),
    extractDomFallback: (card, itemId, username) => collectHttpMp4DomFallback("trovo", itemId, username)
  };
  var bigoAdapter = {
    id: "bigo",
    code: "BG",
    name: "Bigo Live",
    folderName: "Bigo_Live",
    hosts: ["bigo.tv", "bigo.live"],
    apiPatterns: ["/OInterface/", "getLiveInfo", "room_id"],
    keywords: ["hls_src", "flv_src", "room_id", "nick_name"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      let segs = String(pathname || "").split("/").filter(Boolean);
      if (segs[0] && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(segs[0])) {
        segs = segs.slice(1);
      }
      const skip = /* @__PURE__ */ new Set(["games", "show", "explore", "following", "discover", "search", "recharge"]);
      if (segs.length === 0 || skip.has(segs[0].toLowerCase())) {
        return { kind: "feed", username: "", itemId: "" };
      }
      if (segs[0].toLowerCase() === "user" && segs[1]) {
        return { kind: "live", username: segs[1], itemId: segs[2] || segs[1] };
      }
      return { kind: "live", username: segs[0], itemId: segs[0] };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => firstMatchingText([".anchor-name", ".nick-name", '[class*="nickName"]', "h1"], "bigo_channel"),
    extractDomFallback: () => null
  };
  var rumbleAdapter = {
    id: "rumble",
    code: "RMB",
    name: "Rumble",
    folderName: "Rumble",
    hosts: ["rumble.com"],
    apiPatterns: ["/embedJS/", "rumble.com/hls", "video_id"],
    keywords: ['"mp4"', "ua.mp4", "video_id"],
    cardSelector: "",
    extractRecordsFromJson: extractRumbleRecordsFromJson,
    parseRoute(pathname) {
      const p = String(pathname || "");
      const liveMatch = p.match(/^\/(?:c|user)\/([^/]+)\/live\/?$/i);
      if (liveMatch) {
        return { kind: "live", username: liveMatch[1], itemId: "live" };
      }
      const vidMatch = p.match(/^\/(v[A-Za-z0-9]+)(?:-|\.html|$)/);
      if (vidMatch) {
        return { kind: "post", username: "rumble", itemId: vidMatch[1] };
      }
      if (/\/live\/?$/i.test(p)) {
        const segs = p.split("/").filter(Boolean);
        return { kind: "live", username: segs[0] || "rumble", itemId: "live" };
      }
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => firstMatchingText([".media-heading-name", ".channel-header--title", '[rel="author"]', "h1"], "rumble_channel"),
    extractDomFallback(card, itemId, username) {
      const direct = collectHttpMp4DomFallback("rumble", itemId, username);
      if (direct) return direct;
      if (typeof document === "undefined") return null;
      for (const s of document.querySelectorAll("script:not([src])")) {
        const txt = s.textContent || "";
        if (!txt.includes(".mp4")) continue;
        const m = txt.match(/https?:\\?\/\\?\/[^"'\s\\]+\.mp4(?:\?[^"'\s\\]*)?/i);
        if (m) {
          const cleanUrl = m[0].replace(/\\\//g, "/");
          return {
            id: itemId || String(Date.now()),
            username: username || rumbleAdapter.extractUserFromCard(),
            postType: "video",
            takenAt: 0,
            items: [{ index: 0, pk: itemId || "rmb_v_1", kind: "video", url: cleanUrl, thumb: "", takenAt: 0 }]
          };
        }
      }
      return null;
    }
  };
  var soopAdapter = {
    id: "soop",
    code: "SOOP",
    name: "SOOP",
    folderName: "SOOP",
    hosts: ["sooplive.co.kr", "sooplive.com", "afreecatv.com"],
    apiPatterns: ["live.sooplive.co.kr", "api.sooplive.com", "afreeca", "getLive"],
    keywords: ["BROAD_NO", "BNO", "TITLE_NO"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      const segs = String(pathname || "").split("/").filter(Boolean);
      const skip = /* @__PURE__ */ new Set(["directory", "browse", "following", "ranking", "search", "schedule", "category"]);
      if (segs.length === 0 || skip.has(segs[0].toLowerCase())) {
        return { kind: "feed", username: "", itemId: "" };
      }
      if (segs[0].toLowerCase() === "player" && segs[1]) {
        return { kind: "post", username: "soop_vod", itemId: segs[1] };
      }
      if (segs[0].toLowerCase() === "station" && segs[1]) {
        return { kind: "post", username: segs[1], itemId: segs[3] || segs[2] || "" };
      }
      return { kind: "live", username: segs[0], itemId: segs[1] || "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => firstMatchingText([".bj_name", ".streamer-name", '[class*="StreamerName"]', "h1"], "soop_channel"),
    extractDomFallback: (card, itemId, username) => collectHttpMp4DomFallback("soop", itemId, username)
  };
  var chzzkAdapter = {
    id: "chzzk",
    code: "CHZ",
    name: "CHZZK",
    folderName: "CHZZK",
    hosts: ["chzzk.naver.com"],
    apiPatterns: ["api.chzzk.naver.com/service/", "live-detail", "/videos/"],
    keywords: ["livePlaybackJson", "videoNo", "vodStatus"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      const segs = String(pathname || "").split("/").filter(Boolean);
      if (segs[0] === "live" && segs[1]) {
        return { kind: "live", username: segs[1], itemId: segs[1] };
      }
      if ((segs[0] === "video" || segs[0] === "clips") && segs[1]) {
        return { kind: "post", username: "chzzk", itemId: segs[1] };
      }
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: () => firstMatchingText([
      '[class*="live_information_channel_name"]',
      '[class*="video_card_channel"]',
      '[class*="channel_name"]',
      "h2",
      "h1"
    ], "chzzk_channel"),
    extractDomFallback: (card, itemId, username) => collectHttpMp4DomFallback("chzzk", itemId, username)
  };

  // src/platforms/adapters/discord_steam.js
  function detectDiscordChannelName() {
    if (typeof document === "undefined") return "discord_channel";
    const selectors = ['h1[class*="title"]', '[class*="channelName"]', 'header [class*="name"]', "title"];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").trim().replace(/^#\s*/, "").replace(/\s*\|\s*Discord.*$/i, "");
      if (txt && txt.length <= 64) return txt;
    }
    return "discord_channel";
  }
  function isMediaUrlOrMime(url, contentType = "") {
    const ct = String(contentType || "").toLowerCase();
    if (ct.startsWith("image/") || ct.startsWith("video/")) return true;
    return /\.(?:png|jpe?g|webp|gif|mp4|mov|webm)(?:\?|$)/i.test(String(url || ""));
  }
  function extractDiscordRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 10 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractDiscordRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    if (obj.id && Array.isArray(obj.attachments) && obj.attachments.length > 0) {
      const items = [];
      for (const att of obj.attachments) {
        const url = String(att?.url || att?.proxy_url || "").trim();
        if (!/^https?:\/\//i.test(url) || !isMediaUrlOrMime(url, att?.content_type)) continue;
        const isVideo = String(att?.content_type || "").toLowerCase().startsWith("video/") || /\.(?:mp4|mov|webm)(?:\?|$)/i.test(url);
        items.push({
          index: items.length,
          pk: String(att.id || `${obj.id}_${items.length + 1}`),
          kind: isVideo ? "video" : "image",
          url,
          thumb: String(att.proxy_url || url),
          takenAt: obj.timestamp ? Math.floor(Date.parse(obj.timestamp) / 1e3) || 0 : 0
        });
      }
      if (items.length > 0) {
        const author = String(obj.author?.username || "discord_user").trim();
        out.push({
          id: String(obj.id),
          username: author,
          postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
          takenAt: items[0].takenAt,
          items
        });
        return out;
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractDiscordRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  var discordAdapter = {
    id: "discord",
    code: "DC",
    name: "Discord",
    folderName: "Discord",
    hosts: ["discord.com"],
    apiPatterns: ["/api/v9/channels/", "/api/v10/channels/", "/messages"],
    keywords: ["attachments", "proxy_url", "cdn.discordapp.com"],
    cardSelector: "",
    preferInPageBlobFetch: true,
    extractRecordsFromJson: extractDiscordRecordsFromJson,
    parseRoute(pathname) {
      const segs = String(pathname || "").split("/").filter(Boolean);
      if (segs[0] === "channels" && segs[1]) {
        return {
          kind: "chat",
          username: detectDiscordChannelName(),
          itemId: segs[2] || segs[1]
        };
      }
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: detectDiscordChannelName,
    extractDomFallback(card, itemId, username) {
      if (typeof document === "undefined") return null;
      const scope = card || document;
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      for (const v of scope.querySelectorAll("video")) {
        const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
        if (!src || !/^https?:\/\//i.test(src) || seen.has(src)) continue;
        seen.add(src);
        items.push({ index: items.length, pk: `dc_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
      }
      for (const a of scope.querySelectorAll('a[href*="cdn.discordapp.com/attachments"], a[href*="media.discordapp.net/attachments"]')) {
        const href = a.href || "";
        if (!href || seen.has(href) || !isMediaUrlOrMime(href)) continue;
        seen.add(href);
        const isVideo = /\.(?:mp4|mov|webm)(?:\?|$)/i.test(href);
        items.push({ index: items.length, pk: `dc_a_${items.length + 1}`, kind: isVideo ? "video" : "image", url: href, thumb: href, takenAt: 0 });
      }
      for (const img of scope.querySelectorAll("img")) {
        const src = img.currentSrc || img.src || "";
        if (!src || seen.has(src) || src.startsWith("data:")) continue;
        if (/\/(?:avatars|emojis|stickers|icons)\//i.test(src)) continue;
        const r = img.getBoundingClientRect();
        if (r.width < 140 || r.height < 140) continue;
        const fullSrc = src.replace(/([?&])(width|height)=\d+/gi, "").replace(/[?&]$/, "");
        seen.add(src);
        items.push({ index: items.length, pk: `dc_i_${items.length + 1}`, kind: "image", url: fullSrc, thumb: src, takenAt: 0 });
      }
      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || detectDiscordChannelName(),
        postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
        takenAt: 0,
        items
      };
    }
  };
  function detectSteamContextName() {
    if (typeof document === "undefined") return "steam_media";
    const selectors = ["#appHubAppName", ".apphub_AppName", ".broadcast_channel_name", ".workshopItemTitle", "h1"];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").trim();
      if (txt && txt.length <= 80) return txt;
    }
    return "steam_media";
  }
  var steamAdapter = {
    id: "steam",
    code: "STM",
    name: "Steam",
    folderName: "Steam",
    hosts: ["steamcommunity.com", "store.steampowered.com"],
    apiPatterns: ["/broadcast/getbroadcastmpd/", "appdetails"],
    keywords: ["steamstatic", "steamusercontent"],
    cardSelector: "",
    extractRecordsFromJson: () => [],
    parseRoute(pathname) {
      const segs = String(pathname || "").split("/").filter(Boolean);
      if (segs[0] === "broadcast" && segs[1] === "watch" && segs[2]) {
        return { kind: "live", username: segs[2], itemId: segs[2] };
      }
      if (segs[0] === "app" && segs[1]) {
        return { kind: "post", username: detectSteamContextName(), itemId: segs[1] };
      }
      if (segs[0] === "sharedfiles" || segs[0] === "id" || segs[0] === "profiles") {
        return { kind: "post", username: detectSteamContextName(), itemId: segs[1] || "" };
      }
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard: () => "",
    extractUserFromCard: detectSteamContextName,
    extractDomFallback(card, itemId, username) {
      if (typeof document === "undefined") return null;
      const scope = card || document;
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      for (const v of scope.querySelectorAll("video")) {
        const mp4 = v.dataset?.mp4Source || v.querySelector('source[type="video/mp4"]')?.src || v.currentSrc || v.src || "";
        const webm = v.dataset?.webmSource || v.querySelector('source[type="video/webm"]')?.src || "";
        const src = mp4 || webm;
        if (!src || !/^https?:\/\//i.test(src) || /\.m3u8(\?|$)/i.test(src) || seen.has(src)) continue;
        seen.add(src);
        items.push({ index: items.length, pk: `stm_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
      }
      for (const a of scope.querySelectorAll('a.highlight_screenshot_link[href], a[href*="steamusercontent.com"]')) {
        const href = a.href || "";
        if (!/^https?:\/\//i.test(href) || seen.has(href)) continue;
        seen.add(href);
        items.push({ index: items.length, pk: `stm_s_${items.length + 1}`, kind: "image", url: href, thumb: href, takenAt: 0 });
      }
      for (const img of scope.querySelectorAll("img")) {
        const src = img.currentSrc || img.src || "";
        if (!/^https?:\/\//i.test(src) || seen.has(src) || /\/avatars\//i.test(src)) continue;
        const r = img.getBoundingClientRect();
        if (r.width < 220 || r.height < 140) continue;
        seen.add(src);
        items.push({ index: items.length, pk: `stm_i_${items.length + 1}`, kind: "image", url: src, thumb: src, takenAt: 0 });
      }
      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || detectSteamContextName(),
        postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
        takenAt: 0,
        items
      };
    }
  };

  // src/platforms/adapters/youtube.js
  var log3 = createLogger("youtube");
  var scannedGlobals = /* @__PURE__ */ new WeakSet();
  var capturedStreamsByItag = /* @__PURE__ */ new Map();
  var ITAG_META = {
    18: { height: 360, fps: 30, ext: "mp4", isCombined: true, isAudio: false, label: "360p · MP4 (Video+Audio)" },
    22: { height: 720, fps: 30, ext: "mp4", isCombined: true, isAudio: false, label: "720p · MP4 (Video+Audio)" },
    133: { height: 240, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "240p · MP4 (Video Only)" },
    134: { height: 360, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "360p · MP4 (Video Only)" },
    135: { height: 480, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "480p · MP4 (Video Only)" },
    136: { height: 720, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "720p · MP4 (Video Only)" },
    137: { height: 1080, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "1080p · MP4 (Video Only)" },
    160: { height: 144, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "144p · MP4 (Video Only)" },
    298: { height: 720, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "720p60 · MP4 (Video Only)" },
    299: { height: 1080, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "1080p60 · MP4 (Video Only)" },
    394: { height: 144, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "144p · AV1 MP4 (Video Only)" },
    395: { height: 240, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "240p · AV1 MP4 (Video Only)" },
    396: { height: 360, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "360p · AV1 MP4 (Video Only)" },
    397: { height: 480, fps: 30, ext: "mp4", isCombined: false, isAudio: false, label: "480p · AV1 MP4 (Video Only)" },
    398: { height: 720, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "720p · AV1 MP4 (Video Only)" },
    399: { height: 1080, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "1080p · AV1 MP4 (Video Only)" },
    400: { height: 1440, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "1440p · AV1 MP4 (Video Only)" },
    401: { height: 2160, fps: 60, ext: "mp4", isCombined: false, isAudio: false, label: "2160p · AV1 MP4 (Video Only)" },
    242: { height: 240, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "240p · WEBM (Video Only)" },
    243: { height: 360, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "360p · WEBM (Video Only)" },
    244: { height: 480, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "480p · WEBM (Video Only)" },
    247: { height: 720, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "720p · WEBM (Video Only)" },
    248: { height: 1080, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "1080p · WEBM (Video Only)" },
    271: { height: 1440, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "1440p · WEBM (Video Only)" },
    313: { height: 2160, fps: 30, ext: "webm", isCombined: false, isAudio: false, label: "2160p · WEBM (Video Only)" },
    302: { height: 720, fps: 60, ext: "webm", isCombined: false, isAudio: false, label: "720p60 · WEBM (Video Only)" },
    303: { height: 1080, fps: 60, ext: "webm", isCombined: false, isAudio: false, label: "1080p60 · WEBM (Video Only)" },
    308: { height: 1440, fps: 60, ext: "webm", isCombined: false, isAudio: false, label: "1440p60 · WEBM (Video Only)" },
    315: { height: 2160, fps: 60, ext: "webm", isCombined: false, isAudio: false, label: "2160p60 · WEBM (Video Only)" },
    139: { height: 0, fps: 0, ext: "m4a", isCombined: false, isAudio: true, label: "Audio · M4A (48kbps)" },
    140: { height: 0, fps: 0, ext: "m4a", isCombined: false, isAudio: true, label: "Audio · M4A (128kbps)" },
    141: { height: 0, fps: 0, ext: "m4a", isCombined: false, isAudio: true, label: "Audio · M4A (256kbps)" },
    249: { height: 0, fps: 0, ext: "webm", isCombined: false, isAudio: true, label: "Audio · WEBM (50kbps)" },
    250: { height: 0, fps: 0, ext: "webm", isCombined: false, isAudio: true, label: "Audio · WEBM (70kbps)" },
    251: { height: 0, fps: 0, ext: "webm", isCombined: false, isAudio: true, label: "Audio · WEBM (160kbps)" }
  };
  function cleanVideoPlaybackUrl(rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (!/\.googlevideo\.com$/i.test(u.hostname) || !u.pathname.includes("/videoplayback")) return null;
      const itag = Number(u.searchParams.get("itag") || 0);
      if (!itag) return null;
      const clen = Number(u.searchParams.get("clen") || 0);
      const mime = u.searchParams.get("mime") || "";
      const ei = u.searchParams.get("ei") || "";
      for (const param of ["range", "rn", "rbuf", "ump", "srfvp", "rq"]) {
        u.searchParams.delete(param);
      }
      return { itag, url: u.toString(), clen, mime, ei, ts: Date.now() };
    } catch {
      return null;
    }
  }
  function extractJsonObjectAfterMarker(text, marker) {
    const idx = text.indexOf(marker);
    if (idx === -1) return null;
    let i = idx + marker.length;
    while (i < text.length && text[i] !== "{") i++;
    if (i >= text.length) return null;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let j = i; j < text.length; j++) {
      const ch = text[j];
      if (inStr) {
        if (esc) {
          esc = false;
        } else if (ch === "\\") {
          esc = true;
        } else if (ch === '"') {
          inStr = false;
        }
        continue;
      }
      if (ch === '"') {
        inStr = true;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(i, j + 1));
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }
  function upgradeGoogleImageUrl(url) {
    const s = String(url || "").trim();
    if (!s) return "";
    if (/yt3\.(?:ggpht|googleusercontent)\.com/i.test(s)) {
      return s.replace(/=[sw]\d+(?:-[a-z0-9-]+)*$/i, "=s0");
    }
    return s;
  }
  function detectYouTubeChannelName() {
    if (typeof document === "undefined") return "youtube_channel";
    const selectors = [
      "#owner #channel-name a",
      "ytd-video-owner-renderer #channel-name a",
      "ytd-reel-player-header-renderer #channel-name a",
      "ytd-channel-name a",
      "#author-text span"
    ];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || "").trim();
      if (txt && txt.length <= 64) return txt;
    }
    return "youtube_channel";
  }
  function isLivePlayerActiveDom() {
    if (typeof document === "undefined") return false;
    if (document.querySelector(".html5-video-player.ytp-live")) return true;
    const badge = document.querySelector(".ytp-live-badge");
    if (badge && !badge.disabled && badge.offsetParent !== null) return true;
    return Boolean(document.querySelector("iframe#chatframe"));
  }
  function extractYouTubeRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
    if (!obj || typeof obj !== "object" || depth > 14 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) extractYouTubeRecordsFromJson(obj[i], out, depth + 1, seen);
      return out;
    }
    if (obj.backstagePostRenderer && typeof obj.backstagePostRenderer === "object") {
      const post = obj.backstagePostRenderer;
      const postId = String(post.postId || "").trim();
      const author = String(post.authorText?.runs?.[0]?.text || "youtube_community").trim();
      const att = post.backstageAttachment || {};
      const items = [];
      const multiImgs = att.postMultiImageRenderer?.images;
      if (Array.isArray(multiImgs) && multiImgs.length > 0) {
        for (const entry of multiImgs) {
          const thumbs = entry?.backstageImageRenderer?.image?.thumbnails;
          const best = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : "";
          const hi = upgradeGoogleImageUrl(best);
          if (hi) {
            items.push({ index: items.length, pk: `${postId}_${items.length + 1}`, kind: "image", url: hi, thumb: best || hi, takenAt: 0 });
          }
        }
      } else if (att.backstageImageRenderer?.image?.thumbnails) {
        const thumbs = att.backstageImageRenderer.image.thumbnails;
        const best = thumbs[thumbs.length - 1]?.url || "";
        const hi = upgradeGoogleImageUrl(best);
        if (hi) {
          items.push({ index: 0, pk: `${postId}_1`, kind: "image", url: hi, thumb: best || hi, takenAt: 0 });
        }
      }
      if (postId && items.length > 0) {
        out.push({
          id: postId,
          username: author,
          postType: items.length > 1 ? "carousel" : "post",
          takenAt: 0,
          items
        });
      }
    }
    if (obj.videoDetails && obj.videoDetails.videoId) {
      const vd = obj.videoDetails;
      const vid = String(vd.videoId).trim();
      const author = String(vd.author || "youtube_channel").trim();
      const thumbs = Array.isArray(vd.thumbnail?.thumbnails) ? vd.thumbnail.thumbnails : [];
      const bestThumb = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      const items = [];
      const seenUrls = /* @__PURE__ */ new Set();
      const formats = Array.isArray(obj.streamingData?.formats) ? obj.streamingData.formats : [];
      const adaptive = Array.isArray(obj.streamingData?.adaptiveFormats) ? obj.streamingData.adaptiveFormats : [];
      const formatShortSize = (bytes) => {
        const n = Number(bytes);
        if (!Number.isFinite(n) || n <= 0) return "";
        if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
        if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
        if (n >= 1024) return `${Math.round(n / 1024)} KB`;
        return `${n} B`;
      };
      const parseFmtMeta = (f, isCombined) => {
        const mime = String(f?.mimeType || "").toLowerCase();
        const isAudio = mime.startsWith("audio/");
        const ext = mime.includes("webm") ? "webm" : isAudio ? "m4a" : "mp4";
        const height = Number(f.height) || 0;
        const fps = Number(f.fps) || 0;
        const qLabel = f.qualityLabel || (height ? `${height}p${fps >= 50 ? fps : ""}` : "");
        const kbps = f.bitrate ? `${Math.round(Number(f.bitrate) / 1e3)}kbps` : "";
        const sizeText = formatShortSize(f.contentLength);
        const label = isAudio ? `Audio · ${ext.toUpperCase()}${kbps ? ` (${kbps})` : ""}${sizeText ? ` · ${sizeText}` : ""}` : `${qLabel || "Video"} · ${ext.toUpperCase()}${isCombined ? " (Video+Audio)" : " (Video Only)"}${sizeText ? ` · ${sizeText}` : ""}`;
        return { isAudio, ext, label, height, fps, bitrate: Number(f.bitrate) || 0 };
      };
      const directCombined = formats.filter((f) => typeof f?.url === "string" && f.url.startsWith("https://")).sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0) || (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
      for (const f of directCombined) {
        if (seenUrls.has(f.url)) continue;
        seenUrls.add(f.url);
        const { ext, label, height, fps, bitrate } = parseFmtMeta(f, true);
        items.push({
          index: items.length,
          pk: `${vid}_f${f.itag || items.length}`,
          kind: "video",
          ext,
          label,
          itag: f.itag || 0,
          height,
          fps,
          bitrate,
          isCombined: true,
          url: f.url,
          thumb: bestThumb,
          takenAt: 0
        });
      }
      const directAdaptiveVideo = adaptive.filter((f) => typeof f?.url === "string" && f.url.startsWith("https://") && /^video\//i.test(String(f.mimeType || ""))).sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0) || (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
      for (const f of directAdaptiveVideo) {
        if (seenUrls.has(f.url)) continue;
        seenUrls.add(f.url);
        const { ext, label, height, fps, bitrate } = parseFmtMeta(f, false);
        items.push({
          index: items.length,
          pk: `${vid}_v${f.itag || items.length}`,
          kind: "video",
          ext,
          label,
          itag: f.itag || 0,
          height,
          fps,
          bitrate,
          isCombined: false,
          url: f.url,
          thumb: bestThumb,
          takenAt: 0
        });
      }
      const directAdaptiveAudio = adaptive.filter((f) => typeof f?.url === "string" && f.url.startsWith("https://") && /^audio\//i.test(String(f.mimeType || ""))).sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
      for (const f of directAdaptiveAudio.slice(0, 3)) {
        if (seenUrls.has(f.url)) continue;
        seenUrls.add(f.url);
        const { ext, label, bitrate } = parseFmtMeta(f, false);
        items.push({
          index: items.length,
          pk: `${vid}_a${f.itag || items.length}`,
          kind: "video",
          ext,
          label,
          itag: f.itag || 0,
          height: 0,
          fps: 0,
          bitrate,
          isAudio: true,
          url: f.url,
          thumb: bestThumb,
          takenAt: 0
        });
      }
      if (bestThumb) {
        items.push({
          index: items.length,
          pk: `${vid}_cover`,
          kind: "image",
          ext: "jpg",
          label: "Cover · MaxRes JPG",
          url: `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`,
          thumb: bestThumb,
          takenAt: 0
        });
      }
      if (items.length > 0) {
        out.push({
          id: vid,
          username: author,
          postType: vd.isLiveContent || vd.isLive ? "live" : "video",
          takenAt: 0,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") extractYouTubeRecordsFromJson(val, out, depth + 1, seen);
    }
    return out;
  }
  function mergeYouTubeRecords(records, vid) {
    const valid = (Array.isArray(records) ? records : []).filter((r) => r && Array.isArray(r.items) && r.items.length > 0);
    if (valid.length === 0) return null;
    const base = valid.find((r) => r.id === vid) || valid[0];
    const byKey = /* @__PURE__ */ new Map();
    let coverItem = null;
    for (const rec of valid) {
      for (const item of rec.items) {
        if (!item?.url) continue;
        if (item.kind === "image") {
          if (!coverItem) coverItem = { ...item };
          continue;
        }
        const key = item.isAudio ? `audio:${item.ext}:${item.itag || item.bitrate || item.url}` : `video:${item.height || 0}:${item.fps || 0}:${item.ext}:${item.isCombined ? "c" : "a"}`;
        const prev = byKey.get(key);
        if (!prev || (Number(item.bitrate) || 0) > (Number(prev.bitrate) || 0)) {
          byKey.set(key, { ...item });
        }
      }
    }
    const videos = [];
    const audios = [];
    for (const item of byKey.values()) {
      if (item.isAudio || item.ext === "m4a") audios.push(item);
      else videos.push(item);
    }
    videos.sort((a, b) => {
      const hd = (Number(b.height) || 0) - (Number(a.height) || 0);
      if (hd !== 0) return hd;
      if (Boolean(b.isCombined) !== Boolean(a.isCombined)) return b.isCombined ? 1 : -1;
      if (b.ext === "mp4" !== (a.ext === "mp4")) return b.ext === "mp4" ? 1 : -1;
      const fd = (Number(b.fps) || 0) - (Number(a.fps) || 0);
      if (fd !== 0) return fd;
      return (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
    });
    audios.sort((a, b) => {
      if (b.ext === "m4a" !== (a.ext === "m4a")) return b.ext === "m4a" ? 1 : -1;
      return (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0);
    });
    if (videos.length > 0) {
      const bestVid = videos.find((v) => v.ext === "mp4") || videos[0];
      bestVid.recommended = true;
    }
    const merged = [...videos, ...audios.slice(0, 3)];
    if (coverItem) merged.push(coverItem);
    const items = merged.map((it, idx) => ({ ...it, index: idx }));
    return {
      id: vid || base.id,
      username: base.username || "youtube_channel",
      postType: base.postType || "video",
      takenAt: base.takenAt || 0,
      items
    };
  }
  var youtubeAdapter = {
    id: "youtube",
    code: "YT",
    name: "YouTube",
    folderName: "YouTube",
    alwaysResolveMulti: true,
    preferInPageBlobFetch: true,
    hosts: ["youtube.com", "youtu.be"],
    apiPatterns: ["/youtubei/v1/player", "/youtubei/v1/browse", "/youtubei/v1/next"],
    keywords: ["streamingData", "backstagePostRenderer", "videoDetails", "postMultiImageRenderer"],
    cardSelector: "ytd-backstage-post-thread-renderer, ytd-reel-video-renderer, ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, #movie_player",
    extractRecordsFromJson: extractYouTubeRecordsFromJson,
    onNetworkUrl(rawUrl) {
      if (!rawUrl || !rawUrl.includes("googlevideo.com/videoplayback")) return;
      const parsed = cleanVideoPlaybackUrl(rawUrl);
      if (!parsed) return;
      capturedStreamsByItag.set(parsed.itag, parsed);
      if (capturedStreamsByItag.size > 40) {
        const oldest = capturedStreamsByItag.keys().next().value;
        if (oldest !== void 0) capturedStreamsByItag.delete(oldest);
      }
    },
    scanPageGlobals(ingestJson) {
      if (typeof window === "undefined" || typeof ingestJson !== "function") return;
      if (window.ytInitialPlayerResponse && typeof window.ytInitialPlayerResponse === "object" && !scannedGlobals.has(window.ytInitialPlayerResponse)) {
        scannedGlobals.add(window.ytInitialPlayerResponse);
        ingestJson(window.ytInitialPlayerResponse);
      }
      if (window.ytInitialData && typeof window.ytInitialData === "object" && !scannedGlobals.has(window.ytInitialData)) {
        scannedGlobals.add(window.ytInitialData);
        ingestJson(window.ytInitialData);
      }
    },
    parseRoute(pathname, search = "") {
      const p = String(pathname || "");
      const segs = p.split("/").filter(Boolean);
      const params = new URLSearchParams(String(search || ""));
      const qv = params.get("v") || "";
      if (segs[0] === "live" && segs[1]) {
        return { kind: "live", username: detectYouTubeChannelName(), itemId: segs[1] };
      }
      if (segs[0] === "shorts" && segs[1]) {
        return { kind: "post", username: detectYouTubeChannelName(), itemId: segs[1] };
      }
      if (segs[0] === "post" && segs[1]) {
        return { kind: "post", username: detectYouTubeChannelName(), itemId: segs[1] };
      }
      if (p.startsWith("/watch") && qv) {
        if (isLivePlayerActiveDom()) {
          return { kind: "live", username: detectYouTubeChannelName(), itemId: qv };
        }
        return { kind: "post", username: detectYouTubeChannelName(), itemId: qv };
      }
      if (segs[0]?.startsWith("@")) {
        if (segs[1] === "live") {
          return { kind: "live", username: segs[0], itemId: qv || segs[0] };
        }
        return { kind: "feed", username: segs[0], itemId: "" };
      }
      return { kind: "feed", username: "", itemId: "" };
    },
    extractIdFromCard(card) {
      if (!card) return "";
      const postLink = card.querySelector?.('a[href*="/post/"]');
      if (postLink) {
        const m = (postLink.getAttribute("href") || "").match(/\/post\/([A-Za-z0-9_-]+)/);
        if (m?.[1]) return m[1];
      }
      const shortLink = card.querySelector?.('a[href*="/shorts/"], a[href*="watch?v="]');
      if (shortLink) {
        const href = shortLink.getAttribute("href") || "";
        const sm = href.match(/\/shorts\/([A-Za-z0-9_-]{6,})/) || href.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
        if (sm?.[1]) return sm[1];
      }
      const attrId = card.getAttribute?.("data-video-id") || card.getAttribute?.("video-id") || card.querySelector?.("[data-video-id]")?.getAttribute("data-video-id");
      if (attrId && /^[A-Za-z0-9_-]{11}$/.test(attrId)) return attrId;
      const playerEl = card.id === "movie_player" ? card : card.querySelector?.("#movie_player");
      if (playerEl && typeof playerEl.getVideoData === "function") {
        const pid = playerEl.getVideoData()?.video_id;
        if (pid && /^[A-Za-z0-9_-]{11}$/.test(pid)) return pid;
      }
      if (typeof window !== "undefined" && (card.id === "movie_player" || card.matches?.("ytd-reel-video-renderer"))) {
        const p = window.location.pathname;
        const sm = p.match(/\/shorts\/([A-Za-z0-9_-]{6,})/) || window.location.search.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
        if (sm?.[1]) return sm[1];
      }
      const thumbImg = card.querySelector?.('img[src*="i.ytimg.com/vi/"]');
      if (thumbImg) {
        const tm = (thumbImg.getAttribute("src") || "").match(/\/vi\/([A-Za-z0-9_-]{11})\//);
        if (tm?.[1]) return tm[1];
      }
      return "";
    },
    extractUserFromCard(card) {
      if (!card) return detectYouTubeChannelName();
      const el = card.querySelector("#author-text span, ytd-channel-name a, #channel-name a");
      return (el?.textContent || "").trim() || detectYouTubeChannelName();
    },
    getButtonHost(card) {
      if (!card) return null;
      return card.querySelector("#content-attachment, #player-container, #body") || card;
    },
    extractDomFallback(card, itemId, username) {
      if (typeof document === "undefined") return null;
      const scope = card || document;
      const items = [];
      const seen = /* @__PURE__ */ new Set();
      for (const img of scope.querySelectorAll("ytd-backstage-image-renderer img, #content-attachment img")) {
        const raw = img.currentSrc || img.src || "";
        const src = upgradeGoogleImageUrl(raw);
        if (!src || !/^https?:\/\//i.test(src) || seen.has(src)) continue;
        seen.add(src);
        items.push({ index: items.length, pk: `yt_img_${items.length + 1}`, kind: "image", url: src, thumb: raw, takenAt: 0 });
      }
      for (const v of scope.querySelectorAll("video")) {
        const src = v.currentSrc || v.src || "";
        if (!src || !/^https?:\/\//i.test(src) || seen.has(src)) continue;
        seen.add(src);
        items.push({ index: items.length, pk: itemId || `yt_v_${items.length + 1}`, kind: "video", url: src, thumb: v.poster || "", takenAt: 0 });
      }
      if (items.length === 0 && itemId && /^[A-Za-z0-9_-]{11}$/.test(itemId)) {
        items.push({
          index: 0,
          pk: `${itemId}_cover`,
          kind: "image",
          url: `https://i.ytimg.com/vi/${itemId}/maxresdefault.jpg`,
          thumb: `https://i.ytimg.com/vi/${itemId}/hqdefault.jpg`,
          takenAt: 0
        });
      }
      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || detectYouTubeChannelName(),
        postType: items.length > 1 ? "carousel" : items[0].kind === "video" ? "video" : "post",
        takenAt: 0,
        items
      };
    },
    async resolveOnDemand(itemId) {
      const vid = String(itemId || "").trim();
      if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return null;
      const collected = [];
      const formatMetaByItag = /* @__PURE__ */ new Map();
      const recordFormatMeta = (resp) => {
        const allFmts = [
          ...Array.isArray(resp?.streamingData?.formats) ? resp.streamingData.formats : [],
          ...Array.isArray(resp?.streamingData?.adaptiveFormats) ? resp.streamingData.adaptiveFormats : []
        ];
        for (const f of allFmts) {
          if (f?.itag) formatMetaByItag.set(Number(f.itag), f);
        }
      };
      const apiKey = typeof window !== "undefined" && window.ytcfg?.get?.("INNERTUBE_API_KEY") || "";
      const endpointWithKey = apiKey ? `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false` : "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
      const endpointPlain = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
      if (typeof document !== "undefined") {
        const player = document.getElementById("movie_player");
        const liveResp = typeof player?.getPlayerResponse === "function" ? player.getPlayerResponse() : null;
        if (liveResp?.videoDetails?.videoId === vid) {
          recordFormatMeta(liveResp);
          collected.push(...extractYouTubeRecordsFromJson(liveResp));
        }
        if (typeof window !== "undefined" && window.ytInitialPlayerResponse?.videoDetails?.videoId === vid) {
          recordFormatMeta(window.ytInitialPlayerResponse);
          collected.push(...extractYouTubeRecordsFromJson(window.ytInitialPlayerResponse));
        }
      }
      const fetchInnerTubeClient = async (clientContext, { useKey = false, credentials = "omit" } = {}) => {
        const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 5e3) : null;
        try {
          const res = await fetch(useKey ? endpointWithKey : endpointPlain, {
            method: "POST",
            credentials,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              videoId: vid,
              contentCheckOk: true,
              racyCheckOk: true,
              context: { client: clientContext }
            }),
            ...ctrl ? { signal: ctrl.signal } : {}
          });
          if (!res.ok) return [];
          const json = await res.json();
          recordFormatMeta(json);
          return extractYouTubeRecordsFromJson(json);
        } catch (err) {
          log3.debug(`YouTube InnerTube ${clientContext.clientName} skipped`, err);
          return [];
        } finally {
          if (timer) clearTimeout(timer);
        }
      };
      const fetchWatchHtml = async () => {
        const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 5e3) : null;
        try {
          const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(vid)}`, {
            credentials: "include",
            ...ctrl ? { signal: ctrl.signal } : {}
          });
          if (!res.ok) return [];
          const html = await res.text();
          const parsed = extractJsonObjectAfterMarker(html, "ytInitialPlayerResponse = ");
          if (parsed) {
            recordFormatMeta(parsed);
            return extractYouTubeRecordsFromJson(parsed);
          }
        } catch (err) {
          log3.debug("YouTube watch HTML resolve skipped", err);
        } finally {
          if (timer) clearTimeout(timer);
        }
        return [];
      };
      const vrClient = {
        clientName: "ANDROID_VR",
        clientVersion: "1.60.19",
        deviceMake: "Oculus",
        deviceModel: "Quest 3",
        androidSdkVersion: 32,
        osName: "Android",
        osVersion: "12L",
        hl: "en",
        gl: "US"
      };
      const mwebClient = {
        clientName: "MWEB",
        clientVersion: "2.20250101.00.00",
        hl: "en",
        gl: "US"
      };
      const settled = await Promise.allSettled([
        fetchInnerTubeClient(vrClient, { useKey: false, credentials: "omit" }),
        fetchInnerTubeClient(vrClient, { useKey: false, credentials: "include" }),
        fetchInnerTubeClient(mwebClient, { useKey: true, credentials: "omit" }),
        fetchWatchHtml()
      ]);
      for (const s of settled) {
        if (s.status === "fulfilled" && Array.isArray(s.value)) {
          collected.push(...s.value);
        }
      }
      if (capturedStreamsByItag.size > 0) {
        const liveItems = [];
        const bestThumb = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        for (const [itag, cap] of capturedStreamsByItag.entries()) {
          if (Date.now() - cap.ts > 6e5) continue;
          const fmt = formatMetaByItag.get(itag);
          const meta = ITAG_META[itag];
          if (!fmt && Date.now() - cap.ts > 9e4) continue;
          const mime = String(fmt?.mimeType || cap.mime || "").toLowerCase();
          const isAudio = meta?.isAudio ?? mime.startsWith("audio/");
          const ext = meta?.ext || (mime.includes("webm") ? "webm" : isAudio ? "m4a" : "mp4");
          const height = Number(fmt?.height || meta?.height || 0);
          const fps = Number(fmt?.fps || meta?.fps || 0);
          const bitrate = Number(fmt?.bitrate || 0);
          const isCombined = Boolean(meta?.isCombined);
          const qLabel = fmt?.qualityLabel || (height ? `${height}p${fps >= 50 ? fps : ""}` : "");
          const clen = Number(fmt?.contentLength || cap.clen || 0);
          const sizeStr = clen >= 1048576 ? ` · ${(clen / 1048576).toFixed(1)} MB` : "";
          const label = meta?.label ? `${meta.label}${sizeStr}` : isAudio ? `Audio · ${ext.toUpperCase()}${sizeStr}` : `${qLabel || "Video"} · ${ext.toUpperCase()}${isCombined ? " (Video+Audio)" : " (Video Only)"}${sizeStr}`;
          liveItems.push({
            index: liveItems.length,
            pk: `${vid}_live_${itag}`,
            kind: "video",
            ext,
            label,
            itag,
            height,
            fps,
            bitrate,
            isCombined,
            isAudio,
            url: cap.url,
            thumb: bestThumb,
            takenAt: 0
          });
        }
        if (liveItems.length > 0) {
          collected.push({
            id: vid,
            username: detectYouTubeChannelName(),
            postType: "video",
            takenAt: 0,
            items: liveItems
          });
        }
      }
      return mergeYouTubeRecords(collected, vid);
    }
  };

  // src/platforms/adapters/suno.js
  var SUNO_UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  function inferSunoAudioExt(url) {
    const m = String(url || "").match(/\.(mp3|wav|m4a|ogg|aac|flac|opus)(?:[?#]|$)/i);
    return m ? m[1].toLowerCase() : "mp3";
  }
  function extractSunoUuid(input) {
    const m = String(input || "").match(SUNO_UUID_RE);
    return m ? m[0].toLowerCase() : "";
  }
  function parseIsoSeconds(val) {
    if (!val) return 0;
    if (typeof val === "number" && Number.isFinite(val)) {
      return val > 1e12 ? Math.floor(val / 1e3) : Math.floor(val);
    }
    const ms = Date.parse(String(val));
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1e3) : 0;
  }
  function pickAudioUrlFromClip(obj) {
    if (!obj || typeof obj !== "object") return "";
    if (typeof obj.audio_url === "string" && obj.audio_url.startsWith("http")) return obj.audio_url;
    if (typeof obj.mp3_url === "string" && obj.mp3_url.startsWith("http")) return obj.mp3_url;
    if (typeof obj.stream_url === "string" && obj.stream_url.startsWith("http")) return obj.stream_url;
    if (obj.media_urls && typeof obj.media_urls === "object") {
      for (const k of ["mp3", "m4a", "wav", "opus", "aac", "audio"]) {
        const candidate = obj.media_urls[k];
        if (typeof candidate === "string" && candidate.startsWith("http")) return candidate;
        if (candidate?.url && typeof candidate.url === "string") return candidate.url;
      }
    }
    return "";
  }
  function extractSunoRecordsFromJson(obj, out = [], depth = 0, seen = /* @__PURE__ */ new WeakSet(), seenIds = /* @__PURE__ */ new Set()) {
    if (!obj || typeof obj !== "object" || depth > 14 || seen.has(obj)) return out;
    seen.add(obj);
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        extractSunoRecordsFromJson(obj[i], out, depth + 1, seen, seenIds);
      }
      return out;
    }
    const clipObj = obj.clip && typeof obj.clip === "object" ? obj.clip : obj;
    const rawId = clipObj.id || clipObj.clip_id || obj.clip_id || "";
    const uuid = extractSunoUuid(rawId);
    const audioUrl = pickAudioUrlFromClip(clipObj) || (uuid && clipObj.status === "complete" ? `https://cdn1.suno.ai/${uuid}.mp3` : "");
    const videoUrl = typeof clipObj.video_url === "string" && clipObj.video_url.startsWith("http") ? clipObj.video_url : "";
    const thumbUrl = clipObj.image_large_url || clipObj.image_url || clipObj.avatar_image_url || "";
    if (uuid && (audioUrl || videoUrl) && !seenIds.has(uuid)) {
      seenIds.add(uuid);
      const title = String(clipObj.title || clipObj.metadata?.title || "").trim();
      const username = String(clipObj.handle || clipObj.display_name || clipObj.user?.handle || "suno_creator").trim();
      const takenAt = parseIsoSeconds(clipObj.created_at);
      const items = [];
      if (audioUrl) {
        const ext = inferSunoAudioExt(audioUrl);
        items.push({
          index: 0,
          pk: uuid,
          kind: "audio",
          ext,
          url: audioUrl,
          thumb: thumbUrl,
          label: title ? `${title} (${ext.toUpperCase()})` : `Audio (${ext.toUpperCase()})`,
          recommended: true,
          takenAt
        });
      }
      if (videoUrl) {
        items.push({
          index: items.length,
          pk: `${uuid}_vid`,
          kind: "video",
          ext: "mp4",
          url: videoUrl,
          thumb: thumbUrl,
          label: title ? `${title} (Video MP4)` : "Video + Cover (MP4)",
          takenAt
        });
      }
      if (thumbUrl && typeof thumbUrl === "string" && thumbUrl.startsWith("http")) {
        items.push({
          index: items.length,
          pk: `${uuid}_art`,
          kind: "image",
          ext: "jpg",
          url: thumbUrl,
          thumb: thumbUrl,
          label: title ? `${title} (Cover Art)` : "Cover Art",
          takenAt
        });
      }
      if (items.length > 0) {
        out.push({
          id: uuid,
          username,
          title,
          postType: "audio",
          takenAt,
          items
        });
      }
    }
    for (const k of Object.keys(obj)) {
      const val = obj[k];
      if (val && typeof val === "object") {
        extractSunoRecordsFromJson(val, out, depth + 1, seen, seenIds);
      }
    }
    return out;
  }
  function extractSunoRecordFromAudioUrl(url) {
    const cleanUrl = String(url || "").trim();
    if (!cleanUrl || !cleanUrl.startsWith("http")) return null;
    if (!/(\.(mp3|wav|m4a|ogg|aac|flac|opus)(?:[?#]|$)|audiopipe\.suno\.ai|cdn\d*\.suno\.ai)/i.test(cleanUrl)) {
      return null;
    }
    const uuid = extractSunoUuid(cleanUrl) || `suno_${Date.now()}`;
    const ext = inferSunoAudioExt(cleanUrl);
    return {
      id: uuid,
      username: "suno_creator",
      postType: "audio",
      takenAt: Math.floor(Date.now() / 1e3),
      items: [{
        index: 0,
        pk: uuid,
        kind: "audio",
        ext,
        url: cleanUrl,
        thumb: `https://cdn1.suno.ai/image_${uuid}.jpeg`,
        label: `Audio (${ext.toUpperCase()})`,
        recommended: true,
        takenAt: Math.floor(Date.now() / 1e3)
      }]
    };
  }
  var sunoAdapter = {
    id: "suno",
    code: "SN",
    name: "Suno",
    folderName: "Suno",
    hosts: ["suno.com", "suno.ai", "app.suno.ai"],
    apiPatterns: [
      "/api/feed",
      "/api/clip",
      "/api/playlist",
      "/api/gen",
      "/api/project",
      "/api/search",
      "/api/discover",
      "studio-api",
      "cdn1.suno.ai",
      "cdn2.suno.ai",
      "audiopipe.suno.ai"
    ],
    keywords: ["audio_url", "suno.ai", "suno.com", "clip_id", "major_model_version", "display_name"],
    cardSelector: '[data-clip-id], [data-testid*="clip" i], [data-testid*="song" i], div[role="row"]',
    preferInPageBlobFetch: false,
    extractRecordsFromJson: extractSunoRecordsFromJson,
    parseRoute(pathname) {
      const song = String(pathname || "").match(/^\/song\/([0-9a-f-]{36})/i);
      if (song) return { kind: "post", username: "suno", itemId: song[1].toLowerCase() };
      const profile = String(pathname || "").match(/^\/@([A-Za-z0-9._-]+)/);
      if (profile) return { kind: "profile", username: profile[1], itemId: "" };
      const playlist = String(pathname || "").match(/^\/playlist\/([0-9a-f-]{36})/i);
      if (playlist) return { kind: "feed", username: "playlist", itemId: "" };
      return { kind: "feed", username: "suno", itemId: "" };
    },
    async resolveOnDemand(itemId) {
      const uuid = extractSunoUuid(itemId);
      if (!uuid) return null;
      const endpoints = [
        `https://studio-api.prod.suno.com/api/clip/${uuid}`,
        `https://studio-api.suno.ai/api/clip/${uuid}`
      ];
      for (const ep of endpoints) {
        try {
          const resp = await fetch(ep, { credentials: "include" });
          if (resp.ok) {
            const json = await resp.json();
            const recs = extractSunoRecordsFromJson(json);
            if (recs[0]) return recs[0];
          }
        } catch (_) {
        }
      }
      return {
        id: uuid,
        username: "suno_creator",
        postType: "audio",
        takenAt: 0,
        items: [{
          index: 0,
          pk: uuid,
          kind: "audio",
          ext: "mp3",
          url: `https://cdn1.suno.ai/${uuid}.mp3`,
          thumb: `https://cdn1.suno.ai/image_${uuid}.jpeg`,
          label: "Audio (MP3)",
          recommended: true,
          takenAt: 0
        }]
      };
    },
    extractIdFromCard(card) {
      if (!card) return "";
      const direct = card.getAttribute?.("data-clip-id");
      if (direct) return extractSunoUuid(direct);
      const link = card.querySelector?.('a[href*="/song/"]');
      if (link) return extractSunoUuid(link.getAttribute("href") || link.href);
      const audio = card.querySelector?.("audio[src]");
      if (audio) return extractSunoUuid(audio.currentSrc || audio.src);
      return "";
    },
    extractUserFromCard(card) {
      const el = card?.querySelector?.('a[href^="/@"]');
      return (el?.textContent || "").trim().replace(/^@+/, "") || "suno_creator";
    },
    extractDomFallback(scope, itemId = "", fallbackUser = "suno_creator") {
      const audios = Array.from((scope && scope !== document ? scope : document).querySelectorAll("audio"));
      const allAudios = audios.length ? audios : Array.from(document.querySelectorAll("audio"));
      allAudios.sort((a, b) => (a.paused ? 1 : 0) - (b.paused ? 1 : 0));
      for (const audio of allAudios) {
        const src = audio.currentSrc || audio.src || audio.querySelector("source")?.src || "";
        if (src && src.startsWith("http")) {
          const uuid2 = extractSunoUuid(src) || extractSunoUuid(itemId) || `suno_${Date.now()}`;
          const ext = inferSunoAudioExt(src);
          return {
            id: uuid2,
            username: fallbackUser || "suno_creator",
            postType: "audio",
            takenAt: Math.floor(Date.now() / 1e3),
            items: [{
              index: 0,
              pk: uuid2,
              kind: "audio",
              ext,
              url: src,
              thumb: extractSunoUuid(src) ? `https://cdn1.suno.ai/image_${extractSunoUuid(src)}.jpeg` : "",
              label: `Audio (${ext.toUpperCase()})`,
              recommended: true,
              takenAt: Math.floor(Date.now() / 1e3)
            }]
          };
        }
      }
      const uuid = extractSunoUuid(itemId);
      if (uuid) {
        return {
          id: uuid,
          username: fallbackUser || "suno_creator",
          postType: "audio",
          takenAt: 0,
          items: [{
            index: 0,
            pk: uuid,
            kind: "audio",
            ext: "mp3",
            url: `https://cdn1.suno.ai/${uuid}.mp3`,
            thumb: `https://cdn1.suno.ai/image_${uuid}.jpeg`,
            label: "Audio (MP3)",
            recommended: true,
            takenAt: 0
          }]
        };
      }
      return null;
    }
  };

  // src/platforms/registry.js
  var ALL_PLATFORM_ADAPTERS = [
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
  function resolveAdapterForHost(hostname) {
    const host = String(hostname || "").toLowerCase().replace(/^www\./, "");
    if (!host) return null;
    for (const adapter2 of ALL_PLATFORM_ADAPTERS) {
      if (adapter2.hosts.some((h) => host === h || host.endsWith(`.${h}`))) {
        return adapter2;
      }
    }
    return null;
  }

  // src/platforms/main_entry.js
  var log4 = createLogger("platform-main");
  var adapter = resolveAdapterForHost(window.location.hostname);
  if (adapter && !window.__sspPlatformMainInitialized) {
    let scheduleNotify = function() {
      if (notifyTimer) return;
      notifyTimer = setTimeout(() => {
        notifyTimer = null;
        bridge.post("PL_VAULT_UPDATED", { count: recordsById.size, platform: adapter.id });
      }, 450);
    }, ingestJson = function(obj) {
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
        log4.debug(`JSON extract notice on ${adapter.id}`, err);
      }
    }, tryParseText = function(text) {
      if (!text || text.length < 40) return;
      if (adapter.keywords?.length > 0 && !adapter.keywords.some((kw) => text.includes(kw))) return;
      const cleaned = text.trim().replace(/^for\s*\(;;\);\s*/, "");
      if (!cleaned.startsWith("{") && !cleaned.startsWith("[")) return;
      try {
        ingestJson(JSON.parse(cleaned));
      } catch (err) {
        log4.debug(`JSON parse skipped on ${adapter.id}`, err);
      }
    }, scanSsrScripts = function() {
      if (typeof adapter.scanPageGlobals === "function") {
        adapter.scanPageGlobals(ingestJson);
      }
      if (!adapter.keywords?.length) return;
      for (const sc of document.querySelectorAll('script[type="application/json"], script#__NEXT_DATA__, script#__PWS_DATA__')) {
        if (scannedScripts.has(sc)) continue;
        scannedScripts.add(sc);
        if (sc.textContent && sc.textContent.length > 80) tryParseText(sc.textContent);
      }
    };
    window.__sspPlatformMainInitialized = true;
    installPiPPlaybackShield();
    const bridge = createWindowBridge("SSP_PLATFORM_BRIDGE", "MAIN", "data-ssp-platform-nonce");
    const recordsById = new LruMap(350);
    let notifyTimer = null;
    const scannedScripts = /* @__PURE__ */ new WeakSet();
    if (adapter.apiPatterns?.length > 0) {
      try {
        const origFetch = window.fetch.bind(window);
        window.fetch = async function(...args) {
          const response = await origFetch(...args);
          try {
            const reqUrl = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
            if (typeof adapter.onNetworkUrl === "function") {
              adapter.onNetworkUrl(reqUrl);
            }
            if (adapter.id === "suno") {
              const audioRec = extractSunoRecordFromAudioUrl(reqUrl);
              if (audioRec) recordsById.set(audioRec.id, recordsById.get(audioRec.id) || audioRec);
            }
            if (adapter.apiPatterns.some((p) => reqUrl.includes(p))) {
              const ct = (response.headers?.get("content-type") || "").toLowerCase();
              if (response.ok && response.body && !response.bodyUsed && ct.includes("json")) {
                response.clone().text().then(tryParseText).catch((err) => log4.debug("fetch clone skipped", err));
              }
            }
          } catch (err) {
            log4.debug("fetch tap inspect skipped", err);
          }
          return response;
        };
      } catch (err) {
        log4.warn(`fetch tap unavailable on ${adapter.id}`, err);
      }
      try {
        const origOpen = XMLHttpRequest.prototype.open;
        const origSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function(method, url, ...rest) {
          this.__sspPlUrl = typeof url === "string" ? url : "";
          return origOpen.call(this, method, url, ...rest);
        };
        XMLHttpRequest.prototype.send = function(...args) {
          const u = this.__sspPlUrl || "";
          if (typeof adapter.onNetworkUrl === "function") {
            adapter.onNetworkUrl(u);
          }
          if (adapter.id === "suno") {
            const audioRec = extractSunoRecordFromAudioUrl(u);
            if (audioRec) recordsById.set(audioRec.id, recordsById.get(audioRec.id) || audioRec);
          }
          if (adapter.apiPatterns.some((p) => u.includes(p))) {
            this.addEventListener("load", () => {
              if (!this.responseType || this.responseType === "text") tryParseText(this.responseText);
            });
          }
          return origSend.apply(this, args);
        };
      } catch (err) {
        log4.warn(`XHR tap unavailable on ${adapter.id}`, err);
      }
    }
    if (adapter.id === "suno") {
      document.addEventListener("play", (e) => {
        const target = e.target;
        if (target?.tagName === "AUDIO") {
          const src = target.currentSrc || target.src || "";
          const audioRec = extractSunoRecordFromAudioUrl(src);
          if (audioRec && !recordsById.has(audioRec.id)) {
            recordsById.set(audioRec.id, audioRec);
            scheduleNotify();
          }
        }
      }, true);
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        scanSsrScripts();
        setTimeout(scanSsrScripts, 1400);
      }, { once: true });
    } else {
      scanSsrScripts();
    }
    bridge.onMessage(async (type, payload) => {
      if (type === "PL_CMD_RESOLVE_ITEM") {
        const itemId = payload.itemId || "";
        scanSsrScripts();
        let rec = itemId ? recordsById.get(itemId) : null;
        const needsUpgrade = rec && rec.items?.[0]?.kind === "image" && rec.items[0].isExactOriginal === false;
        const needsMulti = Boolean(payload.preferMulti && rec && (adapter.alwaysResolveMulti || !rec.items || rec.items.length <= 1));
        if ((!rec || needsUpgrade || needsMulti || payload.forceResolve) && itemId && typeof adapter.resolveOnDemand === "function") {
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
        bridge.post("PL_MEDIA_RESOLVED", {
          requestId: payload.requestId,
          ok: Boolean(rec && (rec.items?.length > 0 || rec.redgifsSlug)),
          data: rec || null
        });
        return;
      }
      if (type === "PL_CMD_GET_ALL") {
        scanSsrScripts();
        const all = Array.from(recordsById.values()).slice(-30).reverse();
        bridge.post("PL_MEDIA_RESOLVED", { requestId: payload.requestId, ok: all.length > 0, data: all });
      }
    });
  }
})();
