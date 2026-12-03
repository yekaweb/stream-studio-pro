function detectTelegramChatName() {
  const selectors = [
    '.chat-info .peer-title',
    '.ChatInfo .fullName',
    '#MiddleColumn .Header .title',
    'header .peer-title'
  ];
  for (const sel of selectors) {
    const txt = (document.querySelector(sel)?.textContent || '').trim();
    if (txt && txt.length <= 60) return txt;
  }
  return 'telegram_chat';
}

function collectTelegramMediaFromDom() {
  const items = [];
  const seen = new Set();

  for (const v of document.querySelectorAll('video')) {
    const src = v.currentSrc || v.src || v.querySelector('source')?.src || '';
    if (!src || seen.has(src)) continue;
    const r = v.getBoundingClientRect();
    if (r.width < 80 && r.height < 80 && v.videoWidth < 80) continue;
    seen.add(src);
    items.push({ index: items.length, pk: `tg_v_${items.length + 1}`, kind: 'video', url: src, thumb: v.poster || '', takenAt: 0 });
  }

  for (const img of document.querySelectorAll('img.full-media, .media-photo img, .Message img[src^="blob:"], .message img[src^="blob:"], .media-viewer-aspecter img')) {
    const src = img.currentSrc || img.src || '';
    if (!src || seen.has(src)) continue;
    const r = img.getBoundingClientRect();
    if (r.width < 120 || r.height < 120) continue;
    seen.add(src);
    items.push({ index: items.length, pk: `tg_i_${items.length + 1}`, kind: 'image', url: src, thumb: src, takenAt: 0 });
  }
  return items;
}

export const telegramAdapter = {
  id: 'telegram',
  code: 'TG',
  name: 'Telegram Web',
  folderName: 'Telegram',
  hosts: ['web.telegram.org'],
  apiPatterns: [],
  keywords: [],
  cardSelector: '.media-viewer-whole, .MediaViewer, .message .attachment, .Message .content-inner',
  preferInPageBlobFetch: true,
  extractRecordsFromJson: () => [],

  parseRoute() {
    return { kind: 'chat', username: detectTelegramChatName(), itemId: '' };
  },

  extractIdFromCard: () => '',
  extractUserFromCard: detectTelegramChatName,

  extractDomFallback(card, itemId, username) {
    const scope = card || document;
    const items = [];
    const seen = new Set();

    const videos = Array.from(scope.querySelectorAll('video')).filter((v) => v.currentSrc || v.src);
    videos.forEach((v) => {
      const src = v.currentSrc || v.src;
      if (src && !seen.has(src)) {
        seen.add(src);
        items.push({ index: items.length, pk: `tg_v_${items.length + 1}`, kind: 'video', url: src, thumb: v.poster || '', takenAt: 0 });
      }
    });

    const imgs = Array.from(scope.querySelectorAll('img')).filter((img) => {
      const r = img.getBoundingClientRect();
      const s = img.currentSrc || img.src || '';
      return r.width >= 120 && r.height >= 120 && (s.startsWith('blob:') || s.startsWith('http'));
    });
    imgs.forEach((img) => {
      const src = img.currentSrc || img.src;
      if (!seen.has(src)) {
        seen.add(src);
        items.push({ index: items.length, pk: `tg_i_${items.length + 1}`, kind: 'image', url: src, thumb: src, takenAt: 0 });
      }
    });

    const finalItems = items.length > 0 ? items : collectTelegramMediaFromDom();
    if (!finalItems.length) return null;
    return {
      id: itemId || String(Date.now()),
      username: username || detectTelegramChatName(),
      postType: finalItems.length > 1 ? 'carousel' : (finalItems[0].kind === 'video' ? 'video' : 'post'),
      takenAt: 0,
      items: finalItems
    };
  }
};
