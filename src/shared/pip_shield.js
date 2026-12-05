/**
 * Prevents social apps (Instagram, TikTok) from pausing, muting, or zeroing playbackRate
 * via JS when the user has intentionally popped a video into Picture-in-Picture.
 * Native Chrome PiP window Pause/Mute controls operate in C++ and continue to work normally,
 * while our own extension scrubber sets dataset.sspAllowPause / dataset.sspAllowMute = '1'.
 */
export function installPiPPlaybackShield() {
  if (typeof window === 'undefined' || typeof HTMLMediaElement === 'undefined') return;
  if (window.__sspPipShieldInstalled) return;
  window.__sspPipShieldInstalled = true;

  const origPause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.pause = function (...args) {
    try {
      if (document.pictureInPictureElement === this && this.dataset?.sspAllowPause !== '1') {
        return undefined;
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
          return;
        }
        mutedDesc.set.call(this, val);
      }
    });
  }

  const rateDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
  if (rateDesc?.set && rateDesc?.get) {
    Object.defineProperty(HTMLMediaElement.prototype, 'playbackRate', {
      configurable: true,
      enumerable: rateDesc.enumerable,
      get() {
        return rateDesc.get.call(this);
      },
      set(val) {
        if (Number(val) === 0 && document.pictureInPictureElement === this && this.dataset?.sspAllowPause !== '1') {
          return;
        }
        rateDesc.set.call(this, val);
      }
    });
  }
}
