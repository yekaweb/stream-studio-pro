import { createLogger } from './logger.js';

const log = createLogger('chat-logger');

const CHAT_SELECTORS = [
  '.chat-scrollable-area__message-container .chat-line__message', // Twitch
  '[data-test-selector="chat-line-message"]',
  '[class*="chat-entry"]', // Kick
  '#chatroom .chat-message-item',
  '[class*="live_chatting_message"]', // CHZZK
  '[class*="chatting-list"] li', // SOOP / Afreeca
  '.chat-list .chat-item', // Trovo / Bigo / Aparat
  '[data-e2e="chat-message"]', // TikTok
  '.rumble-chat--message',
  'yt-live-chat-text-message-renderer' // YouTube Live Chat
];

export function formatSrtTimestamp(ms) {
  const safeMs = Math.max(0, Math.floor(Number(ms) || 0));
  const hrs = Math.floor(safeMs / 3600000);
  const mins = Math.floor((safeMs % 3600000) / 60000);
  const secs = Math.floor((safeMs % 60000) / 1000);
  const millis = safeMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function buildChatSrt(messages = []) {
  if (!Array.isArray(messages) || messages.length === 0) return '';
  const blocks = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const startMs = Math.max(0, Number(m.offsetMs) || 0);
    const nextMs = messages[i + 1] ? Number(messages[i + 1].offsetMs) : startMs + 4500;
    const endMs = Math.max(startMs + 1500, Math.min(startMs + 6000, nextMs));
    const author = String(m.author || 'Viewer').trim();
    const text = String(m.text || '').trim();
    if (!text) continue;
    blocks.push(`${blocks.length + 1}\n${formatSrtTimestamp(startMs)} --> ${formatSrtTimestamp(endMs)}\n${author}: ${text}`);
  }
  return blocks.join('\n\n');
}

function extractAuthorAndText(node) {
  if (!node || typeof node.querySelector !== 'function') return null;
  const authorEl = node.querySelector('.chat-author__display-name, [class*="username"], [class*="author"], [data-e2e="chat-message-owner"], #author-name, strong');
  const textEl = node.querySelector('.text-fragment, [class*="message-text"], [class*="chat-body"], [data-e2e="chat-message-content"], #message, span:last-child');
  const author = (authorEl?.textContent || '').trim() || 'Viewer';
  let text = (textEl?.textContent || node.textContent || '').trim();
  if (authorEl && text.startsWith(author)) {
    text = text.slice(author.length).replace(/^[:\s]+/, '').trim();
  }
  if (!text || text.length > 300) return null;
  return { author: author.slice(0, 48), text };
}

export function createLiveChatLogger() {
  let observer = null;
  let startedAt = 0;
  let running = false;
  let messages = [];
  const seenKeys = new Set();

  function captureNode(node) {
    if (!running || !node || node.nodeType !== 1) return;
    const targets = [];
    for (const sel of CHAT_SELECTORS) {
      if (node.matches?.(sel)) targets.push(node);
      const nested = node.querySelectorAll?.(sel);
      if (nested?.length) {
        for (const el of nested) targets.push(el);
      }
    }
    for (const el of targets) {
      const parsed = extractAuthorAndText(el);
      if (!parsed) continue;
      const bucket = Math.floor((Date.now() - startedAt) / 2000);
      const dedupeKey = `${parsed.author}|${parsed.text}|${bucket}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      if (seenKeys.size > 4000) seenKeys.clear();
      messages.push({
        offsetMs: Math.max(0, Date.now() - startedAt),
        author: parsed.author,
        text: parsed.text
      });
    }
  }

  return {
    start(startTimeMs = Date.now()) {
      this.stop();
      if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
      startedAt = startTimeMs;
      messages = [];
      seenKeys.clear();
      running = true;
      try {
        observer = new MutationObserver((mutations) => {
          for (const m of mutations) {
            for (const added of m.addedNodes) captureNode(added);
          }
        });
        observer.observe(document.body, { childList: true, subtree: true });

        // YouTube renders Live Chat inside a same-origin #chatframe iframe
        const chatDoc = document.querySelector('iframe#chatframe')?.contentDocument;
        if (chatDoc?.body) {
          observer.observe(chatDoc.body, { childList: true, subtree: true });
        }
      } catch (err) {
        log.debug('Chat observer attach skipped', err);
      }
    },

    stop() {
      running = false;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      const snapshot = messages.slice();
      messages = [];
      return snapshot;
    },

    getCount() {
      return messages.length;
    }
  };
}
