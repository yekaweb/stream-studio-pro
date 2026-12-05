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

  // src/social/media_extractor.js
  var IG_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  function shortcodeToMediaId(shortcode) {
    if (!shortcode || typeof shortcode !== "string") return "";
    const clean = shortcode.trim().split("/")[0];
    let id = 0n;
    for (let i = 0; i < clean.length; i++) {
      const idx = IG_ALPHABET.indexOf(clean[i]);
      if (idx < 0) return "";
      id = id * 64n + BigInt(idx);
    }
    return id.toString();
  }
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

  // src/social/vault.js
  var log2 = createLogger("social-vault");
  function createMediaVault(onUpdate) {
    const postsByShortcode = new LruMap(300);
    const postsByPk = new LruMap(300);
    const storiesByUser = new LruMap(100);
    const storiesByHighlight = new LruMap(100);
    const storyItemByPk = new LruMap(500);
    const userIdsByUsername = new LruMap(500);
    function mergeRecord(existing, incoming) {
      if (!existing) return incoming;
      const existingBetter = existing.items.length > incoming.items.length || existing.items.length === incoming.items.length && existing.items.filter((x) => x.kind === "video").length > incoming.items.filter((x) => x.kind === "video").length;
      return {
        ...existing,
        ...incoming,
        username: incoming.username && incoming.username !== "creator" ? incoming.username : existing.username,
        shortcode: incoming.shortcode || existing.shortcode,
        pk: incoming.pk || existing.pk,
        needsFullFetch: existingBetter ? Boolean(existing.needsFullFetch) : Boolean(incoming.needsFullFetch),
        items: existingBetter ? existing.items : incoming.items
      };
    }
    function storePostRecord(record2) {
      if (!record2 || !record2.items?.length) return;
      if (record2.username && record2.userId && /^\d+$/.test(record2.userId)) {
        userIdsByUsername.set(record2.username.toLowerCase(), record2.userId);
      }
      if (record2.shortcode) {
        const merged = mergeRecord(postsByShortcode.get(record2.shortcode), record2);
        postsByShortcode.set(record2.shortcode, merged);
        if (merged.pk) postsByPk.set(merged.pk, merged);
      } else if (record2.pk) {
        postsByPk.set(record2.pk, mergeRecord(postsByPk.get(record2.pk), record2));
      }
      onUpdate?.();
    }
    function storeStoryTray(tray) {
      if (!tray || typeof tray !== "object" || !Array.isArray(tray.items) || tray.items.length === 0) return;
      const rawId = String(tray.id || "");
      const isHighlight = rawId.startsWith("highlight:") || tray.reel_type === "highlight_reel";
      const highlightId = isHighlight ? rawId.replace(/^highlight:/, "") : "";
      const username = (tray.user?.username || tray.owner?.username || "").trim();
      const userId = String(tray.user?.pk || tray.user?.id || tray.owner?.id || (!isHighlight ? rawId : "")).split("_")[0];
      const title = (tray.title || username || "Story").trim();
      if (username && userId && /^\d+$/.test(userId)) {
        userIdsByUsername.set(username.toLowerCase(), userId);
      }
      const items = tray.items.map((it, idx) => extractSingleItem(it, idx)).filter(Boolean);
      if (items.length === 0) return;
      const record2 = { id: rawId, isHighlight, highlightId, username: username || "story_media", userId, title, items };
      if (isHighlight && highlightId) {
        storiesByHighlight.set(highlightId, record2);
        items.forEach((item) => {
          if (item.pk) storyItemByPk.set(item.pk, { trayType: "highlight", trayKey: highlightId, item });
        });
      } else if (username) {
        const key = username.toLowerCase();
        storiesByUser.set(key, record2);
        items.forEach((item) => {
          if (item.pk) storyItemByPk.set(item.pk, { trayType: "user", trayKey: key, item });
        });
      }
      onUpdate?.();
    }
    function scanJsonTree(obj, depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
      if (!obj || typeof obj !== "object" || depth > 22 || seen.has(obj)) return;
      seen.add(obj);
      if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) scanJsonTree(obj[i], depth + 1, seen);
        return;
      }
      if (typeof obj.username === "string" && obj.username.length > 0 && (obj.pk || obj.id)) {
        const uid = String(obj.pk || obj.id).split("_")[0];
        if (/^\d{4,}$/.test(uid)) userIdsByUsername.set(obj.username.toLowerCase(), uid);
      }
      if (Array.isArray(obj.items) && obj.items.length > 0) {
        const looksLikeReelTray = Boolean(obj.reel_type) || String(obj.id || "").startsWith("highlight:") || obj.expiring_at !== void 0 || obj.items[0] && (obj.items[0].expiring_at !== void 0 || obj.items[0].story_cta !== void 0 || obj.items[0].is_reel_media === true);
        if (looksLikeReelTray) storeStoryTray(obj);
      }
      const hasMedia = Array.isArray(obj.carousel_media) || Array.isArray(obj.edge_sidecar_to_children?.edges) || Array.isArray(obj.video_versions) || Array.isArray(obj.image_versions2?.candidates) || typeof obj.video_url === "string" || typeof obj.display_url === "string";
      if (hasMedia && (typeof obj.code === "string" || typeof obj.shortcode === "string")) {
        const rec = normalizePostNode(obj);
        if (rec) storePostRecord(rec);
      }
      for (const k of Object.keys(obj)) {
        const val = obj[k];
        if (val && typeof val === "object") scanJsonTree(val, depth + 1, seen);
      }
    }
    function tryParseAndScanText(text) {
      if (!text || text.length < 40) return;
      if (!["image_versions2", "video_versions", "carousel_media", "display_url", "video_url", "reels_media"].some((kw) => text.includes(kw))) return;
      const cleaned = text.replace(/^for\s*\(;;\);\s*/, "");
      if (!cleaned.startsWith("{") && !cleaned.startsWith("[")) return;
      try {
        scanJsonTree(JSON.parse(cleaned));
      } catch (parseErr) {
        for (const line of cleaned.split("\n")) {
          const trimmed = line.trim();
          if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            try {
              scanJsonTree(JSON.parse(trimmed));
            } catch (lineErr) {
              log2.debug("Skipped non-JSON NDJSON line", lineErr);
            }
          }
        }
        log2.debug("Parsed as NDJSON fallback", parseErr);
      }
    }
    return {
      postsByShortcode,
      postsByPk,
      storiesByUser,
      storiesByHighlight,
      storyItemByPk,
      userIdsByUsername,
      storePostRecord,
      storeStoryTray,
      scanJsonTree,
      tryParseAndScanText
    };
  }

  // src/social/main_entry.js
  var log3 = createLogger("social-main");
  if (!window.__sspSocialMainInitialized) {
    let getCsrfToken = function() {
      const m = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
      return m ? decodeURIComponent(m[1]) : "";
    }, scanSsrScripts = function() {
      try {
        for (const sc of document.querySelectorAll('script[type="application/json"]')) {
          if (scannedScripts.has(sc)) continue;
          scannedScripts.add(sc);
          if (sc.textContent && sc.textContent.length > 100) vault.tryParseAndScanText(sc.textContent);
        }
      } catch (err) {
        log3.debug("SSR script scan error", err);
      }
    };
    window.__sspSocialMainInitialized = true;
    installPiPPlaybackShield();
    const IG_APP_ID = "936619743392459";
    const bridge = createWindowBridge("SSP_SOCIAL_BRIDGE", "MAIN", "data-ssp-social-nonce");
    let notifyTimer = null;
    const vault = createMediaVault(() => {
      if (notifyTimer) return;
      notifyTimer = setTimeout(() => {
        notifyTimer = null;
        bridge.post("IG_VAULT_UPDATED", {
          postCount: vault.postsByShortcode.size,
          storyTrayCount: vault.storiesByUser.size + vault.storiesByHighlight.size
        });
      }, 450);
    });
    const scannedScripts = /* @__PURE__ */ new WeakSet();
    async function apiFetchJson(url) {
      const headers = { "X-IG-App-ID": IG_APP_ID, "X-Requested-With": "XMLHttpRequest", Accept: "*/*" };
      const csrf = getCsrfToken();
      if (csrf) headers["X-CSRFToken"] = csrf;
      const resp = await fetch(url, { method: "GET", credentials: "include", headers });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      return JSON.parse(text.replace(/^for\s*\(;;\);\s*/, ""));
    }
    async function resolvePostOnDemand(shortcode, mediaIdHint = "", forceFull = false) {
      let cached = shortcode && vault.postsByShortcode.get(shortcode) || mediaIdHint && vault.postsByPk.get(mediaIdHint) || null;
      if (cached && !cached.needsFullFetch && !forceFull) return cached;
      scanSsrScripts();
      cached = shortcode && vault.postsByShortcode.get(shortcode) || mediaIdHint && vault.postsByPk.get(mediaIdHint) || cached;
      if (cached && !cached.needsFullFetch && (!forceFull || cached.items?.[0]?.kind === "video" || cached.items?.length > 1)) return cached;
      const mediaId = mediaIdHint || cached?.pk || shortcodeToMediaId(shortcode);
      if (mediaId) {
        try {
          const json = await apiFetchJson(`https://www.instagram.com/api/v1/media/${mediaId}/info/`);
          vault.scanJsonTree(json);
          const found = shortcode && vault.postsByShortcode.get(shortcode) || vault.postsByPk.get(mediaId);
          if (found && !found.needsFullFetch) return found;
          if (Array.isArray(json?.items) && json.items[0]) {
            const rec = normalizePostNode(json.items[0]);
            if (rec) {
              vault.storePostRecord(rec);
              return vault.postsByShortcode.get(rec.shortcode) || rec;
            }
          }
        } catch (err) {
          log3.debug("media info fallback skipped", err);
        }
      }
      if (shortcode) {
        try {
          const json = await apiFetchJson(`https://www.instagram.com/p/${encodeURIComponent(shortcode)}/?__a=1&__d=dis`);
          vault.scanJsonTree(json);
          const found = vault.postsByShortcode.get(shortcode);
          if (found && !found.needsFullFetch) return found;
        } catch (err) {
          log3.debug("shortcode json fallback skipped", err);
        }
        try {
          const htmlResp = await fetch(`https://www.instagram.com/p/${encodeURIComponent(shortcode)}/`, { credentials: "include" });
          if (htmlResp.ok) {
            const html = await htmlResp.text();
            const doc = new DOMParser().parseFromString(html, "text/html");
            for (const sc of doc.querySelectorAll('script[type="application/json"]')) {
              if (sc.textContent && sc.textContent.length > 100) vault.tryParseAndScanText(sc.textContent);
            }
            const found = vault.postsByShortcode.get(shortcode);
            if (found) return found;
          }
        } catch (err) {
          log3.debug("shortcode HTML fallback skipped", err);
        }
      }
      return shortcode && vault.postsByShortcode.get(shortcode) || cached || null;
    }
    async function resolveStoryOnDemand({ username = "", storyId = "", highlightId = "" }) {
      scanSsrScripts();
      if (highlightId && vault.storiesByHighlight.has(highlightId)) {
        return { tray: vault.storiesByHighlight.get(highlightId), activeStoryId: storyId };
      }
      if (storyId && vault.storyItemByPk.has(storyId)) {
        const ref = vault.storyItemByPk.get(storyId);
        const tray = ref.trayType === "highlight" ? vault.storiesByHighlight.get(ref.trayKey) : vault.storiesByUser.get(ref.trayKey);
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
          log3.debug("highlight fallback skipped", err);
        }
      }
      if (cleanUser) {
        try {
          let uid = vault.userIdsByUsername.get(cleanUser) || "";
          if (!uid) {
            const prof = await apiFetchJson(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(cleanUser)}`);
            uid = String(prof?.data?.user?.id || "").split("_")[0];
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
          log3.debug("story user fallback skipped", err);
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
          if (["/graphql", "/api/v1/", "__a=1", "reels_media", "/media/", "/clips/"].some((p) => reqUrl.includes(p))) {
            const ct = (response.headers?.get("content-type") || "").toLowerCase();
            if (response.ok && response.body && !response.bodyUsed && ct.includes("json")) {
              response.clone().text().then(vault.tryParseAndScanText).catch((err) => log3.debug("fetch clone skipped", err));
            }
          }
        } catch (err) {
          log3.debug("fetch tap inspection skipped", err);
        }
        return response;
      };
    } catch (err) {
      log3.warn("fetch tap unavailable", err);
    }
    try {
      const origOpen = XMLHttpRequest.prototype.open;
      const origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function(method, url, ...rest) {
        this.__sspUrl = typeof url === "string" ? url : "";
        return origOpen.call(this, method, url, ...rest);
      };
      XMLHttpRequest.prototype.send = function(...args) {
        const u = this.__sspUrl || "";
        if (["/graphql", "/api/v1/", "__a=1", "reels_media"].some((p) => u.includes(p))) {
          this.addEventListener("load", () => {
            if (!this.responseType || this.responseType === "text") vault.tryParseAndScanText(this.responseText);
          });
        }
        return origSend.apply(this, args);
      };
    } catch (err) {
      log3.warn("XHR tap unavailable", err);
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        scanSsrScripts();
        setTimeout(scanSsrScripts, 1500);
      }, { once: true });
    } else {
      scanSsrScripts();
    }
    bridge.onMessage(async (type, payload) => {
      if (type === "IG_CMD_RESCAN_SSR") {
        scanSsrScripts();
        return;
      }
      if (type === "IG_CMD_RESOLVE_POST") {
        try {
          const rec = await resolvePostOnDemand(payload.shortcode || "", payload.mediaId || "", Boolean(payload.forceFull));
          bridge.post("IG_MEDIA_RESOLVED", { requestId: payload.requestId, ok: Boolean(rec), data: rec || null });
        } catch (err) {
          bridge.post("IG_MEDIA_RESOLVED", { requestId: payload.requestId, ok: false, data: null, error: err?.message });
        }
        return;
      }
      if (type === "IG_CMD_RESOLVE_STORY") {
        try {
          const res = await resolveStoryOnDemand(payload);
          bridge.post("IG_MEDIA_RESOLVED", { requestId: payload.requestId, ok: Boolean(res?.tray), data: res || null });
        } catch (err) {
          bridge.post("IG_MEDIA_RESOLVED", { requestId: payload.requestId, ok: false, data: null, error: err?.message });
        }
      }
    });
  }
})();
