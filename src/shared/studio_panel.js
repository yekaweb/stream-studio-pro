import { escapeHtml, sanitizeFolderPath, sanitizeFilename } from './sanitize.js';
import { formatBytes } from './format.js';
import { buildDescriptiveFilename } from './filename_builder.js';
import { buildZipBlob, utf8Bytes } from './zip_builder.js';
import { applyAppearancePrefs, openExtensionSidePanelSync } from './theme_prefs.js';
import { openCommandPalette, bindCommandPaletteShortcut } from './command_palette.js';
import { stripTrackingParams } from './frame_snapper.js';
import { WATCHLIST_STORAGE_KEY, normalizeWatchlistItem } from './watchlist.js';
import { SUPPORTED_PLATFORMS_META } from '../platforms/platforms_meta.js';
import { resolveAdapterForHost } from '../platforms/registry.js';
import { createLogger } from './logger.js';

const log = createLogger('studio-panel');

const LABELS = {
  format: {
    mp4: 'MP4 (H.264)',
    mkv: 'MKV (Matroska)',
    webm_vp8: 'WebM (VP8)',
    webm_vp9: 'WebM (VP9)',
    auto: 'Auto'
  },
  layout: {
    both_sbs: 'Side-by-side',
    both_pip: 'Picture-in-picture',
    remote_only: 'Remote only',
    local_only: 'Self camera',
    tab_fallback: 'Browser tab'
  },
  audio: {
    both: 'Remote and mic',
    remote: 'Remote only',
    local: 'Microphone only'
  },
  save: {
    single_safe: 'Single file with backup',
    auto_split: 'Auto-split parts',
    standard_live: 'Open preview on stop'
  }
};

function updateSummaryStrip(s) {
  const fmt = document.getElementById('summaryFormat');
  const lay = document.getElementById('summaryLayout');
  const aud = document.getElementById('summaryAudio');
  const sav = document.getElementById('summarySave');
  if (fmt) fmt.innerText = LABELS.format[s.videoFormat || 'mp4'] || 'MP4 (H.264)';
  if (lay) lay.innerText = LABELS.layout[s.videoMode || 'both_sbs'] || 'Side-by-side';
  if (aud) aud.innerText = LABELS.audio[s.audioMode || 'both'] || 'Remote and mic';
  if (sav) {
    sav.innerText = s.saveMethod === 'auto_split'
      ? `Split every ${s.splitMinutes || 30} min`
      : (LABELS.save[s.saveMethod || 'single_safe'] || 'Single file with backup');
  }
}

function updateTemplatePreview(tpl) {
  const prev = document.getElementById('filenamePreview');
  if (!prev) return;
  const sample = buildDescriptiveFilename({
    platform: 'TW',
    username: 'shroud',
    contentType: 'live',
    mediaKind: 'video',
    postedAt: 1796229000,
    code: 'live884',
    ext: 'mp4',
    template: tpl
  });
  prev.innerText = sample;
}

