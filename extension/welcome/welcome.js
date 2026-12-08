/* Built by Stream Studio Pro esbuild pipeline (do not edit bundle directly; edit src/) */
(() => {
  // src/platforms/platforms_meta.js
  var SUPPORTED_PLATFORMS_META = [
    { id: "youtube", name: "YouTube", badge: "YT", category: "Video & Live", url: "https://www.youtube.com/" },
    { id: "instagram", name: "Instagram", badge: "IG", category: "Social & Live", url: "https://www.instagram.com/" },
    { id: "tiktok", name: "TikTok", badge: "TT", category: "Social & Live", url: "https://www.tiktok.com/" },
    { id: "whatsapp", name: "WhatsApp Web", badge: "WA", category: "Calls & Chat", url: "https://web.whatsapp.com/" },
    { id: "x", name: "X / Twitter", badge: "X", category: "Social & Live", url: "https://x.com/" },
    { id: "threads", name: "Threads", badge: "TH", category: "Social & Live", url: "https://www.threads.com/" },
    { id: "reddit", name: "Reddit", badge: "RD", category: "Social & Media", url: "https://www.reddit.com/" },
    { id: "pinterest", name: "Pinterest", badge: "PN", category: "Visual Boards", url: "https://www.pinterest.com/" },
    { id: "twitch", name: "Twitch", badge: "TW", category: "Gaming Live", url: "https://www.twitch.tv/" },
    { id: "kick", name: "Kick", badge: "KK", category: "Gaming Live", url: "https://kick.com/" },
    { id: "trovo", name: "Trovo", badge: "TRV", category: "Gaming Live", url: "https://trovo.live/" },
    { id: "bigo", name: "Bigo Live", badge: "BG", category: "Live Streams", url: "https://www.bigo.tv/" },
    { id: "rumble", name: "Rumble", badge: "RMB", category: "Video & Live", url: "https://rumble.com/" },
    { id: "soop", name: "SOOP", badge: "SOOP", category: "Gaming Live", url: "https://www.sooplive.com/" },
    { id: "chzzk", name: "CHZZK", badge: "CHZ", category: "Gaming Live", url: "https://chzzk.naver.com/" },
    { id: "discord", name: "Discord Web", badge: "DC", category: "Calls & Chat", url: "https://discord.com/app" },
    { id: "steam", name: "Steam", badge: "STM", category: "Gaming Live", url: "https://steamcommunity.com/" },
    { id: "aparat", name: "Aparat", badge: "AP", category: "Video & Live", url: "https://www.aparat.com/" },
    { id: "telegram", name: "Telegram Web", badge: "TG", category: "Calls & Chat", url: "https://web.telegram.org/" },
    { id: "rubika", name: "Rubika Web", badge: "RB", category: "Calls & Chat", url: "https://web.rubika.ir/" },
    { id: "bale", name: "Bale Web", badge: "BL", category: "Calls & Chat", url: "https://web.bale.ai/" },
    { id: "eitaa", name: "Eitaa Web", badge: "ET", category: "Calls & Chat", url: "https://web.eitaa.com/" },
    { id: "tinder", name: "Tinder Web", badge: "TN", category: "Profiles", url: "https://tinder.com/" },
    { id: "badoo", name: "Badoo Web", badge: "BD", category: "Profiles", url: "https://badoo.com/" },
    { id: "suno", name: "Suno", badge: "SN", category: "Audio & Music", url: "https://suno.com/" }
  ];

  // src/shared/sanitize.js
  function escapeHtml(str) {
    return String(str ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // src/shared/theme_prefs.js
  var ACCENT_MAP = {
    emerald: "#34d399",
    sky: "#38bdf8",
    amber: "#e5a93b",
    white: "#ffffff"
  };
  function resolveAccentColor(key) {
    return ACCENT_MAP[String(key || "emerald").toLowerCase()] || ACCENT_MAP.emerald;
  }
  function applyAppearancePrefs(settings = {}) {
    if (typeof document === "undefined") return;
    const accent = resolveAccentColor(settings.studioAccent);
    document.documentElement.style.setProperty("--accent", accent);
    document.body?.classList.toggle("ssp-density-compact", settings.studioDensity === "compact");
    document.body?.classList.toggle("ssp-safe-blur", Boolean(settings.safeBlurMode));
  }
  var cachedWindowId = typeof chrome !== "undefined" && chrome.windows?.WINDOW_ID_CURRENT || -2;
  if (typeof chrome !== "undefined" && chrome.windows?.getCurrent) {
    chrome.windows.getCurrent((w) => {
      if (!chrome.runtime?.lastError && w?.id) cachedWindowId = w.id;
    });
  }
  function openExtensionSidePanelSync({ onDone = null } = {}) {
    const openFallbackTab = () => {
      if (typeof chrome !== "undefined" && chrome.runtime?.getURL && chrome.tabs?.create) {
        chrome.tabs.create({ url: chrome.runtime.getURL("sidepanel/sidepanel.html") });
      }
      if (typeof onDone === "function") onDone();
    };
    if (typeof chrome === "undefined" || !chrome.sidePanel?.open) {
      openFallbackTab();
      return;
    }
    try {
      const req = chrome.sidePanel.open({ windowId: cachedWindowId });
      if (req && typeof req.then === "function") {
        req.then(() => {
          if (typeof onDone === "function") onDone();
        }).catch(openFallbackTab);
      } else if (typeof onDone === "function") {
        onDone();
      }
    } catch (err) {
      openFallbackTab();
    }
  }

  // src/welcome/index.js
  document.addEventListener("DOMContentLoaded", () => {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      chrome.storage.local.get(["userSettings"], (res) => applyAppearancePrefs(res?.userSettings || {}));
    }
    const grid = document.getElementById("welcomePlatformsGrid");
    if (grid) {
      grid.innerHTML = "";
      for (const p of SUPPORTED_PLATFORMS_META) {
        const a = document.createElement("a");
        a.className = "plat-item";
        a.href = p.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.innerHTML = `
        <span class="plat-badge">${escapeHtml(p.badge)}</span>
        <span class="plat-meta">
          <strong>${escapeHtml(p.name)}</strong>
          <span>${escapeHtml(p.category)}</span>
        </span>
      `;
        grid.appendChild(a);
      }
    }
    document.getElementById("btnOpenSidePanelWelcome")?.addEventListener("click", () => {
      openExtensionSidePanelSync();
    });
    document.getElementById("btnOpenLiveMgrWelcome")?.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "OPEN_LIVE_MANAGER" });
    });
  });
})();
