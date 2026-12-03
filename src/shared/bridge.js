import { createLogger } from './logger.js';

const log = createLogger('bridge');

function generateNonce() {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getOrCreatePageNonce(attrName = 'data-ssp-nonce') {
  const root = document.documentElement;
  if (!root) return generateNonce();
  const existing = root.getAttribute(attrName);
  if (existing && existing.length >= 16) return existing;
  const fresh = generateNonce();
  root.setAttribute(attrName, fresh);
  return fresh;
}

export function createWindowBridge(channel, side, attrName = 'data-ssp-nonce') {
  const nonce = getOrCreatePageNonce(attrName);
  const origin = (window.location && window.location.origin && window.location.origin !== 'null')
    ? window.location.origin
    : '*';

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
      if (origin !== '*' && ev.origin !== origin) return;
      const msg = ev.data;
      if (!msg || msg.channel !== channel || msg.from === side) return;
      if (msg.nonce !== nonce) return;
      handler(msg.type, msg.payload || {});
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }

  return { post, onMessage, nonce };
}
