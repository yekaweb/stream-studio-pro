/**
 * Prevents social apps (Instagram, TikTok) from pausing, muting, or zeroing playbackRate
 * via JS when the user has intentionally popped a video into Picture-in-Picture.
 * Also tracks the active PiP media route so:
 * - Returning to the SAME post/reel keeps PiP active and prevents a duplicate <video> from playing.
 * - Navigating to a DIFFERENT post/reel automatically closes the old PiP window so the new video plays normally.
 */

export function extractMediaRouteKey(urlString) {
  if (!urlString) return null;
  try {
    const u = new URL(urlString, 'https://localhost');
    const host = u.hostname.toLowerCase();
    const path = u.pathname;

    if (host.includes('instagram.com')) {
      const mediaMatch = path.match(/^\/(?:[^/]+\/)?(?:p|reel|reels)\/([A-Za-z0-9_-]+)/);
      if (mediaMatch) return `ig:media:${mediaMatch[1]}`;
      const storyMatch = path.match(/^\/stories\/([^/]+)\/(\d+)/);
      if (storyMatch) return `ig:story:${storyMatch[1]}:${storyMatch[2]}`;
      return null;
    }

    if (host.includes('tiktok.com')) {
      const videoMatch = path.match(/^\/@[^/]+\/(video|photo)\/(\d+)/);
      if (videoMatch) return `tt:${videoMatch[1]}:${videoMatch[2]}`;
      const shortMatch = path.match(/^\/t\/([A-Za-z0-9]+)/);
      if (shortMatch) return `tt:short:${shortMatch[1]}`;
      return null;
    }

    if (host.includes('youtube.com')) {
      const v = u.searchParams.get('v');
      if (path === '/watch' && v) return `yt:watch:${v}`;
      const shortsMatch = path.match(/^\/shorts\/([A-Za-z0-9_-]+)/);
      if (shortsMatch) return `yt:shorts:${shortsMatch[1]}`;
      return null;
    }

    if (host === 'x.com' || host.endsWith('.x.com') || host.includes('twitter.com')) {
      const statusMatch = path.match(/^\/[^/]+\/status\/(\d+)/);
      if (statusMatch) return `x:status:${statusMatch[1]}`;
      return null;
    }

    if (host.includes('reddit.com')) {
      const redditMatch = path.match(/^\/r\/[^/]+\/comments\/([A-Za-z0-9]+)/);
      if (redditMatch) return `reddit:post:${redditMatch[1]}`;
      return null;
    }
  } catch (_) {
    return null;
  }
  return null;
}

export function installPiPPlaybackShield() {
  if (typeof window === 'undefined' || typeof HTMLMediaElement === 'undefined') return;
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
      // Ignore DOM dataset errors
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
      document.exitPictureInPicture?.()
        .catch(() => {})
        .finally(() => {
          isExitingPiP = false;
        });
    }
  };

  document.addEventListener('enterpictureinpicture', () => {
    isExitingPiP = false;
    setPipMediaKey(extractMediaRouteKey(window.location.href));
  }, true);

  document.addEventListener('leavepictureinpicture', () => {
    isExitingPiP = false;
    setPipMediaKey(null);
  }, true);

  const origPushState = window.history.pushState;
  window.history.pushState = function (...args) {
    const res = origPushState.apply(this, args);
    checkRouteTransition();
    return res;
  };

  const origReplaceState = window.history.replaceState;
  window.history.replaceState = function (...args) {
    const res = origReplaceState.apply(this, args);
    checkRouteTransition();
    return res;
  };

  window.addEventListener('popstate', checkRouteTransition);
  window.addEventListener('hashchange', checkRouteTransition);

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

  HTMLMediaElement.prototype.play = function (...args) {
    try {
      const pipEl = document.pictureInPictureElement;
      if (pipEl && !isExitingPiP && this !== pipEl && this.tagName === 'VIDEO') {
        return Promise.resolve();
      }
    } catch (_) {
      // Fall through to native play
    }
    return origPlay.apply(this, args);
  };

  const pauseDuplicateVideo = (e) => {
    const target = e.target;
    const pipEl = document.pictureInPictureElement;
    if (!pipEl || isExitingPiP || !target || target === pipEl || target.tagName !== 'VIDEO') return;
    target.dataset.sspAllowPause = '1';
    origPause.call(target);
    delete target.dataset.sspAllowPause;
  };

  document.addEventListener('play', pauseDuplicateVideo, true);
  document.addEventListener('playing', pauseDuplicateVideo, true);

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
