/* Built by Stream Studio Pro esbuild pipeline (do not edit bundle directly; edit src/) */
(() => {
  // src/shared/format.js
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

  // src/manager/live_manager.js
  var grid = document.getElementById("grid");
  var emptyBox = document.getElementById("emptyBox");
  var kpiCount = document.getElementById("kpiCount");
  var kpiBytes = document.getElementById("kpiBytes");
  var sessions = [];
  function render() {
    if (kpiCount) kpiCount.innerText = String(sessions.length);
    const totalBytes = sessions.reduce((acc, s) => acc + (Number(s.bytesRecorded) || 0), 0);
    if (kpiBytes) kpiBytes.innerText = formatBytes(totalBytes);
    Array.from(grid.querySelectorAll(".card")).forEach((c) => c.remove());
    if (sessions.length === 0) {
      emptyBox.style.display = "block";
      return;
    }
    emptyBox.style.display = "none";
    sessions.forEach((s) => {
      const card = document.createElement("article");
      card.className = "card";
      const isPaused = s.status === "PAUSED";
      card.innerHTML = `
      <div class="card-top">
        <div>
          <div class="card-title">${escapeHtml(s.modelName || "Session")}</div>
          <div class="card-site">${escapeHtml(s.siteName || "Stream Studio Pro")}</div>
        </div>
        <span class="status-pill ${isPaused ? "paused" : ""}">${isPaused ? "Paused" : "Recording"}</span>
      </div>
      <div class="metrics">
        <div class="m-box"><span class="m-lbl">Duration</span><span class="m-val num">${escapeHtml(s.formattedDuration || "00:00:00")}</span></div>
        <div class="m-box"><span class="m-lbl">Size</span><span class="m-val num">${escapeHtml(s.formattedSize || "0.0 MB")}</span></div>
      </div>
      <div class="card-actions">
        <button type="button" class="btn-outline" data-pause="1">${isPaused ? "Resume" : "Pause"}</button>
        <button type="button" class="btn-stop" data-stop="1">Stop and save</button>
      </div>
    `;
      card.querySelector("[data-pause]")?.addEventListener("click", () => {
        chrome.runtime.sendMessage({ type: "PAUSE_RESUME_LIVE_SESSION_COMMAND", sessionId: s.sessionId });
      });
      card.querySelector("[data-stop]")?.addEventListener("click", (e) => {
        e.currentTarget.disabled = true;
        e.currentTarget.innerText = "Saving...";
        chrome.runtime.sendMessage({ type: "STOP_LIVE_SESSION_COMMAND", sessionId: s.sessionId });
      });
      grid.appendChild(card);
    });
  }
  function fetchSessions() {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      render();
      return;
    }
    chrome.runtime.sendMessage({ type: "GET_ACTIVE_LIVE_SESSIONS" }, (res) => {
      if (chrome.runtime.lastError) return;
      sessions = res && res.success && Array.isArray(res.recordings) ? res.recordings : [];
      render();
    });
  }
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.type === "LIVE_STATUS_BROADCAST") {
        sessions = msg.activeRecordings || [];
        render();
      }
    });
  }
  document.getElementById("btnRefresh")?.addEventListener("click", fetchSessions);
  document.getElementById("btnOpenDownloads")?.addEventListener("click", () => {
    if (typeof chrome !== "undefined" && chrome.downloads) chrome.downloads.showDefaultFolder();
  });
  fetchSessions();
})();
