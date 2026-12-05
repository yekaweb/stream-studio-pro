/**
 * Prevents social apps (Instagram, TikTok) from pausing or muting a video via JS
 * when the user has intentionally popped it out into Picture-in-Picture and scrolled away or switched tabs.
 * Native Chrome PiP window Pause/Mute controls operate in C++ and continue to work normally.
 */
export function installPiPPlaybackShield() {
  if (typeof window === 'undefined' || typeof HTMLMediaElement === 'undefined') return;
  if (window.__sspPipShieldInstalled) return;
  window.__sspPipShieldInstalled = true;

  const origPause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.pause = function (...args) {
    try {
      if (document.pictureInPictureElement === this && this.dataset?.sspAllowPause !== '1') {
        const r = this.getBoundingClientRect();
        const offscreen = r.bottom < 0 || r.top > (window.innerHeight || 800);
        if (document.hidden || offscreen) {
          return undefined;
        }
      }
    } catch (_) {
      // Fall through to native pause
    }
    return origPause.apply(this, args);
  };

  document.addEventListener('play', (e) => {
    const target = e.target;
    const pipEl = document.pictureInPictureElement;
    if (!pipEl || !target || target === pipEl || target.tagName !== 'VIDEO') return;
    target.dataset.sspAllowPause = '1';
    origPause.call(target);
    delete target.dataset.sspAllowPause;
  }, true);

  const mutedDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'muted');
  if (mutedDesc?.set && mutedDesc?.get) {
    Object.defineProperty(HTMLMediaElement.prototype, 'muted', {
      configurable: true,
      enumerable: mutedDesc.enumerable,
      get() {
        return mutedDesc.get.call(this);
      },
      set(val) {
        if (val === true && document.pictureInPictureElement === this && this.dataset?.sspAllowMute !== '1') {
          const r = this.getBoundingClientRect();
          const offscreen = r.bottom < 0 || r.top > (window.innerHeight || 800);
          if (document.hidden || offscreen) {
            return;
          }
        }
        mutedDesc.set.call(this, val);
      }
    });
  }
}
