import { formatMiniTime, formatBytes } from '../shared/format.js';
import { createLogger } from '../shared/logger.js';

const log = createLogger('pip-bar');

export function removePipControlBar() {
  try {
    const pipWin = window.documentPictureInPicture?.window;
    pipWin?.document?.getElementById('desivdoWaPipBar')?.remove();
  } catch (err) {
    log.debug('removePipControlBar skipped', err);
  }
}

export function updatePipControlBar({
  recordingState,
  videoMode,
  totalElapsedSec,
  bytesRecorded,
  onSwitchMode,
  onTogglePause,
  onStop
}) {
  try {
    const pipWin = window.documentPictureInPicture?.window;
    if (!pipWin || pipWin.closed || !pipWin.document?.body) return;

    if (recordingState !== 'RECORDING' && recordingState !== 'PAUSED') {
      removePipControlBar();
      return;
    }

    const pipDoc = pipWin.document;
    let bar = pipDoc.getElementById('desivdoWaPipBar');
    const isPaused = recordingState === 'PAUSED';
    const canSwitch = videoMode !== 'tab_fallback';

    if (!bar) {
      bar = pipDoc.createElement('div');
      bar.id = 'desivdoWaPipBar';
      bar.style.cssText = [
        'position:fixed', 'top:8px', 'left:50%', 'transform:translateX(-50%)',
        'z-index:2147483647', 'display:flex', 'align-items:center', 'gap:4px',
        'padding:4px 8px', 'border-radius:999px', 'background:#111111',
        'border:1px solid #333333', 'color:#ffffff',
        'font-family:"Inter","Segoe UI",sans-serif', 'font-size:10.5px',
        'font-weight:600', 'direction:ltr', 'user-select:none',
        'max-width:96vw', 'flex-wrap:wrap', 'justify-content:center'
      ].join('!important;') + '!important;';

      const makeBtn = (id, text, title, onClick, extraStyle = '') => {
        const b = pipDoc.createElement('button');
        b.id = id;
        b.type = 'button';
        b.textContent = text;
        b.title = title;
        b.style.cssText = `padding:2px 7px;border-radius:6px;border:1px solid #2e2e2e;background:#1f1f1f;color:#b4b4b4;font-size:10px;font-weight:600;cursor:pointer;font-family:inherit;${extraStyle}`;
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          e.preventDefault();
          onClick();
        });
        return b;
      };

      const badge = pipDoc.createElement('span');
      badge.id = 'dwaPipBadge';
      badge.style.cssText = 'color:#f38896;padding:0 5px;white-space:nowrap;direction:ltr;font-variant-numeric:tabular-nums;';
      bar.appendChild(badge);

      if (canSwitch) {
        bar.appendChild(makeBtn('dwaPipModeSbs', 'Dual', 'Side-by-Side layout', () => onSwitchMode('both_sbs')));
        bar.appendChild(makeBtn('dwaPipModePip', 'PiP', 'Picture-in-Picture layout', () => onSwitchMode('both_pip')));
        bar.appendChild(makeBtn('dwaPipModeRemote', 'Remote', 'Remote Only', () => onSwitchMode('remote_only')));
        bar.appendChild(makeBtn('dwaPipModeLocal', 'Self', 'Self Only', () => onSwitchMode('local_only')));
      }

      bar.appendChild(makeBtn('dwaPipPauseBtn', 'Pause', 'Pause / Resume', onTogglePause));
      bar.appendChild(makeBtn('dwaPipStopBtn', 'Stop', 'Stop & Save recording', onStop, 'background:#2c1a20;color:#f38896;border-color:#5c2a36;'));
      pipDoc.body.appendChild(bar);
    }

    const badgeEl = pipDoc.getElementById('dwaPipBadge');
    if (badgeEl) {
      badgeEl.textContent = `${isPaused ? 'PAUSED' : 'REC'} ${formatMiniTime(totalElapsedSec)} | ${formatBytes(bytesRecorded)}`;
      badgeEl.style.color = isPaused ? '#e5a93b' : '#f38896';
    }
    const pauseEl = pipDoc.getElementById('dwaPipPauseBtn');
    if (pauseEl) pauseEl.textContent = isPaused ? 'Resume' : 'Pause';

    const modeMap = {
      both_sbs: 'dwaPipModeSbs',
      both_pip: 'dwaPipModePip',
      remote_only: 'dwaPipModeRemote',
      local_only: 'dwaPipModeLocal'
    };
    for (const [mKey, btnId] of Object.entries(modeMap)) {
      const b = pipDoc.getElementById(btnId);
      if (b) {
        const active = videoMode === mKey;
        b.style.background = active ? '#ffffff' : '#1f1f1f';
        b.style.borderColor = active ? '#ffffff' : '#2e2e2e';
        b.style.color = active ? '#000000' : '#b4b4b4';
      }
    }
  } catch (err) {
    log.debug('updatePipControlBar skipped', err);
  }
}
