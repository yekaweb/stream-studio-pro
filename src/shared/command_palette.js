import { escapeHtml } from './sanitize.js';

const PALETTE_CSS = `
#sspCmdPaletteBackdrop {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  background: rgba(0, 0, 0, 0.72);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 72px;
  font-family: "Inter", system-ui, -apple-system, sans-serif;
  direction: ltr;
}
#sspCmdPalette {
  width: min(480px, calc(100vw - 28px));
  background: #111111;
  border: 1px solid #2c2c2c;
  border-radius: 16px;
  overflow: hidden;
  color: #ffffff;
}
#sspCmdInput {
  width: 100%;
  padding: 14px 16px;
  background: #0a0a0a;
  border: none;
  border-bottom: 1px solid #222222;
  color: #ffffff;
  font-family: inherit;
  font-size: 14px;
  outline: none;
}
#sspCmdList {
  max-height: 310px;
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.ssp-cmd-item {
  width: 100%;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 10px;
  padding: 9px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: #ffffff;
  font-family: inherit;
  cursor: pointer;
}
.ssp-cmd-item:hover, .ssp-cmd-item.active {
  background: #222222;
}
.ssp-cmd-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.ssp-cmd-main strong {
  font-size: 13px;
  font-weight: 600;
}
.ssp-cmd-main span {
  font-size: 11px;
  color: #949494;
}
.ssp-cmd-kbd {
  font-size: 10.5px;
  color: var(--accent, #34d399);
  background: #1a1a1a;
  padding: 2px 7px;
  border-radius: 6px;
  flex-shrink: 0;
}
`;

export function openCommandPalette(getCommands) {
  const existing = document.getElementById('sspCmdPaletteBackdrop');
  if (existing) {
    existing.remove();
    return;
  }

  if (!document.getElementById('sspCmdPaletteStyle')) {
    const st = document.createElement('style');
    st.id = 'sspCmdPaletteStyle';
    st.textContent = PALETTE_CSS;
    document.head.appendChild(st);
  }

  const backdrop = document.createElement('div');
  backdrop.id = 'sspCmdPaletteBackdrop';
  backdrop.innerHTML = `
    <div id="sspCmdPalette" role="dialog" aria-label="Command palette">
      <input type="text" id="sspCmdInput" placeholder="Type a command or platform (Ctrl+K)..." autocomplete="off" />
      <div id="sspCmdList"></div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const input = backdrop.querySelector('#sspCmdInput');
  const listEl = backdrop.querySelector('#sspCmdList');
  const allCommands = typeof getCommands === 'function' ? (getCommands() || []) : [];
  let filtered = allCommands.slice();
  let selectedIdx = 0;

  const close = () => {
    window.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
  };

  function runSelected(cmd) {
    if (!cmd) return;
    close();
    if (typeof cmd.run === 'function') cmd.run();
  }

  function render() {
    const q = String(input.value || '').trim().toLowerCase();
    filtered = allCommands.filter((c) => !q || `${c.title} ${c.subtitle || ''}`.toLowerCase().includes(q));
    if (selectedIdx >= filtered.length) selectedIdx = Math.max(0, filtered.length - 1);

    listEl.innerHTML = '';
    if (!filtered.length) {
      listEl.innerHTML = '<div style="padding:14px;text-align:center;color:#949494;font-size:12px;">No matching commands</div>';
      return;
    }

    filtered.forEach((cmd, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ssp-cmd-item ${idx === selectedIdx ? 'active' : ''}`;
      btn.innerHTML = `
        <span class="ssp-cmd-main">
          <strong>${escapeHtml(cmd.title)}</strong>
          ${cmd.subtitle ? `<span>${escapeHtml(cmd.subtitle)}</span>` : ''}
        </span>
        ${cmd.shortcut ? `<span class="ssp-cmd-kbd">${escapeHtml(cmd.shortcut)}</span>` : ''}
      `;
      btn.addEventListener('click', () => runSelected(cmd));
      listEl.appendChild(btn);
    });
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIdx = Math.min(filtered.length - 1, selectedIdx + 1);
      render();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIdx = Math.max(0, selectedIdx - 1);
      render();
    } else if (e.key === 'Enter' && filtered[selectedIdx]) {
      e.preventDefault();
      runSelected(filtered[selectedIdx]);
    }
  }

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  input.addEventListener('input', () => {
    selectedIdx = 0;
    render();
  });
  window.addEventListener('keydown', onKeyDown, true);
  render();
  input.focus();
}

export function bindCommandPaletteShortcut(getCommands) {
  if (typeof window === 'undefined' || window.__sspCmdShortcutBound) return;
  window.__sspCmdShortcutBound = true;
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey || e.altKey) && e.key.toLowerCase() === 'k') {
      const tag = String(e.target?.tagName || '').toLowerCase();
      if ((tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) && !e.shiftKey && !e.altKey) {
        return;
      }
      e.preventDefault();
      openCommandPalette(getCommands);
    }
  });
}
