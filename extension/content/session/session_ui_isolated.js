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

  // src/shared/format.js
  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor(s % 3600 / 60);
    const r = s % 60;
    return [h, m, r].map((n) => String(n).padStart(2, "0")).join(":");
  }
  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return "0.0 MB";
    const mb = n / (1024 * 1024);
    if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
    if (mb < 0.1) return `${(n / 1024).toFixed(0)} KB`;
    return `${mb.toFixed(1)} MB`;
  }

  // src/shared/sanitize.js
  function escapeHtml(str) {
    return String(str ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function sanitizeFilename(str, fallback = "Session", maxLen = 48) {
    const cleaned = String(str ?? "").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/\.{2,}/g, "_").replace(/\s+/g, "_").replace(/_+/g, "_").replace(/^[._]+|[._]+$/g, "").slice(0, maxLen);
    return cleaned || fallback;
  }

  // src/session/ui_entry.js
  var log2 = createLogger("session-ui");
  if (!window.__sspSessionUiInitialized) {
    let sendBg = function(msg) {
      return new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage(msg, (resp) => {
            if (chrome.runtime.lastError) {
              resolve(null);
              return;
            }
            resolve(resp);
          });
        } catch (err) {
          log2.debug("sendBg skipped", err);
          resolve(null);
        }
      });
    }, loadPreferences = function() {
      return new Promise((resolve) => {
        chrome.storage.local.get(["userSettings"], (res) => {
          const s = res?.userSettings || {};
          Object.keys(prefs).forEach((k) => {
            if (s[k] !== void 0) prefs[k] = k === "splitMinutes" ? Number(s[k]) || 30 : s[k];
          });
          resolve(prefs);
        });
      });
    }, persistPreferences = function() {
      chrome.storage.local.get(["userSettings"], (res) => {
        chrome.storage.local.set({ userSettings: { ...res?.userSettings || {}, ...prefs } });
      });
    }, detectContactInfo = function() {
      let name = "";
      let avatarUrl = "";
      const selectors = [
        '[data-testid="call-header"] span[dir="auto"]',
        '[data-testid="call-title"]',
        '[data-testid="conversation-info-header-chat-title"]',
        '#main header span[dir="auto"][title]',
        '#main header span[dir="auto"]',
        "header span[title]"
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        const text = (el?.getAttribute("title") || el?.innerText || "").trim();
        const lower = text.toLowerCase();
        if (text && text.length <= 60 && !["click here", "online", "typing", "last seen"].some((w) => lower.includes(w))) {
          name = text;
          break;
        }
      }
      const avatarEl = document.querySelector('#main header img[src], [data-testid="call-header"] img[src]');
      if (avatarEl?.src) avatarUrl = avatarEl.src;
      return { name: customSessionName.trim() || name || "Video_Session", detectedName: name || "Video Session", avatarUrl };
    }, showToast = function(message, level = "info", actionText = "", actionCb = null) {
      let toast = document.getElementById("desivdoWaToast");
      if (!toast) {
        toast = document.createElement("div");
        toast.id = "desivdoWaToast";
        document.body.appendChild(toast);
      }
      toast.className = level === "warn" ? "warn" : level === "error" ? "error" : "";
      toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
      if (actionText && typeof actionCb === "function") {
        const btn = document.createElement("button");
        btn.className = "dwa-toast-action";
        btn.type = "button";
        btn.innerText = actionText;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          actionCb();
        });
        toast.appendChild(btn);
      }
      toast.style.display = "flex";
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        if (toast) toast.style.display = "none";
      }, actionText ? 7500 : 4200);
    }, isInlineVideo = function(v) {
      if (!v || v.tagName !== "VIDEO" || v.dataset?.desivdoHiddenFeed === "1") return false;
      if (v.srcObject instanceof MediaStream) return false;
      const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
      if (!src) return false;
      const rect = v.getBoundingClientRect();
      return !(rect.width < 60 && rect.height < 60 && v.videoWidth < 60);
    }, attachSaveBtn = function(videoEl) {
      attachedVideos.add(videoEl);
      const parent = videoEl.parentElement;
      if (!parent || parent.querySelector(".dwa-chat-video-dl-btn")) return;
      if (window.getComputedStyle(parent).position === "static") parent.style.position = "relative";
      const btn = document.createElement("button");
      btn.className = "dwa-chat-video-dl-btn";
      btn.type = "button";
      btn.title = "Save video clip in original quality";
      btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg><span>Save</span>';
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        saveInlineVideo(videoEl, btn);
      });
      parent.appendChild(btn);
    }, scanInlineVideos = function() {
      const found = [];
      Array.from(document.querySelectorAll("video")).forEach((v, idx) => {
        if (!isInlineVideo(v)) return;
        const dur = Number.isFinite(v.duration) && v.duration > 0 ? formatDuration(Math.round(v.duration)) : "";
        const res = v.videoWidth && v.videoHeight ? `${v.videoWidth}x${v.videoHeight}` : "";
        found.push({ id: `mv_${idx}`, el: v, duration: dur, resolution: res, label: dur ? `Video Clip (${dur})` : `Video Clip #${found.length + 1}` });
        if (!attachedVideos.has(v)) attachSaveBtn(v);
      });
      const changed = found.length !== detectedMediaVideos.length;
      detectedMediaVideos = found;
      if (changed) {
        if (panelOpen && recState.state === "IDLE") {
          const mediaTabBtn = document.querySelector('[data-dwa-tab="media"]');
          if (mediaTabBtn) mediaTabBtn.innerText = `Page Clips (${detectedMediaVideos.length})`;
          if (activeDrawerTab === "media") renderUI();
        } else if (!panelOpen && recState.state === "IDLE") {
          renderUI();
        }
      }
    }, makeDraggable = function(el) {
      let dragging = false, moved = false, startX = 0, startY = 0, startLeft = 0, startTop = 0;
      el.addEventListener("mousedown", (e) => {
        if (e.target.closest("button, input, select, .dwa-option-btn, .dwa-method-card")) return;
        if (!e.target.closest('.dwa-launcher-pill, [data-drag-handle="1"]')) return;
        dragging = true;
        moved = false;
        startX = e.clientX;
        startY = e.clientY;
        const rect = el.getBoundingClientRect();
        startLeft = rect.left;
        startTop = rect.top;
      });
      document.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX, dy = e.clientY - startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        if (moved) {
          el.style.setProperty("bottom", "auto", "important");
          el.style.setProperty("right", "auto", "important");
          el.style.setProperty("left", `${Math.max(8, Math.min(window.innerWidth - 60, startLeft + dx))}px`, "important");
          el.style.setProperty("top", `${Math.max(8, Math.min(window.innerHeight - 40, startTop + dy))}px`, "important");
        }
      });
      document.addEventListener("mouseup", () => {
        if (!dragging) return;
        dragging = false;
        if (moved) {
          el.dataset.justDragged = "1";
          setTimeout(() => {
            el.dataset.justDragged = "0";
          }, 120);
        }
      });
    }, ensureRoot = function() {
      if (!rootEl || !document.contains(rootEl)) {
        rootEl = document.createElement("div");
        rootEl.id = "desivdoWaRoot";
        document.body.appendChild(rootEl);
        makeDraggable(rootEl);
      }
      return rootEl;
    }, updateCallStatusInPlace = function() {
      document.getElementById("dwaStatusBox")?.classList.toggle("live", Boolean(callStatus.inCall));
      const txt = document.getElementById("dwaStatusText");
      if (txt) txt.innerText = callStatus.inCall ? "Live Session Detected" : "Waiting for Session";
      document.getElementById("dwaChipRemote")?.classList.toggle("ok", Boolean(callStatus.hasRemoteVideo));
      document.getElementById("dwaChipLocal")?.classList.toggle("ok", Boolean(callStatus.hasLocalVideo));
      document.getElementById("dwaChipAudio")?.classList.toggle("ok", Boolean(callStatus.hasRemoteAudio || callStatus.hasLocalAudio));
    }, updateLiveBarMetrics = function() {
      const tEl = document.getElementById("dwaTimerVal");
      if (tEl) tEl.innerText = formatDuration(recState.elapsedSeconds);
      const sEl = document.getElementById("dwaSizeVal");
      if (sEl) sEl.innerText = formatBytes(recState.bytesRecorded);
      const pEl = document.getElementById("dwaPartBadge");
      if (pEl) pEl.innerText = `Part ${recState.partNumber}`;
    }, buildCallTabHtml = function(contact, isSplit) {
      return `
      <div class="dwa-status-box ${callStatus.inCall ? "live" : ""}" id="dwaStatusBox">
        <div class="dwa-status-left"><span id="dwaStatusText">${callStatus.inCall ? "Live Session Detected" : "Waiting for Session"}</span></div>
        <div class="dwa-stream-pills">
          <span class="dwa-mini-chip ${callStatus.hasRemoteVideo ? "ok" : ""}" id="dwaChipRemote">Remote</span>
          <span class="dwa-mini-chip ${callStatus.hasLocalVideo ? "ok" : ""}" id="dwaChipLocal">Self</span>
          <span class="dwa-mini-chip ${callStatus.hasRemoteAudio || callStatus.hasLocalAudio ? "ok" : ""}" id="dwaChipAudio">Audio</span>
        </div>
      </div>
      <div>
        <div class="dwa-section-label"><span>Session Title (Filename)</span></div>
        <input type="text" id="dwaContactInput" class="dwa-input" value="${escapeHtml(customSessionName || contact.detectedName)}" placeholder="e.g. Project Sync" />
      </div>
      <div>
        <div class="dwa-section-label"><span>Video Layout (Live-Switchable)</span></div>
        <div class="dwa-grid-2">
          <button type="button" class="dwa-option-btn ${prefs.videoMode === "both_sbs" ? "selected" : ""}" data-video-mode="both_sbs">Side-by-Side</button>
          <button type="button" class="dwa-option-btn ${prefs.videoMode === "both_pip" ? "selected" : ""}" data-video-mode="both_pip">Picture-in-Pic</button>
          <button type="button" class="dwa-option-btn ${prefs.videoMode === "remote_only" ? "selected" : ""}" data-video-mode="remote_only">Remote Only</button>
          <button type="button" class="dwa-option-btn ${prefs.videoMode === "local_only" ? "selected" : ""}" data-video-mode="local_only">Self Only</button>
          <button type="button" class="dwa-option-btn full-span ${prefs.videoMode === "tab_fallback" ? "selected" : ""}" data-video-mode="tab_fallback">Fallback: Capture Entire Browser Tab</button>
        </div>
      </div>
      <div>
        <div class="dwa-section-label"><span>Audio Mix (Echo-Free)</span></div>
        <div class="dwa-grid-3">
          <button type="button" class="dwa-option-btn ${prefs.audioMode === "both" ? "selected" : ""}" data-audio-mode="both">Both</button>
          <button type="button" class="dwa-option-btn ${prefs.audioMode === "remote" ? "selected" : ""}" data-audio-mode="remote">Remote</button>
          <button type="button" class="dwa-option-btn ${prefs.audioMode === "local" ? "selected" : ""}" data-audio-mode="local">Mic Only</button>
        </div>
      </div>
      <div>
        <div class="dwa-section-label"><span>Export Video Format</span></div>
        <div class="dwa-grid-2">
          <button type="button" class="dwa-option-btn ${prefs.videoFormat === "mp4" ? "selected" : ""}" data-video-format="mp4">MP4 (H.264)</button>
          <button type="button" class="dwa-option-btn ${prefs.videoFormat === "mkv" ? "selected" : ""}" data-video-format="mkv">MKV (Matroska)</button>
          <button type="button" class="dwa-option-btn ${prefs.videoFormat === "webm_vp8" ? "selected" : ""}" data-video-format="webm_vp8">WebM (VP8)</button>
          <button type="button" class="dwa-option-btn ${prefs.videoFormat === "webm_vp9" ? "selected" : ""}" data-video-format="webm_vp9">WebM (VP9)</button>
        </div>
      </div>
      <div>
        <div class="dwa-section-label"><span>Saving Method</span></div>
        <div class="dwa-method-list">
          <div class="dwa-method-card ${prefs.saveMethod === "single_safe" ? "selected" : ""}" data-save-method="single_safe">
            <div class="dwa-method-title"><span>1. Single File + Crash Backup</span><span>${prefs.saveMethod === "single_safe" ? CHECK_SVG : ""}</span></div>
            <div class="dwa-method-desc">Saves one continuous file to Downloads/${escapeHtml(prefs.sessionFolder)} with automatic backup on disconnect.</div>
          </div>
          <div class="dwa-method-card ${prefs.saveMethod === "auto_split" ? "selected" : ""}" data-save-method="auto_split">
            <div class="dwa-method-title"><span>2. Auto-Split Long Sessions</span><span>${prefs.saveMethod === "auto_split" ? CHECK_SVG : ""}</span></div>
            <div class="dwa-method-desc">Automatically saves clean parts to disk at fixed intervals without interrupting recording.</div>
            ${isSplit ? `
              <div class="dwa-split-row">
                <span>Split interval:</span>
                <select id="dwaSplitMinutesSelect" class="dwa-select">
                  ${[5, 15, 20, 30, 45].map((m) => `<option value="${m}" ${prefs.splitMinutes === m ? "selected" : ""}>Every ${m} min</option>`).join("")}
                </select>
              </div>
            ` : ""}
          </div>
          <div class="dwa-method-card ${prefs.saveMethod === "standard_live" ? "selected" : ""}" data-save-method="standard_live">
            <div class="dwa-method-title"><span>3. Instant Preview Studio</span><span>${prefs.saveMethod === "standard_live" ? CHECK_SVG : ""}</span></div>
            <div class="dwa-method-desc">Saves to Downloads/${escapeHtml(prefs.liveFolder)} and opens the built-in HD preview player automatically.</div>
          </div>
        </div>
      </div>
    `;
    }, buildMediaTabHtml = function() {
      if (detectedMediaVideos.length === 0) {
        return `
        <div class="dwa-empty-chat">
          <div>No loaded video clips detected on screen yet.</div>
          <div style="margin-top:4px;color:#949494;">Play any video clip on the page to load it; a quick Save button will appear directly on the player and here.</div>
          <button type="button" class="dwa-option-btn" id="dwaRefreshMedia" style="margin:10px auto 0 auto;">Rescan Page</button>
        </div>
      `;
      }
      const rows = detectedMediaVideos.map((item, idx) => `
      <div class="dwa-chat-item">
        <div class="dwa-chat-item-info">
          <span class="dwa-chat-item-title">${escapeHtml(item.label)}</span>
          <span class="dwa-chat-item-meta">${escapeHtml(item.resolution || "Original Quality")}</span>
        </div>
        <button type="button" class="dwa-chat-item-btn" data-media-idx="${idx}">Save</button>
      </div>
    `).join("");
      return `
      <div class="dwa-section-label">
        <span>Loaded Video Clips (${detectedMediaVideos.length})</span>
        <button type="button" class="dwa-sw-btn" id="dwaRefreshMedia">Refresh</button>
      </div>
      <div class="dwa-chat-list">${rows}</div>
    `;
    }, renderConfigDrawer = function(root) {
      const existingBody = root.querySelector(".dwa-panel-body");
      const prevScrollTop = existingBody ? existingBody.scrollTop : 0;
      const isReRender = Boolean(root.querySelector("#dwaPanel"));
      const contact = detectContactInfo();
      root.innerHTML = `
      <div class="dwa-panel ${isReRender ? "no-anim" : ""}" id="dwaPanel">
        <div class="dwa-panel-header" data-drag-handle="1">
          <div class="dwa-panel-title-wrap">
            <div class="dwa-panel-icon"><svg viewBox="0 0 24 24"><path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/></svg></div>
            <div>
              <div class="dwa-panel-title">Stream Studio Pro</div>
              <div class="dwa-panel-sub">HD Video Session Recorder & Local Saver</div>
            </div>
          </div>
          <button class="dwa-close-btn" id="dwaClosePanelBtn" title="Close">${CLOSE_SVG}</button>
        </div>
        <div class="dwa-tabs">
          <button class="dwa-tab-btn ${activeDrawerTab === "call" ? "active" : ""}" data-dwa-tab="call">Session Recorder</button>
          <button class="dwa-tab-btn ${activeDrawerTab === "media" ? "active" : ""}" data-dwa-tab="media">Page Clips (${detectedMediaVideos.length})</button>
        </div>
        <div class="dwa-panel-body">${activeDrawerTab === "call" ? buildCallTabHtml(contact, prefs.saveMethod === "auto_split") : buildMediaTabHtml()}</div>
        ${activeDrawerTab === "call" ? '<div class="dwa-panel-footer"><button type="button" class="dwa-btn-start-call" id="dwaStartRecordBtn"><span>Start Recording</span></button></div>' : ""}
      </div>
    `;
      if (isReRender && prevScrollTop > 0) {
        const newBody = root.querySelector(".dwa-panel-body");
        if (newBody) newBody.scrollTop = prevScrollTop;
      }
      root.querySelector("#dwaClosePanelBtn")?.addEventListener("click", () => {
        panelOpen = false;
        renderUI();
      });
      root.querySelectorAll("[data-dwa-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeDrawerTab = btn.getAttribute("data-dwa-tab");
          if (activeDrawerTab === "media") scanInlineVideos();
          renderUI();
        });
      });
      if (activeDrawerTab === "call") {
        root.querySelector("#dwaContactInput")?.addEventListener("input", (e) => {
          customSessionName = e.target.value;
        });
        root.querySelectorAll("[data-video-mode]").forEach((b) => b.addEventListener("click", () => {
          prefs.videoMode = b.getAttribute("data-video-mode");
          persistPreferences();
          renderUI();
        }));
        root.querySelectorAll("[data-audio-mode]").forEach((b) => b.addEventListener("click", () => {
          prefs.audioMode = b.getAttribute("data-audio-mode");
          persistPreferences();
          renderUI();
        }));
        root.querySelectorAll("[data-video-format]").forEach((b) => b.addEventListener("click", () => {
          prefs.videoFormat = b.getAttribute("data-video-format");
          persistPreferences();
          renderUI();
        }));
        root.querySelectorAll("[data-save-method]").forEach((c) => c.addEventListener("click", () => {
          prefs.saveMethod = c.getAttribute("data-save-method");
          persistPreferences();
          renderUI();
        }));
        const splitSel = root.querySelector("#dwaSplitMinutesSelect");
        splitSel?.addEventListener("click", (e) => e.stopPropagation());
        splitSel?.addEventListener("change", (e) => {
          prefs.splitMinutes = Number(e.target.value) || 30;
          persistPreferences();
        });
        root.querySelector(".dwa-split-row")?.addEventListener("click", (e) => e.stopPropagation());
        root.querySelector("#dwaStartRecordBtn")?.addEventListener("click", () => {
          const c = detectContactInfo();
          const folder = prefs.saveMethod === "standard_live" ? prefs.liveFolder || "StreamStudio_Live" : prefs.sessionFolder || "StreamStudio_Sessions";
          bridge.post("SSP_CMD_START", {
            videoMode: prefs.videoMode,
            audioMode: prefs.audioMode,
            videoFormat: prefs.videoFormat || "mp4",
            saveMethod: prefs.saveMethod,
            splitMinutes: prefs.splitMinutes,
            contactName: c.name,
            avatarUrl: c.avatarUrl,
            targetFolder: folder,
            openPreviewOnStop: prefs.saveMethod === "standard_live"
          });
        });
      } else {
        root.querySelector("#dwaRefreshMedia")?.addEventListener("click", () => {
          scanInlineVideos();
          renderUI();
        });
        root.querySelectorAll("[data-media-idx]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const item = detectedMediaVideos[Number(btn.getAttribute("data-media-idx"))];
            if (item?.el) saveInlineVideo(item.el, btn);
          });
        });
      }
    }, renderActiveRecordingBar = function(root) {
      if (recState.state === "SAVING") {
        root.innerHTML = '<div class="dwa-rec-bar"><span style="color:#ffffff;font-size:12px;font-weight:600;">Saving recording to disk...</span></div>';
        return;
      }
      const isPaused = recState.state === "PAUSED";
      const canSwitch = recState.videoMode !== "tab_fallback";
      const partBadge = recState.saveMethod === "auto_split" || recState.partNumber > 1 ? `<span class="dwa-part-badge" id="dwaPartBadge">Part ${recState.partNumber}</span>` : "";
      root.innerHTML = `
      <div class="dwa-rec-bar ${isPaused ? "paused" : ""}" id="dwaRecBar">
        <div class="dwa-rec-pill" data-drag-handle="1" title="Drag to reposition">
          <span class="dwa-rec-bulb"></span>
          <span class="dwa-rec-label">${isPaused ? "PAUSED" : "REC"}</span>
        </div>
        <span class="dwa-timer" id="dwaTimerVal">${formatDuration(recState.elapsedSeconds)}</span>
        <span class="dwa-size" id="dwaSizeVal">${formatBytes(recState.bytesRecorded)}</span>
        ${partBadge}
        ${canSwitch ? `
          <div class="dwa-live-switcher" title="Switch layout live during recording">
            <button type="button" class="dwa-sw-btn ${recState.videoMode === "both_sbs" ? "active" : ""}" data-live-vmode="both_sbs">Dual</button>
            <button type="button" class="dwa-sw-btn ${recState.videoMode === "both_pip" ? "active" : ""}" data-live-vmode="both_pip">PiP</button>
            <button type="button" class="dwa-sw-btn ${recState.videoMode === "remote_only" ? "active" : ""}" data-live-vmode="remote_only">Remote</button>
            <button type="button" class="dwa-sw-btn ${recState.videoMode === "local_only" ? "active" : ""}" data-live-vmode="local_only">Self</button>
          </div>
        ` : ""}
        <div class="dwa-live-switcher" title="Switch audio mix live">
          <button type="button" class="dwa-sw-btn ${recState.audioMode === "both" ? "active" : ""}" data-live-amode="both">Both</button>
          <button type="button" class="dwa-sw-btn ${recState.audioMode === "remote" ? "active" : ""}" data-live-amode="remote">Rem</button>
          <button type="button" class="dwa-sw-btn ${recState.audioMode === "local" ? "active" : ""}" data-live-amode="local">Mic</button>
        </div>
        <button type="button" class="dwa-ctrl-btn ${isPaused ? "dwa-btn-resume" : "dwa-btn-pause"}" id="dwaPauseResumeBtn">${isPaused ? "Resume" : "Pause"}</button>
        <button type="button" class="dwa-ctrl-btn dwa-btn-stop" id="dwaStopBtn">Stop & Save</button>
      </div>
    `;
      root.querySelectorAll("[data-live-vmode]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          prefs.videoMode = btn.getAttribute("data-live-vmode");
          persistPreferences();
          bridge.post("SSP_CMD_SWITCH_VIDEO_MODE", { videoMode: prefs.videoMode });
        });
      });
      root.querySelectorAll("[data-live-amode]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          prefs.audioMode = btn.getAttribute("data-live-amode");
          persistPreferences();
          bridge.post("SSP_CMD_SWITCH_AUDIO_MODE", { audioMode: prefs.audioMode });
        });
      });
      root.querySelector("#dwaPauseResumeBtn")?.addEventListener("click", (e) => {
        e.stopPropagation();
        bridge.post("SSP_CMD_PAUSE_RESUME");
      });
      root.querySelector("#dwaStopBtn")?.addEventListener("click", (e) => {
        e.stopPropagation();
        bridge.post("SSP_CMD_STOP", { reason: "" });
      });
    }, renderUI = function() {
      const root = ensureRoot();
      if (recState.state === "RECORDING" || recState.state === "PAUSED" || recState.state === "SAVING") {
        renderActiveRecordingBar(root);
        return;
      }
      if (panelOpen) {
        renderConfigDrawer(root);
        return;
      }
      const clipBadge = detectedMediaVideos.length > 0 ? `<span class="dwa-badge-count">${detectedMediaVideos.length} clips</span>` : "";
      const labelText = callStatus.inCall ? "Active Call: Record" : "Stream Studio";
      root.innerHTML = `
      <div class="dwa-launcher-pill ${callStatus.inCall ? "in-call" : ""}" id="dwaOpenPanelBtn" title="Open Stream Studio Pro Recorder">
        <span class="dwa-launcher-dot"></span><span>${labelText}</span>${clipBadge}
      </div>
    `;
      root.querySelector("#dwaOpenPanelBtn")?.addEventListener("click", (e) => {
        if (root.dataset.justDragged === "1") return;
        e.stopPropagation();
        panelOpen = true;
        bridge.post("SSP_CMD_PING");
        scanInlineVideos();
        renderUI();
      });
    };
    window.__sspSessionUiInitialized = true;
    const bridge = createWindowBridge("SSP_SESSION_BRIDGE", "ISOLATED", "data-ssp-session-nonce");
    const CLOSE_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    const CHECK_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
    let rootEl = null;
    let panelOpen = false;
    let activeDrawerTab = "call";
    let customSessionName = "";
    let detectedMediaVideos = [];
    let toastTimer = null;
    let callStatus = { inCall: false, hasRemoteVideo: false, hasLocalVideo: false, hasRemoteAudio: false, hasLocalAudio: false };
    let recState = {
      sessionId: null,
      state: "IDLE",
      elapsedSeconds: 0,
      partElapsedSeconds: 0,
      bytesRecorded: 0,
      partNumber: 1,
      videoMode: "both_sbs",
      audioMode: "both",
      saveMethod: "single_safe",
      splitMinutes: 30
    };
    let prefs = {
      videoMode: "both_sbs",
      audioMode: "both",
      videoFormat: "mp4",
      saveMethod: "single_safe",
      splitMinutes: 30,
      sessionFolder: "StreamStudio_Sessions",
      mediaFolder: "StreamStudio_Clips",
      liveFolder: "StreamStudio_Live"
    };
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.userSettings?.newValue) return;
      const s = changes.userSettings.newValue;
      let changed = false;
      Object.keys(prefs).forEach((k) => {
        const next = k === "splitMinutes" ? Number(s[k]) || 30 : s[k];
        if (next !== void 0 && next !== prefs[k]) {
          prefs[k] = next;
          changed = true;
        }
      });
      if (changed && panelOpen && recState.state === "IDLE") renderUI();
    });
    const attachedVideos = /* @__PURE__ */ new WeakSet();
    async function saveInlineVideo(videoEl, btnEl = null) {
      const src = videoEl?.currentSrc || videoEl?.src || videoEl?.querySelector("source")?.src || "";
      if (!src) {
        showToast("Play the video briefly first so the browser loads the media stream.", "warn");
        return;
      }
      const origHtml = btnEl ? btnEl.innerHTML : "";
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerText = "Saving...";
      }
      try {
        const contact = detectContactInfo();
        const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[-:T]/g, "").slice(0, 14);
        const resp = await fetch(src);
        if (!resp.ok) throw new Error("Unable to read media blob");
        const blob = await resp.blob();
        if (!blob || blob.size < 1024) throw new Error("Empty media buffer");
        const ext = (blob.type || "video/mp4").toLowerCase().includes("webm") ? "webm" : "mp4";
        const fileName = `SSP_Clip_${sanitizeFilename(contact.name)}_${stamp}.${ext}`;
        const folder = prefs.mediaFolder || "StreamStudio_Clips";
        await sendBg({ type: "REGISTER_PENDING_DOWNLOAD_FOLDER", fileName, folder });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = fileName;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 45e3);
        showToast(`Clip saved (${formatBytes(blob.size)})`, "success", "Show File", () => sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName }));
      } catch (err) {
        log2.warn("Inline video save failed", err);
        showToast("Play the video for a moment and try clicking Save again.", "warn");
      } finally {
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.innerHTML = origHtml;
        }
      }
    }
    bridge.onMessage(async (type, payload) => {
      if (type === "SSP_CALL_STATUS") {
        const prev = { ...callStatus };
        callStatus = { ...callStatus, ...payload };
        const changed = ["inCall", "hasRemoteVideo", "hasLocalVideo", "hasRemoteAudio", "hasLocalAudio"].some((k) => prev[k] !== callStatus[k]);
        if (!changed) return;
        if (panelOpen && recState.state === "IDLE" && document.getElementById("dwaPanel")) updateCallStatusInPlace();
        else if (!panelOpen && recState.state === "IDLE" && prev.inCall !== callStatus.inCall) renderUI();
        return;
      }
      if (type === "SSP_REC_STARTED") {
        panelOpen = false;
        const contact = detectContactInfo();
        sendBg({
          type: "REGISTER_ACTIVE_LIVE",
          sessionId: payload.sessionId,
          modelName: contact.name,
          avatarUrl: contact.avatarUrl || "",
          siteName: "Video Session",
          startTime: payload.startTime || Date.now(),
          pageUrl: window.location.href
        });
        renderUI();
        return;
      }
      if (type === "SSP_REC_STATE") {
        const prev = { ...recState };
        recState = { ...recState, ...payload };
        if (recState.state === "RECORDING" || recState.state === "PAUSED") {
          sendBg({
            type: "UPDATE_ACTIVE_LIVE_PROGRESS",
            sessionId: recState.sessionId,
            elapsedSeconds: recState.elapsedSeconds,
            bytesRecorded: recState.bytesRecorded,
            formattedSize: formatBytes(recState.bytesRecorded),
            formattedDuration: formatDuration(recState.elapsedSeconds),
            status: recState.state
          });
        }
        if (prev.state !== recState.state || prev.videoMode !== recState.videoMode || prev.audioMode !== recState.audioMode || prev.partNumber !== recState.partNumber) {
          renderUI();
        } else if (recState.state === "RECORDING" || recState.state === "PAUSED") {
          updateLiveBarMetrics();
        }
        return;
      }
      if (type === "SSP_PREPARE_DOWNLOAD") {
        await sendBg({ type: "REGISTER_PENDING_DOWNLOAD_FOLDER", fileName: payload.fileName, folder: payload.targetFolder || prefs.sessionFolder });
        bridge.post("SSP_CMD_DOWNLOAD_ACK", { downloadToken: payload.downloadToken });
        if (!payload.isIntermediatePart) {
          const meta = {
            sessionId: payload.sessionId || `ssp_${Date.now()}`,
            modelName: payload.contactName || "Video Session",
            title: `Recorded Session: ${payload.contactName || "Session"}`,
            avatarUrl: payload.avatarUrl || "",
            siteName: "Stream Studio Pro",
            duration: payload.duration || 0,
            durationFormatted: formatDuration(payload.duration || 0),
            mimeType: payload.mimeType || "video/webm",
            formatLabel: payload.formatLabel || "",
            fileName: payload.fileName,
            fileSize: payload.fileSize || 0,
            fileSizeFormatted: formatBytes(payload.fileSize || 0),
            partNumber: payload.partNumber || 1,
            targetFolder: payload.targetFolder || prefs.sessionFolder,
            timestamp: Date.now(),
            pageUrl: window.location.href
          };
          await sendBg({ type: "CREATE_LIVE_SESSION", sessionId: meta.sessionId, metadata: meta });
          if (Array.isArray(payload.previewSlices)) {
            for (const b64 of payload.previewSlices) {
              await sendBg({ type: "APPEND_LIVE_BASE64_CHUNK", sessionId: meta.sessionId, chunk: b64 });
            }
          }
          if (payload.openPreview) await sendBg({ type: "FINALIZE_LIVE_SESSION", sessionId: meta.sessionId });
        }
        return;
      }
      if (type === "SSP_REC_COMPLETED") {
        if (payload.sessionId) sendBg({ type: "UNREGISTER_ACTIVE_LIVE", sessionId: payload.sessionId });
        showToast(`Session saved (${formatBytes(payload.fileSize)}) to Downloads/${payload.targetFolder}`, "success", "Preview & Folder", () => {
          if (payload.sessionId) sendBg({ type: "OPEN_LIVE_PREVIEW_TAB", sessionId: payload.sessionId });
          else sendBg({ type: "SHOW_LAST_DOWNLOAD_BY_NAME", fileName: payload.fileName });
        });
        renderUI();
        return;
      }
      if (type === "SSP_REC_STOPPED") {
        const sid = payload.sessionId || recState.sessionId;
        if (sid) sendBg({ type: "UNREGISTER_ACTIVE_LIVE", sessionId: sid });
        recState.state = "IDLE";
        recState.sessionId = null;
        renderUI();
        return;
      }
      if (type === "SSP_TOAST") showToast(payload.message || "", payload.level || "info");
    });
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.type === "REMOTE_STOP_LIVE_RECORDING" && (recState.state === "RECORDING" || recState.state === "PAUSED")) {
        if (!message.sessionId || message.sessionId === recState.sessionId) {
          bridge.post("SSP_CMD_STOP", { reason: "Stopped from Studio Manager" });
          sendResponse({ success: true });
          return true;
        }
      }
      if (message.type === "REMOTE_PAUSE_RESUME_LIVE_RECORDING" && (recState.state === "RECORDING" || recState.state === "PAUSED")) {
        if (!message.sessionId || message.sessionId === recState.sessionId) {
          bridge.post("SSP_CMD_PAUSE_RESUME");
          sendResponse({ success: true });
          return true;
        }
      }
      if (message.type === "SSP_GET_PAGE_STATUS") {
        const contact = detectContactInfo();
        sendResponse({ success: true, kind: "session", inCall: callStatus.inCall, recState: recState.state, contactName: contact.name, mediaCount: detectedMediaVideos.length, prefs });
        return true;
      }
      if (message.type === "SSP_OPEN_PANEL") {
        panelOpen = true;
        activeDrawerTab = message.tab === "media" ? "media" : "call";
        renderUI();
        sendResponse({ success: true });
        return true;
      }
    });
    async function init() {
      await loadPreferences();
      renderUI();
      bridge.post("SSP_CMD_PING");
      scanInlineVideos();
      let debounce = null;
      new MutationObserver(() => {
        if (!rootEl || !document.contains(rootEl)) renderUI();
        if (!debounce) debounce = setTimeout(() => {
          debounce = null;
          scanInlineVideos();
        }, 450);
      }).observe(document.documentElement, { childList: true, subtree: true });
      setInterval(scanInlineVideos, 2500);
    }
    window.addEventListener("pagehide", () => {
      if (recState.sessionId) sendBg({ type: "UNREGISTER_ACTIVE_LIVE", sessionId: recState.sessionId });
    });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
    else init();
  }
})();
