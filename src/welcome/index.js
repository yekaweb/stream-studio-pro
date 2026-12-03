import { SUPPORTED_PLATFORMS_META } from '../platforms/platforms_meta.js';
import { escapeHtml } from '../shared/sanitize.js';
import { applyAppearancePrefs, openExtensionSidePanelSync } from '../shared/theme_prefs.js';

document.addEventListener('DOMContentLoaded', () => {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local.get(['userSettings'], (res) => applyAppearancePrefs(res?.userSettings || {}));
  }
  const grid = document.getElementById('welcomePlatformsGrid');
  if (grid) {
    grid.innerHTML = '';
    for (const p of SUPPORTED_PLATFORMS_META) {
      const a = document.createElement('a');
      a.className = 'plat-item';
      a.href = p.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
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

  document.getElementById('btnOpenSidePanelWelcome')?.addEventListener('click', () => {
    openExtensionSidePanelSync();
  });

  document.getElementById('btnOpenLiveMgrWelcome')?.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'OPEN_LIVE_MANAGER' });
  });
});