export function initStudioPanel({ isSidePanel = false } = {}) {
  document.addEventListener('DOMContentLoaded', () => {
    const tabBtns = document.querySelectorAll('.tab');
    const panes = document.querySelectorAll('.pane');
    const maybeClose = () => {
      if (!isSidePanel) window.close();
    };

    function openManager() {
      chrome.runtime.sendMessage({ type: 'OPEN_LIVE_MANAGER' });
      maybeClose();
    }

    function renderActiveTabStatus(tabId, res) {
      const dotEl = document.getElementById('studioDot');
      const titleEl = document.getElementById('studioTitle');
      const descEl = document.getElementById('studioDesc');
      const actionsEl = document.getElementById('studioActions');

      if (res.kind === 'session') {
        const isRec = res.recState === 'RECORDING';
        dotEl.className = `state-dot ${isRec ? 'live' : (res.inCall ? 'ready' : '')}`;
        titleEl.innerText = isRec ? 'Recording in progress' : (res.inCall ? 'Video session ready' : 'Session recorder active');
        descEl.innerText = `Detected label: ${res.contactName || 'Session'}. Loaded clips on page: ${res.mediaCount || 0}.`;
        actionsEl.innerHTML = `
          <button type="button" class="btn-primary" id="btnPopOpenRec">Open recorder panel</button>
          <button type="button" class="btn-secondary" id="btnPopOpenClips">Clips (${res.mediaCount || 0})</button>
        `;
        document.getElementById('btnPopOpenRec')?.addEventListener('click', () => {
          chrome.tabs.sendMessage(tabId, { type: 'SSP_OPEN_PANEL', tab: 'call' }, maybeClose);
        });
        document.getElementById('btnPopOpenClips')?.addEventListener('click', () => {
          chrome.tabs.sendMessage(tabId, { type: 'SSP_OPEN_PANEL', tab: 'media' }, maybeClose);
        });
        return;
      }

      if (res.kind === 'social') {
        const isRec = res.liveRecState === 'RECORDING';
        const plat = res.platform || 'Social';
        dotEl.className = `state-dot ${isRec ? 'live' : 'ready'}`;
        titleEl.innerText = isRec ? `Recording ${plat} Live` : `${plat} studio ready`;
        descEl.innerText = `Indexed items: ${res.postCount || 0}. Story packs: ${res.storyTrayCount || 0}.`;
        actionsEl.innerHTML = `
          <button type="button" class="btn-primary" id="btnPopSocialOne">Save or record</button>
          <button type="button" class="btn-secondary" id="btnPopSocialPick">Select slides</button>
        `;
        document.getElementById('btnPopSocialOne')?.addEventListener('click', () => {
          chrome.tabs.sendMessage(tabId, { type: 'SSP_TRIGGER_SOCIAL_ACTION', mode: 'single' }, maybeClose);
        });
        document.getElementById('btnPopSocialPick')?.addEventListener('click', () => {
          chrome.tabs.sendMessage(tabId, { type: 'SSP_TRIGGER_SOCIAL_ACTION', mode: 'picker' }, maybeClose);
        });
      }
    }

    function queryCurrentTab() {
      if (typeof chrome === 'undefined' || !chrome.tabs?.query) return;
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = tabs?.[0];
        if (!tab?.id) return;
        chrome.tabs.sendMessage(tab.id, { type: 'SSP_GET_PAGE_STATUS' }, (res) => {
          if (!chrome.runtime.lastError && res?.success) {
            renderActiveTabStatus(tab.id, res);
            return;
          }
          if (tab.url && /^https?:\/\//i.test(tab.url)) {
            let host = 'this website';
            try { host = new URL(tab.url).hostname.replace(/^www\./, ''); } catch (err) { log.debug('URL parse fallback', err); }
            const dotEl = document.getElementById('studioDot');
            const titleEl = document.getElementById('studioTitle');
            const descEl = document.getElementById('studioDesc');
            const actionsEl = document.getElementById('studioActions');
            if (dotEl) dotEl.className = 'state-dot ready';
            if (titleEl) titleEl.innerText = `Universal Mode: ${host}`;
            if (descEl) descEl.innerText = 'Attach live stream recording and page media scanner to any online video site.';
            if (actionsEl) {
              actionsEl.innerHTML = `
                <button type="button" class="btn-primary" id="btnPopUnivRec">Record stream</button>
                <button type="button" class="btn-secondary" id="btnPopUnivPick">Scan media</button>
              `;
              document.getElementById('btnPopUnivRec')?.addEventListener('click', () => {
                chrome.runtime.sendMessage({ type: 'INJECT_UNIVERSAL_STUDIO', tabId: tab.id, actionMode: 'live' }, maybeClose);
              });
              document.getElementById('btnPopUnivPick')?.addEventListener('click', () => {
                chrome.runtime.sendMessage({ type: 'INJECT_UNIVERSAL_STUDIO', tabId: tab.id, actionMode: 'picker' }, maybeClose);
              });
            }
          }
        });
      });
    }

    function loadActiveRecordings() {
      chrome.runtime.sendMessage({ type: 'GET_ACTIVE_LIVE_SESSIONS' }, (res) => {
        if (chrome.runtime.lastError) return;
        const list = (res && res.success && Array.isArray(res.recordings)) ? res.recordings : [];
        const badge = document.getElementById('activeCountBadge');
        if (badge) {
          badge.innerText = String(list.length);
          badge.classList.toggle('has-active', list.length > 0);
        }

        const container = document.getElementById('activeList');
        if (!container) return;
        if (list.length === 0) {
          container.innerHTML = '<div class="empty-panel">No recordings are running right now.</div>';
          return;
        }

        container.innerHTML = '';
        list.forEach((item) => {
          const card = document.createElement('div');
          card.className = 'rec-card';
          card.innerHTML = `
            <div class="rec-top">
              <span class="rec-name">${escapeHtml(item.modelName || 'Session')}</span>
              <span class="rec-status">${item.status === 'PAUSED' ? 'Paused' : 'Recording'}</span>
            </div>
            <div class="rec-meta num">
              <span>Duration: ${escapeHtml(item.formattedDuration || '00:00:00')}</span>
              <span>Size: ${escapeHtml(item.formattedSize || '0.0 MB')}</span>
            </div>
            <div class="rec-actions">
              <button type="button" class="btn-secondary" data-open="1">Open manager</button>
              <button type="button" class="btn-danger" data-stop="${escapeHtml(item.sessionId)}">Stop and save</button>
            </div>
          `;
          card.querySelector('[data-open]')?.addEventListener('click', openManager);
          card.querySelector('[data-stop]')?.addEventListener('click', (e) => {
            e.currentTarget.disabled = true;
            e.currentTarget.innerText = 'Saving...';
            chrome.runtime.sendMessage({ type: 'STOP_LIVE_SESSION_COMMAND', sessionId: item.sessionId }, () => {
              setTimeout(loadActiveRecordings, 1200);
            });
          });
          container.appendChild(card);
        });
      });
    }

    let cachedHistory = [];
    function renderHistoryList() {
      const container = document.getElementById('libraryList');
      if (!container) return;
      const query = String(document.getElementById('librarySearch')?.value || '').trim().toLowerCase();
      const filtered = cachedHistory.filter((item) => {
        if (!query) return true;
        return `${item.filename} ${item.platform} ${item.username} ${item.folder}`.toLowerCase().includes(query);
      });

      const countEl = document.getElementById('libraryCount');
      if (countEl) countEl.innerText = `${filtered.length} items`;

      if (!filtered.length) {
        container.innerHTML = '<div class="empty-panel">No captured streams or media downloads logged yet.</div>';
        return;
      }

      container.innerHTML = '';
      filtered.slice(0, 60).forEach((item) => {
        const card = document.createElement('div');
        card.className = 'rec-card';
        const sizeStr = item.bytes > 0 ? formatBytes(item.bytes) : item.kind.toUpperCase();
        const dtStr = new Date(item.timestamp || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        card.innerHTML = `
          <div class="rec-top">
            <span class="rec-name">${escapeHtml(item.platform)} &middot; ${escapeHtml(item.username)}</span>
            <span class="rec-status">${escapeHtml(sizeStr)}</span>
          </div>
          <div class="lib-file" title="${escapeHtml(item.filename)}">${escapeHtml(item.filename)}</div>
          <div class="rec-meta num">
            <span>Downloads/${escapeHtml(item.folder)}</span>
            <span>${escapeHtml(dtStr)}</span>
          </div>
          <div class="rec-actions">
            <button type="button" class="btn-secondary" data-show="1">Show folder</button>
            <button type="button" class="btn-secondary" data-del="1">Remove</button>
          </div>
        `;
        card.querySelector('[data-show]')?.addEventListener('click', () => {
          chrome.runtime.sendMessage({ type: 'SHOW_LAST_DOWNLOAD_BY_NAME', fileName: item.filename });
        });
        card.querySelector('[data-del]')?.addEventListener('click', () => {
          chrome.runtime.sendMessage({ type: 'REMOVE_MEDIA_HISTORY', id: item.id }, (res) => {
            if (res?.success) {
              cachedHistory = res.items || [];
              renderHistoryList();
            }
          });
        });
        container.appendChild(card);
      });
    }

    function loadMediaLibrary() {
      const container = document.getElementById('libraryList');
      if (!container) return;
      chrome.runtime.sendMessage({ type: 'GET_MEDIA_HISTORY' }, (res) => {
        if (chrome.runtime.lastError) return;
        cachedHistory = res?.success && Array.isArray(res.items) ? res.items : [];
        renderHistoryList();
      });
    }

    function renderPlatformsMatrix() {
      const grid = document.getElementById('platformsGrid');
      if (!grid) return;
      const query = String(document.getElementById('platformSearch')?.value || '').trim().toLowerCase();
      const filtered = SUPPORTED_PLATFORMS_META.filter((p) => {
        if (!query) return true;
        return `${p.name} ${p.badge} ${p.category}`.toLowerCase().includes(query);
      });
      grid.innerHTML = '';
      filtered.forEach((p) => {
        const a = document.createElement('a');
        a.className = 'plat-card';
        a.href = p.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.innerHTML = `
          <span class="plat-badge">${escapeHtml(p.badge)}</span>
          <div class="plat-info">
            <strong>${escapeHtml(p.name)}</strong>
            <span>${escapeHtml(p.category)}</span>
          </div>
        `;
        grid.appendChild(a);
      });
    }

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        switchToTab(btn.getAttribute('data-tab'));
      });
    });

    document.getElementById('btnOpenManager')?.addEventListener('click', openManager);
    document.getElementById('btnOpenManagerTop')?.addEventListener('click', openManager);
    document.getElementById('btnOpenWelcome')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_WELCOME_PAGE' });
      maybeClose();
    });
    document.getElementById('btnOpenSidePanel')?.addEventListener('click', () => {
      openExtensionSidePanelSync({ onDone: maybeClose });
    });

    document.getElementById('librarySearch')?.addEventListener('input', renderHistoryList);
    document.getElementById('platformSearch')?.addEventListener('input', renderPlatformsMatrix);

    document.getElementById('btnClearLibrary')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'CLEAR_MEDIA_HISTORY' }, () => {
        cachedHistory = [];
        renderHistoryList();
      });
    });

    document.getElementById('btnExportLibraryZip')?.addEventListener('click', async (e) => {
      if (!cachedHistory.length) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.innerText = 'Exporting...';
      try {
        const manifestJson = JSON.stringify({
          exportedAt: new Date().toISOString(),
          count: cachedHistory.length,
          items: cachedHistory
        }, null, 2);
        const csvLines = ['platform,username,kind,bytes,folder,filename,sourceUrl,timestamp'];
        for (const it of cachedHistory) {
          csvLines.push([
            it.platform,
            it.username,
            it.kind,
            it.bytes,
            it.folder,
            it.filename,
            it.sourceUrl,
            new Date(it.timestamp || 0).toISOString()
          ].map((v) => `"${String(v || '').replace(/"/g, '""')}"`).join(','));
        }
        const zipBlob = buildZipBlob([
          { name: 'streamstudio_library.json', data: utf8Bytes(manifestJson) },
          { name: 'streamstudio_library.csv', data: utf8Bytes(csvLines.join('\n')) }
        ]);
        const zipUrl = URL.createObjectURL(zipBlob);
        const zipName = sanitizeFilename(`StreamStudio_Library_Archive_${Date.now()}.zip`, 'library_archive.zip', 80);
        chrome.downloads.download({ url: zipUrl, filename: zipName, saveAs: false });
        setTimeout(() => URL.revokeObjectURL(zipUrl), 30000);
      } finally {
        btn.disabled = false;
        btn.innerText = 'Export ZIP';
      }
    });

    const tplInput = document.getElementById('setFilenameTemplate');
    tplInput?.addEventListener('input', () => updateTemplatePreview(tplInput.value));

    let currentSettings = {};

    function switchToTab(tabId) {
      tabBtns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === tabId));
      panes.forEach((p) => p.classList.toggle('active', p.id === tabId));
      if (tabId === 'tab-active') loadActiveRecordings();
      if (tabId === 'tab-library') loadMediaLibrary();
      if (tabId === 'tab-platforms') {
        renderPlatformsMatrix();
        loadWatchlist();
      }
    }

    function syncBlurButton(enabled) {
      const btn = document.getElementById('btnToggleSafeBlur');
      if (!btn) return;
      btn.classList.toggle('active', Boolean(enabled));
      btn.innerText = enabled ? 'Blur On' : 'Safe Blur';
    }

    function collectSettingsForm() {
      return {
        videoFormat: document.getElementById('setVideoFormat')?.value || 'mp4',
        videoMode: document.getElementById('setVideoMode')?.value || 'both_sbs',
        audioMode: document.getElementById('setAudioMode')?.value || 'both',
        saveMethod: document.getElementById('setSaveMethod')?.value || 'single_safe',
        splitMinutes: Number(document.getElementById('setSplitMinutes')?.value) || 30,
        sessionFolder: sanitizeFolderPath(document.getElementById('setSessionFolder')?.value, 'StreamStudio_Sessions'),
        socialFolder: sanitizeFolderPath(document.getElementById('setSocialFolder')?.value, 'StreamStudio_Media'),
        liveFolder: 'StreamStudio_Live',
        mediaFolder: 'StreamStudio_Clips',
        socialSubfolderByUser: document.getElementById('setSubfolderByUser')?.checked !== false,
        floatingBarMinimal: Boolean(document.getElementById('setMinimalBar')?.checked),
        barSkin: document.getElementById('setBarSkin')?.value || 'flat',
        studioAccent: document.getElementById('setStudioAccent')?.value || 'emerald',
        studioDensity: document.getElementById('setStudioDensity')?.checked ? 'compact' : 'comfortable',
        safeBlurMode: Boolean(document.getElementById('setSafeBlur')?.checked),
        enableChatLogger: document.getElementById('setEnableChatLogger')?.checked !== false,
        enableWatchlistAlerts: document.getElementById('setEnableWatchlistAlerts')?.checked !== false,
        enableSnapAndCleanLink: document.getElementById('setEnableSnapAndCleanLink')?.checked !== false,
        filenameTemplate: String(document.getElementById('setFilenameTemplate')?.value || '').trim().slice(0, 120)
      };
    }

    function toggleWatchlistVisibility(enabled) {
      const box = document.getElementById('watchlistPanel');
      if (box) box.style.display = enabled ? 'flex' : 'none';
      const offNote = document.getElementById('watchlistDisabledNote');
      if (offNote) offNote.style.display = enabled ? 'none' : 'block';
    }

    function renderWatchlistItems(list) {
      const container = document.getElementById('watchlistItems');
      if (!container) return;
      if (!list.length) {
        container.innerHTML = '<div class="empty-panel">Add Twitch, Kick, Trovo, or CHZZK channels to get desktop live alerts.</div>';
        return;
      }
      container.innerHTML = '';
      for (const item of list) {
        const row = document.createElement('div');
        row.className = 'watch-row';
        row.innerHTML = `
          <div class="watch-meta">
            <span class="state-dot ${item.isLive ? 'live' : ''}"></span>
            <strong>${escapeHtml(item.channel)}</strong>
            <span class="watch-plat">${escapeHtml(item.platform.toUpperCase())}</span>
          </div>
          <div class="actions">
            <a class="btn-chip" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${item.isLive ? 'Live' : 'Open'}</a>
            <button type="button" class="btn-chip" data-del="${escapeHtml(item.id)}">Remove</button>
          </div>
        `;
        row.querySelector('[data-del]')?.addEventListener('click', () => {
          const next = list.filter((x) => x.id !== item.id);
          chrome.storage.local.set({ [WATCHLIST_STORAGE_KEY]: next }, () => renderWatchlistItems(next));
        });
        container.appendChild(row);
      }
    }

    function loadWatchlist() {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
      chrome.storage.local.get([WATCHLIST_STORAGE_KEY], (res) => {
        const list = Array.isArray(res?.[WATCHLIST_STORAGE_KEY]) ? res[WATCHLIST_STORAGE_KEY] : [];
        renderWatchlistItems(list);
      });
    }

    document.getElementById('btnAddWatchlist')?.addEventListener('click', () => {
      const plat = document.getElementById('watchPlatSelect')?.value || 'twitch';
      const chEl = document.getElementById('watchChannelInput');
      const item = normalizeWatchlistItem({ platform: plat, channel: chEl?.value || '' });
      if (!item) return;
      chrome.storage.local.get([WATCHLIST_STORAGE_KEY], (res) => {
        const current = Array.isArray(res?.[WATCHLIST_STORAGE_KEY]) ? res[WATCHLIST_STORAGE_KEY] : [];
        const next = [item, ...current.filter((x) => x.id !== item.id)].slice(0, 30);
        chrome.storage.local.set({ [WATCHLIST_STORAGE_KEY]: next }, () => {
          if (chEl) chEl.value = '';
          renderWatchlistItems(next);
        });
      });
    });

    document.getElementById('btnCheckWatchlistNow')?.addEventListener('click', (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.innerText = 'Checking...';
      chrome.runtime.sendMessage({ type: 'CHECK_WATCHLIST_NOW' }, (res) => {
        btn.disabled = false;
        btn.innerText = 'Check live';
        if (res?.success && Array.isArray(res.items)) renderWatchlistItems(res.items);
      });
    });

    function analyzeUrlInput(rawUrl) {
      const out = document.getElementById('dropAnalyzeResult');
      if (!out) return;
      const trimmed = String(rawUrl || '').trim();
      if (!/^https?:\/\//i.test(trimmed)) {
        out.style.display = 'none';
        return;
      }
      const cleaned = stripTrackingParams(trimmed);
      let host = '';
      try { host = new URL(cleaned).hostname.replace(/^www\./, ''); } catch (err) { log.debug('Drop URL parse skip', err); }
      const adapter = resolveAdapterForHost(host);
      out.style.display = 'flex';
      out.innerHTML = `
        <div class="drop-meta">
          <strong>${escapeHtml(adapter ? `${adapter.name} link ready` : `Web link (${host || 'URL'})`)}</strong>
          <span class="lib-file">${escapeHtml(cleaned)}</span>
        </div>
        <div class="actions">
          <a class="btn-chip" href="${escapeHtml(cleaned)}" target="_blank" rel="noopener noreferrer">Open &amp; Capture</a>
          <button type="button" class="btn-chip" id="btnCopyCleanDrop">Copy Clean URL</button>
        </div>
      `;
      out.querySelector('#btnCopyCleanDrop')?.addEventListener('click', () => {
        navigator.clipboard?.writeText(cleaned);
      });
    }

    const dropZone = document.getElementById('sspDropZone');
    const dropUrlInput = document.getElementById('sspDropUrlInput');
    dropUrlInput?.addEventListener('input', () => analyzeUrlInput(dropUrlInput.value));
    dropZone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });
    dropZone?.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file && (/^video\//i.test(file.type) || /\.(mp4|webm|mkv|mov)$/i.test(file.name))) {
        const localSrc = URL.createObjectURL(file);
        const previewUrl = chrome.runtime.getURL(
          `manager/live_preview.html?localSrc=${encodeURIComponent(localSrc)}&localName=${encodeURIComponent(file.name)}`
        );
        chrome.tabs.create({ url: previewUrl });
        return;
      }
      const textUrl = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '';
      if (textUrl && dropUrlInput) {
        dropUrlInput.value = textUrl.trim();
        analyzeUrlInput(textUrl);
      }
    });

    document.getElementById('btnToggleSafeBlur')?.addEventListener('click', () => {
      const nextBlur = !Boolean(currentSettings.safeBlurMode);
      currentSettings = { ...currentSettings, safeBlurMode: nextBlur };
      if (document.getElementById('setSafeBlur')) document.getElementById('setSafeBlur').checked = nextBlur;
      applyAppearancePrefs(currentSettings);
      syncBlurButton(nextBlur);
      chrome.storage.local.set({ userSettings: currentSettings });
    });

    const getPaletteCommands = () => [
      { id: 'tab-studio', title: 'Go to Studio Tab', subtitle: 'Active tab & Drop analyzer', shortcut: '1', run: () => switchToTab('tab-studio') },
      { id: 'tab-active', title: 'Go to Active Recordings', subtitle: 'Monitor & stop running streams', shortcut: '2', run: () => switchToTab('tab-active') },
      { id: 'tab-lib', title: 'Go to Media Library', subtitle: 'Search history & export ZIP', shortcut: '3', run: () => switchToTab('tab-library') },
      { id: 'tab-sites', title: 'Go to Platforms & Watchlist', subtitle: '23 sites + live streamer alerts', shortcut: '4', run: () => switchToTab('tab-platforms') },
      { id: 'tab-set', title: 'Open Settings', subtitle: 'Skins, accent color, naming, toggles', shortcut: '5', run: () => switchToTab('tab-settings') },
      { id: 'blur', title: 'Toggle Privacy Safe Blur', subtitle: 'Blur/unblur media previews immediately', shortcut: 'EYE', run: () => document.getElementById('btnToggleSafeBlur')?.click() },
      { id: 'mgr', title: 'Open Full Live Studio Manager', subtitle: 'Open full-screen session dashboard', run: openManager },
      { id: 'tour', title: 'Open Quick Tour', subtitle: 'Guide & 23 supported platforms', run: () => chrome.runtime.sendMessage({ type: 'OPEN_WELCOME_PAGE' }) }
    ];
    document.getElementById('btnOpenCommandPalette')?.addEventListener('click', () => openCommandPalette(getPaletteCommands));
    bindCommandPaletteShortcut(getPaletteCommands);

    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(['userSettings', 'sspLicenseKey'], (res) => {
        const s = res?.userSettings || {};
        currentSettings = s;
        applyAppearancePrefs(s);
        syncBlurButton(s.safeBlurMode);
        toggleWatchlistVisibility(s.enableWatchlistAlerts !== false);

        if (document.getElementById('setVideoFormat')) document.getElementById('setVideoFormat').value = s.videoFormat || 'mp4';
        if (document.getElementById('setVideoMode')) document.getElementById('setVideoMode').value = s.videoMode || 'both_sbs';
        if (document.getElementById('setAudioMode')) document.getElementById('setAudioMode').value = s.audioMode || 'both';
        if (document.getElementById('setSaveMethod')) document.getElementById('setSaveMethod').value = s.saveMethod || 'single_safe';
        if (document.getElementById('setSplitMinutes')) document.getElementById('setSplitMinutes').value = String(s.splitMinutes || 30);
        if (document.getElementById('setSessionFolder')) document.getElementById('setSessionFolder').value = s.sessionFolder || 'StreamStudio_Sessions';
        if (document.getElementById('setSocialFolder')) document.getElementById('setSocialFolder').value = s.socialFolder || 'StreamStudio_Media';
        if (document.getElementById('setSubfolderByUser')) document.getElementById('setSubfolderByUser').checked = s.socialSubfolderByUser !== false;
        if (document.getElementById('setMinimalBar')) document.getElementById('setMinimalBar').checked = Boolean(s.floatingBarMinimal);
        if (document.getElementById('setBarSkin')) document.getElementById('setBarSkin').value = s.barSkin || 'flat';
        if (document.getElementById('setStudioAccent')) document.getElementById('setStudioAccent').value = s.studioAccent || 'emerald';
        if (document.getElementById('setStudioDensity')) document.getElementById('setStudioDensity').checked = s.studioDensity === 'compact';
        if (document.getElementById('setSafeBlur')) document.getElementById('setSafeBlur').checked = Boolean(s.safeBlurMode);
        if (document.getElementById('setEnableChatLogger')) document.getElementById('setEnableChatLogger').checked = s.enableChatLogger !== false;
        if (document.getElementById('setEnableWatchlistAlerts')) document.getElementById('setEnableWatchlistAlerts').checked = s.enableWatchlistAlerts !== false;
        if (document.getElementById('setEnableSnapAndCleanLink')) document.getElementById('setEnableSnapAndCleanLink').checked = s.enableSnapAndCleanLink !== false;
        if (tplInput) {
          tplInput.value = s.filenameTemplate || '';
          updateTemplatePreview(tplInput.value);
        }
        const keyInput = document.getElementById('setLicenseKey');
        if (keyInput && res?.sspLicenseKey) keyInput.value = res.sspLicenseKey;
        updateSummaryStrip(s);
        loadWatchlist();
      });
    }

    document.getElementById('btnSaveSettings')?.addEventListener('click', () => {
      const userSettings = collectSettingsForm();
      currentSettings = userSettings;
      applyAppearancePrefs(userSettings);
      syncBlurButton(userSettings.safeBlurMode);
      toggleWatchlistVisibility(userSettings.enableWatchlistAlerts !== false);
      const licenseKey = String(document.getElementById('setLicenseKey')?.value || '').trim().slice(0, 80);
      chrome.storage.local.set({ userSettings, ...(licenseKey ? { sspLicenseKey: licenseKey } : {}) }, () => {
        updateSummaryStrip(userSettings);
        const t = document.getElementById('saveToast');
        if (t) {
          t.innerText = 'Saved';
          setTimeout(() => { t.innerText = ''; }, 2400);
        }
      });
    });

    if (isSidePanel && typeof chrome !== 'undefined' && chrome.tabs?.onActivated) {
      chrome.tabs.onActivated.addListener(queryCurrentTab);
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg?.type === 'LIVE_STATUS_BROADCAST') loadActiveRecordings();
      });
    }

    queryCurrentTab();
    renderPlatformsMatrix();
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      loadActiveRecordings();
    }
  });
}
