import { escapeHtml } from './sanitize.js';

let toastTimer = null;

/**
 * Renders either a standard notification toast or a Rich Visual Toast with thumbnail & quick actions.
 */
export function showRichToast(message, levelOrOpts = 'info', actionText = '', actionCb = null) {
  if (typeof document === 'undefined') return;
  let t = document.getElementById('desivdoIgToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'desivdoIgToast';
    document.body.appendChild(t);
  }

  const opts = (levelOrOpts && typeof levelOrOpts === 'object')
    ? levelOrOpts
    : { level: levelOrOpts || 'info', actions: (actionText && typeof actionCb === 'function') ? [{ label: actionText, onClick: actionCb }] : [] };

  const level = opts.level || 'info';
  t.className = level === 'success' ? 'success' : '';
  t.innerHTML = '';

  if (opts.thumbUrl) {
    const img = document.createElement('img');
    img.className = 'dig-toast-thumb';
    img.src = opts.thumbUrl;
    img.alt = '';
    t.appendChild(img);
  }

  const body = document.createElement('div');
  body.className = 'dig-toast-body';
  body.innerHTML = `<span class="dig-toast-msg">${escapeHtml(message)}</span>${opts.metaText ? `<span class="dig-toast-meta">${escapeHtml(opts.metaText)}</span>` : ''}`;
  t.appendChild(body);

  const actions = Array.isArray(opts.actions) ? opts.actions : [];
  for (const act of actions) {
    if (!act?.label || typeof act.onClick !== 'function') continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dig-toast-btn';
    b.innerText = act.label;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      act.onClick();
    });
    t.appendChild(b);
  }

  t.style.display = 'flex';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (t) t.style.display = 'none';
  }, actions.length > 0 ? 7000 : 4200);
}
