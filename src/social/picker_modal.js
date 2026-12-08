import { escapeHtml, sanitizeFilename } from '../shared/sanitize.js';
import { buildZipBlob } from '../shared/zip_builder.js';

const DOWNLOAD_SVG = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>';
const CLOSE_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const CHECK_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

export function openPickerModal({
  title,
  subtitle,
  username,
  typeTag,
  code,
  postedAt = 0,
  items: initialItems = [],
  folderPreview,
  onDownloadItem,
  onToast,
  onShowFile,
  isLoading: initialLoading = false,
  loadingText: initialLoadingText = 'Searching all available qualities...',
  defaultSelectRecommended = false
}) {
  document.getElementById('desivdoIgPickerBackdrop')?.remove();
  let items = Array.isArray(initialItems) ? initialItems.slice() : [];
  let isLoading = Boolean(initialLoading);
  let loadingText = initialLoadingText;
  let emptyText = 'No downloadable qualities found for this video. Try "Record Stream" to capture it cleanly.';

  const computeInitialSelection = () => {
    if (!items.length) return new Set();
    if (defaultSelectRecommended) {
      const recIdx = items.findIndex((it) => it?.recommended);
      return new Set([recIdx >= 0 ? recIdx : 0]);
    }
    return new Set(items.map((_, i) => i));
  };
  let selectedSet = computeInitialSelection();

  const backdrop = document.createElement('div');
  backdrop.id = 'desivdoIgPickerBackdrop';
  backdrop.innerHTML = `
    <div class="dig-modal">
      <div class="dig-modal-header">
        <div class="dig-modal-title-wrap">
          <div class="dig-float-brand">${DOWNLOAD_SVG}</div>
          <div>
            <h3 class="dig-modal-title">${escapeHtml(title)}</h3>
            <div class="dig-modal-sub" id="digModalSub">${escapeHtml(subtitle)}</div>
          </div>
        </div>
        <button type="button" class="dig-modal-close" id="digPickerCloseBtn" title="Close">${CLOSE_SVG}</button>
      </div>
      <div class="dig-modal-toolbar">
        <div class="dig-toolbar-group">
          <button type="button" class="dig-tool-btn" id="digSelectAllBtn">Select All</button>
          <button type="button" class="dig-tool-btn" id="digSelectNoneBtn">Clear</button>
          <button type="button" class="dig-tool-btn" id="digSelectPhotosBtn">Photos Only</button>
          <button type="button" class="dig-tool-btn" id="digSelectVideosBtn">Videos Only</button>
        </div>
        <span class="dig-folder-tag">Downloads/${escapeHtml(folderPreview)}</span>
      </div>
      <div class="dig-modal-grid" id="digPickerGrid"></div>
      <div class="dig-modal-footer">
        <span class="dig-footer-status" id="digFooterStatus">${selectedSet.size} of ${items.length} selected</span>
        <div class="dig-toolbar-group">
          <button type="button" class="dig-tool-btn" id="digBatchZipBtn">Save ZIP (${selectedSet.size})</button>
          <button type="button" class="dig-btn-download-batch" id="digBatchDlBtn">Save Selected (${selectedSet.size})</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const grid = backdrop.querySelector('#digPickerGrid');
  const subEl = backdrop.querySelector('#digModalSub');
  const statusEl = backdrop.querySelector('#digFooterStatus');
  const batchBtn = backdrop.querySelector('#digBatchDlBtn');
  const zipBtn = backdrop.querySelector('#digBatchZipBtn');

  function updateFooter() {
    const c = selectedSet.size;
    if (statusEl) statusEl.innerText = isLoading && items.length === 0 ? 'Scanning qualities...' : `${c} of ${items.length} selected`;
    if (batchBtn) { batchBtn.disabled = c === 0; batchBtn.innerText = `Save Selected (${c})`; }
    if (zipBtn) { zipBtn.disabled = c === 0; zipBtn.innerText = `Save ZIP (${c})`; }
  }

  function renderGrid() {
    grid.innerHTML = '';
    if (isLoading) {
      const loader = document.createElement('div');
      loader.className = 'dig-modal-loading';
      loader.innerHTML = `<span class="dig-spinner" aria-hidden="true"></span><span>${escapeHtml(loadingText)}</span>`;
      grid.appendChild(loader);
    }
    if (!isLoading && items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'dig-modal-empty';
      empty.innerText = emptyText;
      grid.appendChild(empty);
      updateFooter();
      return;
    }
    items.forEach((item, idx) => {
      const isSel = selectedSet.has(idx);
      const card = document.createElement('div');
      card.className = `dig-slide-card ${isSel ? 'selected' : ''}`;
      card.innerHTML = `
        <img class="dig-slide-thumb" src="${escapeHtml(item.thumb || item.url)}" alt="Slide ${idx + 1}" loading="lazy" />
        <div class="dig-slide-top">
          <span class="dig-slide-check">${isSel ? CHECK_SVG : ''}</span>
          <div class="dig-slide-badges">
            ${item.recommended ? '<span class="dig-slide-rec">Best</span>' : ''}
            <span class="dig-slide-type ${escapeHtml(item.kind)}">${(item.kind === 'audio' || item.ext === 'm4a' || item.ext === 'mp3' || item.ext === 'wav') ? 'AUDIO' : (item.kind === 'video' ? 'VIDEO' : 'PHOTO')}</span>
          </div>
        </div>
        <div class="dig-slide-bottom">
          <span class="dig-slide-num">${item.label ? escapeHtml(item.label) : `Slide #${idx + 1}`}</span>
          <button type="button" class="dig-slide-single-dl" title="Save this item">${DOWNLOAD_SVG}</button>
        </div>
      `;
      card.addEventListener('click', (e) => {
        if (e.target.closest('.dig-slide-single-dl')) return;
        if (selectedSet.has(idx)) selectedSet.delete(idx); else selectedSet.add(idx);
        card.classList.toggle('selected', selectedSet.has(idx));
        const chk = card.querySelector('.dig-slide-check');
        if (chk) chk.innerHTML = selectedSet.has(idx) ? CHECK_SVG : '';
        updateFooter();
      });
      card.querySelector('.dig-slide-single-dl')?.addEventListener('click', async (e) => {
        e.stopPropagation();
        const b = e.currentTarget;
        b.innerText = '...';
        const dl = await onDownloadItem(item, { username, typeTag, code, postedAt: item.takenAt || postedAt, totalCount: items.length });
        b.innerHTML = dl.ok ? CHECK_SVG : '!';
        if (dl.ok) onToast(`Slide #${idx + 1} saved to ${dl.folder}`, 'success');
      });
      grid.appendChild(card);
    });
    updateFooter();
  }

  renderGrid();
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  backdrop.querySelector('#digPickerCloseBtn')?.addEventListener('click', () => backdrop.remove());
  backdrop.querySelector('#digSelectAllBtn')?.addEventListener('click', () => { items.forEach((_, i) => selectedSet.add(i)); renderGrid(); });
  backdrop.querySelector('#digSelectNoneBtn')?.addEventListener('click', () => { selectedSet.clear(); renderGrid(); });
  backdrop.querySelector('#digSelectPhotosBtn')?.addEventListener('click', () => { selectedSet.clear(); items.forEach((it, i) => { if (it.kind === 'image') selectedSet.add(i); }); renderGrid(); });
  backdrop.querySelector('#digSelectVideosBtn')?.addEventListener('click', () => { selectedSet.clear(); items.forEach((it, i) => { if (it.kind === 'video') selectedSet.add(i); }); renderGrid(); });

  batchBtn?.addEventListener('click', async () => {
    const chosen = Array.from(selectedSet).sort((a, b) => a - b);
    if (!chosen.length) return;
    batchBtn.disabled = true;
    let done = 0;
    let lastFile = '';
    for (const idx of chosen) {
      done += 1;
      batchBtn.innerText = `Saving ${done} of ${chosen.length}...`;
      if (statusEl) statusEl.innerText = `Saving slide #${idx + 1} (${done}/${chosen.length})...`;
      const dl = await onDownloadItem(items[idx], { username, typeTag, code, postedAt: items[idx].takenAt || postedAt, totalCount: items.length });
      if (dl.ok) lastFile = dl.filename;
      await new Promise((r) => setTimeout(r, 260));
    }
    backdrop.remove();
    onToast(`Saved ${done} files to Downloads/${folderPreview}`, 'success', 'Show Folder', () => onShowFile(lastFile));
  });

  zipBtn?.addEventListener('click', async () => {
    const chosen = Array.from(selectedSet).sort((a, b) => a - b);
    if (!chosen.length) return;
    zipBtn.disabled = true;
    if (batchBtn) batchBtn.disabled = true;

    const entries = [];
    let fetchedCount = 0;
    for (const idx of chosen) {
      fetchedCount += 1;
      zipBtn.innerText = `Packing ${fetchedCount}/${chosen.length}...`;
      const item = items[idx];
      const extMatch = String(item.url || '').match(/\.(mp4|webm|m4a|png|webp|gif|jpeg|jpg)(?:[?#]|$)/i);
      const ext = item.ext || (extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : (item.kind === 'video' ? 'mp4' : 'jpg'));
      const entryName = `${sanitizeFilename(username || 'media', 'media', 24)}_${String(idx + 1).padStart(2, '0')}.${ext}`;
      let added = false;
      try {
        const resp = await fetch(item.url, { credentials: 'omit' });
        if (resp.ok) {
          const ct = (resp.headers.get('content-type') || '').toLowerCase();
          if (!ct.includes('xml') && !ct.includes('html')) {
            const buf = await resp.arrayBuffer();
            if (buf.byteLength >= 64) {
              entries.push({ name: entryName, data: new Uint8Array(buf) });
              added = true;
            }
          }
        }
      } catch (_) {
        // Fall through to CORS-free background worker fetch
      }
      if (!added && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        try {
          const bgRes = await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: 'FETCH_MEDIA_BYTES_FOR_ZIP', url: item.url }, (r) => {
              if (chrome.runtime.lastError) { resolve(null); return; }
              resolve(r);
            });
          });
          if (bgRes?.success && bgRes.base64) {
            const bin = atob(bgRes.base64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            entries.push({ name: entryName, data: bytes });
            added = true;
          }
        } catch (_) {
          // Handled below
        }
      }
      if (!added && statusEl) {
        statusEl.innerText = `Skipped inaccessible slide #${idx + 1}`;
      }
    }

    if (!entries.length) {
      zipBtn.disabled = false;
      updateFooter();
      onToast('Could not pack selected slides into ZIP; try Save Selected instead.', 'info');
      return;
    }

    const zipName = `${sanitizeFilename(username || 'media', 'media', 24)}_${entries.length}items_${Date.now()}.zip`;
    const zipBlob = buildZipBlob(entries);
    const zipUrl = URL.createObjectURL(zipBlob);
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'REGISTER_PENDING_DOWNLOAD_FOLDER', fileName: zipName, folder: folderPreview });
    }
    const a = document.createElement('a');
    a.href = zipUrl;
    a.download = zipName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(zipUrl), 30000);

    backdrop.remove();
    onToast(`Packed ${entries.length} files into ${zipName}`, 'success', 'Show Folder', () => onShowFile(zipName));
  });

  return {
    updateItems(nextItems, opts = {}) {
      if (!document.contains(backdrop)) return;
      items = Array.isArray(nextItems) ? nextItems.slice() : [];
      if (typeof opts.isLoading === 'boolean') isLoading = opts.isLoading;
      if (typeof opts.loadingText === 'string') loadingText = opts.loadingText;
      if (typeof opts.emptyText === 'string') emptyText = opts.emptyText;
      if (opts.subtitle && subEl) subEl.innerText = opts.subtitle;
      if (opts.username) username = opts.username;
      if (opts.code) code = opts.code;
      if (opts.typeTag) typeTag = opts.typeTag;
      selectedSet = computeInitialSelection();
      renderGrid();
    },
    setLoading(loading, text) {
      if (!document.contains(backdrop)) return;
      isLoading = Boolean(loading);
      if (typeof text === 'string') loadingText = text;
      renderGrid();
    },
    close() {
      backdrop.remove();
    }
  };
}
