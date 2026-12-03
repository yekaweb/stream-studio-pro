const ACCENT_MAP = {
  emerald: '#34d399',
  sky: '#38bdf8',
  amber: '#e5a93b',
  white: '#ffffff'
};

export function resolveAccentColor(key) {
  return ACCENT_MAP[String(key || 'emerald').toLowerCase()] || ACCENT_MAP.emerald;
}

export function applyAppearancePrefs(settings = {}) {
  if (typeof document === 'undefined') return;
  const accent = resolveAccentColor(settings.studioAccent);
  document.documentElement.style.setProperty('--accent', accent);
  document.body?.classList.toggle('ssp-density-compact', settings.studioDensity === 'compact');
  document.body?.classList.toggle('ssp-safe-blur', Boolean(settings.safeBlurMode));
}

let cachedWindowId = (typeof chrome !== 'undefined' && chrome.windows?.WINDOW_ID_CURRENT) || -2;
if (typeof chrome !== 'undefined' && chrome.windows?.getCurrent) {
  chrome.windows.getCurrent((w) => {
    if (!chrome.runtime?.lastError && w?.id) cachedWindowId = w.id;
  });
}

/**
 * Invokes chrome.sidePanel.open synchronously inside a user click handler so Chromium
 * preserves the required user-gesture token without async callback hops.
 */
export function openExtensionSidePanelSync({ onDone = null } = {}) {
  const openFallbackTab = () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getURL && chrome.tabs?.create) {
      chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel/sidepanel.html') });
    }
    if (typeof onDone === 'function') onDone();
  };

  if (typeof chrome === 'undefined' || !chrome.sidePanel?.open) {
    openFallbackTab();
    return;
  }

  try {
    const req = chrome.sidePanel.open({ windowId: cachedWindowId });
    if (req && typeof req.then === 'function') {
      req.then(() => {
        if (typeof onDone === 'function') onDone();
      }).catch(openFallbackTab);
    } else if (typeof onDone === 'function') {
      onDone();
    }
  } catch (err) {
    openFallbackTab();
  }
}
