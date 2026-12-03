function createIranianMessengerAdapter({ id, code, name, folderName, hosts }) {
  function detectChatName() {
    const selectors = ['header h1', 'header h2', 'header .title', '.chat-header .name', '.peer-title', '[class*="Header"] [class*="Title"]'];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || '').trim();
      if (txt && txt.length <= 60) return txt;
    }
    return `${id}_channel`;
  }

  return {
    id,
    code,
    name,
    folderName,
    hosts,
    apiPatterns: [],
    keywords: [],
    cardSelector: '',
    preferInPageBlobFetch: true,
    extractRecordsFromJson: () => [],

    parseRoute() {
      return { kind: 'chat', username: detectChatName(), itemId: '' };
    },

    extractIdFromCard: () => '',
    extractUserFromCard: detectChatName,

    extractDomFallback(card, itemId, username) {
      const scope = card || document;
      const items = [];
      const seen = new Set();

      for (const v of scope.querySelectorAll('video')) {
        const src = v.currentSrc || v.src || v.querySelector('source')?.src || '';
        if (!src || seen.has(src)) continue;
        const r = v.getBoundingClientRect();
        if (r.width < 80 && r.height < 80 && v.videoWidth < 80) continue;
        seen.add(src);
        items.push({ index: items.length, pk: `${id}_v_${items.length + 1}`, kind: 'video', url: src, thumb: v.poster || '', takenAt: 0 });
      }

      for (const img of scope.querySelectorAll('img')) {
        const src = img.currentSrc || img.src || '';
        if (!src || seen.has(src) || src.startsWith('data:')) continue;
        const r = img.getBoundingClientRect();
        if (r.width < 140 || r.height < 140) continue;
        seen.add(src);
        items.push({ index: items.length, pk: `${id}_i_${items.length + 1}`, kind: 'image', url: src, thumb: src, takenAt: 0 });
      }

      if (!items.length) return null;
      return {
        id: itemId || String(Date.now()),
        username: username || detectChatName(),
        postType: items.length > 1 ? 'carousel' : (items[0].kind === 'video' ? 'video' : 'post'),
        takenAt: 0,
        items
      };
    }
  };
}

export const rubikaAdapter = createIranianMessengerAdapter({
  id: 'rubika',
  code: 'RB',
  name: 'Rubika Web',
  folderName: 'Rubika',
  hosts: ['web.rubika.ir', 'rubika.ir']
});

export const baleAdapter = createIranianMessengerAdapter({
  id: 'bale',
  code: 'BL',
  name: 'Bale Web',
  folderName: 'Bale',
  hosts: ['web.bale.ai', 'bale.ai']
});

export const eitaaAdapter = createIranianMessengerAdapter({
  id: 'eitaa',
  code: 'ET',
  name: 'Eitaa Web',
  folderName: 'Eitaa',
  hosts: ['web.eitaa.com', 'eitaa.com']
});
