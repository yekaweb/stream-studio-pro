import { createWindowBridge } from '../shared/bridge.js';
import { resolveRecordingFormat, extFromMime, blobToBase64 } from '../shared/format.js';
import { sanitizeFilename } from '../shared/sanitize.js';
import { createLogger } from '../shared/logger.js';
import { createWebRtcTap } from './webrtc_tap.js';
import { createCanvasCompositor } from './compositor.js';
import { createAudioMixer } from './audio_mixer.js';
import { updatePipControlBar, removePipControlBar } from './pip_bar.js';

const log = createLogger('session-main');

if (!window.__sspSessionMainInitialized) {
  window.__sspSessionMainInitialized = true;

  const bridge = createWindowBridge('SSP_SESSION_BRIDGE', 'MAIN', 'data-ssp-session-nonce');

  let recordingState = 'IDLE';
  let mediaRecorder = null;
  let activeCompositeStream = null;
  let displayCaptureStream = null;
  let recordingChunks = [];
  let selectedMimeType = 'video/webm';
  let selectedFileExt = 'webm';
  let selectedFormatLabel = 'WebM (VP8)';
  let currentSessionId = null;

  let sessionStartTime = 0;
  let partStartTime = 0;
  let pausedElapsedTotal = 0;
  let pausedElapsedPart = 0;
  let pauseStartTime = 0;
  let totalElapsedSec = 0;
  let partElapsedSec = 0;
  let partCounter = 1;
  let isSplittingPart = false;
  let callWasActiveDuringRec = false;
  let lostCallTicks = 0;
  let tickerInterval = null;
  let zeroByteWatchdog = null;
  let recoveryAttempt = 0;
  let statusEmitTimer = null;

  let currentConfig = {
    videoMode: 'both_sbs',
    audioMode: 'both',
    videoFormat: 'mp4',
    saveMethod: 'single_safe',
    splitMinutes: 30,
    contactName: 'Video_Session',
    avatarUrl: '',
    targetFolder: 'StreamStudio_Sessions',
    openPreviewOnStop: false
  };

  const downloadAckResolvers = new Map();

  function emitToast(message, level = 'info') {
    bridge.post('SSP_TOAST', { message, level });
  }

  function scheduleStatusEmit() {
    if (statusEmitTimer) return;
    statusEmitTimer = setTimeout(() => {
      statusEmitTimer = null;
      const s = tap.collectActiveStreams();
      bridge.post('SSP_CALL_STATUS', {
        inCall: s.inCall,
        hasRemoteVideo: Boolean(s.remoteVideoTrack || s.domRemoteVideoEl),
        hasLocalVideo: Boolean(s.localVideoTrack || s.domLocalVideoEl),
        hasRemoteAudio: s.remoteAudioList.length > 0,
        hasLocalAudio: s.localAudioList.length > 0
      });
    }, 300);
  }

  const tap = createWebRtcTap(scheduleStatusEmit);
  const compositor = createCanvasCompositor(tap.collectActiveStreams);
  const audioMixer = createAudioMixer(emitToast);

  function waitForDownloadAck(token, timeoutMs = 450) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        downloadAckResolvers.delete(token);
        resolve(false);
      }, timeoutMs);
      downloadAckResolvers.set(token, () => {
        clearTimeout(timer);
        downloadAckResolvers.delete(token);
        resolve(true);
      });
    });
  }

  function getModeLabel(mode) {
    const map = {
      both_sbs: 'Side-by-Side',
      both_pip: 'Picture-in-Picture',
      remote_only: 'Remote Only',
      local_only: 'Self Only',
      tab_fallback: 'Browser Tab'
    };
    return map[mode] || mode;
  }

  function getModeTag(mode) {
    const map = {
      both_sbs: 'Both_SBS',
      both_pip: 'Both_PiP',
      remote_only: 'Remote',
      local_only: 'Self',
      tab_fallback: 'Tab'
    };
    return map[mode] || 'Session';
  }

  function emitRecState() {
    const bytesRecorded = recordingChunks.reduce((acc, c) => acc + (c.size || 0), 0);
    bridge.post('SSP_REC_STATE', {
      sessionId: currentSessionId,
      state: recordingState,
      elapsedSeconds: totalElapsedSec,
      partElapsedSeconds: partElapsedSec,
      bytesRecorded,
      partNumber: partCounter,
      videoMode: currentConfig.videoMode,
      audioMode: currentConfig.audioMode,
      saveMethod: currentConfig.saveMethod,
      splitMinutes: currentConfig.splitMinutes
    });
  }

  function syncPipBar() {
    const bytesRecorded = recordingChunks.reduce((acc, c) => acc + (c.size || 0), 0);
    updatePipControlBar({
      recordingState,
      videoMode: currentConfig.videoMode,
      totalElapsedSec,
      bytesRecorded,
      onSwitchMode: switchVideoModeLive,
      onTogglePause: togglePauseResume,
      onStop: () => stopRecording('')
    });
  }

  function switchVideoModeLive(newMode) {
    if (!newMode || newMode === 'tab_fallback' || currentConfig.videoMode === 'tab_fallback') return;
    if (currentConfig.videoMode === newMode) return;
    currentConfig.videoMode = newMode;
    if (recordingState === 'RECORDING') compositor.requestFrameNow(currentConfig);
    syncPipBar();
    emitRecState();
    emitToast(`Layout switched to ${getModeLabel(newMode)}`, 'info');
  }

  function cleanupAllResources() {
    clearTimeout(zeroByteWatchdog);
    zeroByteWatchdog = null;
    recoveryAttempt = 0;
    removePipControlBar();
    compositor.stopLoop();
    clearInterval(tickerInterval);
    tickerInterval = null;
    audioMixer.cleanup();

    if (displayCaptureStream) {
      displayCaptureStream.getTracks().forEach((t) => t.stop());
      displayCaptureStream = null;
    }
    if (activeCompositeStream) {
      activeCompositeStream.getTracks().forEach((t) => {
        if (!tap.isObservedTrack(t.id)) t.stop();
      });
      activeCompositeStream = null;
    }

    mediaRecorder = null;
    recordingChunks = [];
    recordingState = 'IDLE';
    currentSessionId = null;
    totalElapsedSec = 0;
    partElapsedSec = 0;
    partCounter = 1;
    isSplittingPart = false;
  }

  async function saveChunksToDisk(chunks, partNum, durationSec, isIntermediatePart, explicitSessionId = null) {
    const sid = explicitSessionId || currentSessionId;
    if (!chunks || chunks.length === 0) {
      if (!isIntermediatePart) emitToast('No recording data was captured.', 'warn');
      return;
    }

    const finalBlob = new Blob(chunks, { type: selectedMimeType || 'video/webm' });
    const ext = extFromMime(selectedMimeType, selectedFileExt || 'webm');
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '') + '_' +
      String(now.getHours()).padStart(2, '0') +
      String(now.getMinutes()).padStart(2, '0') +
      String(now.getSeconds()).padStart(2, '0');

    const safeContact = sanitizeFilename(currentConfig.contactName, 'Video_Session');
    const partSuffix = (currentConfig.saveMethod === 'auto_split' || partNum > 1) ? `_Part${partNum}` : '';
    const fileName = `SSP_${safeContact}_${getModeTag(currentConfig.videoMode)}${partSuffix}_${dateStr}.${ext}`;
    const targetFolder = currentConfig.targetFolder || 'StreamStudio_Sessions';
    const downloadToken = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const previewSlices = [];
    const shouldOpenPreview = !isIntermediatePart && (currentConfig.saveMethod === 'standard_live' || currentConfig.openPreviewOnStop);
    const maxPreviewBytes = finalBlob.size <= 48 * 1024 * 1024
      ? finalBlob.size
      : (shouldOpenPreview && !selectedMimeType.includes('mp4') ? 24 * 1024 * 1024 : 0);

    if (!isIntermediatePart && maxPreviewBytes > 0) {
      try {
        const sliceSize = 2 * 1024 * 1024;
        const totalSlices = Math.ceil(maxPreviewBytes / sliceSize);
        for (let i = 0; i < totalSlices; i++) {
          const slice = finalBlob.slice(i * sliceSize, Math.min(finalBlob.size, (i + 1) * sliceSize));
          previewSlices.push(await blobToBase64(slice));
        }
      } catch (err) {
        log.warn('Preview slice encoding failed', err);
      }
    }

    bridge.post('SSP_PREPARE_DOWNLOAD', {
      downloadToken,
      sessionId: sid,
      fileName,
      targetFolder,
      contactName: currentConfig.contactName || 'Participant',
      avatarUrl: currentConfig.avatarUrl || '',
      duration: durationSec,
      fileSize: finalBlob.size,
      mimeType: selectedMimeType,
      formatLabel: selectedFormatLabel,
      partNumber: partNum,
      isIntermediatePart,
      openPreview: shouldOpenPreview,
      previewSlices
    });

    await waitForDownloadAck(downloadToken, 500);

    const blobUrl = URL.createObjectURL(finalBlob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);

    if (!isIntermediatePart) {
      bridge.post('SSP_REC_COMPLETED', {
        sessionId: sid,
        fileName,
        targetFolder,
        fileSize: finalBlob.size,
        duration: durationSec
      });
    }
  }

  function startMediaRecorderInstance(overrideStream = null, overrideMime = null) {
    clearTimeout(zeroByteWatchdog);
    recordingChunks = [];
    const targetStream = overrideStream || activeCompositeStream;
    const mimeToUse = overrideMime !== null ? overrideMime : selectedMimeType;

    const options = { videoBitsPerSecond: 2500000 };
    if (mimeToUse && MediaRecorder.isTypeSupported(mimeToUse)) {
      options.mimeType = mimeToUse;
      selectedMimeType = mimeToUse;
    }

    const mr = new MediaRecorder(targetStream, options);
    mediaRecorder = mr;

    let lastChunkEmit = 0;
    mr.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        recordingChunks.push(e.data);
        recoveryAttempt = 0;
        clearTimeout(zeroByteWatchdog);
        const now = Date.now();
        if (now - lastChunkEmit > 500) {
          lastChunkEmit = now;
          emitRecState();
        }
      }
    };

    mr.onerror = (ev) => log.error('MediaRecorder error', ev?.error || ev);

    mr.onstop = async () => {
      clearTimeout(zeroByteWatchdog);
      if (mr.__sspRecovering) return;

      const capturedChunks = recordingChunks.slice();
      const finishedPart = partCounter;
      const partDuration = partElapsedSec;
      const wasSplit = isSplittingPart;
      const finishedSessionId = currentSessionId;

      if (wasSplit) {
        isSplittingPart = false;
        partCounter += 1;
        partStartTime = Date.now();
        pausedElapsedPart = 0;
        partElapsedSec = 0;
        if (recordingState === 'RECORDING' && activeCompositeStream) startMediaRecorderInstance();
        await saveChunksToDisk(capturedChunks, finishedPart, partDuration, true, finishedSessionId);
        emitToast(`Part ${finishedPart} saved. Continuing Part ${partCounter} automatically.`, 'success');
      } else {
        await saveChunksToDisk(capturedChunks, finishedPart, totalElapsedSec, false, finishedSessionId);
        cleanupAllResources();
        bridge.post('SSP_REC_STOPPED', { sessionId: finishedSessionId });
        emitRecState();
      }
    };

    mr.start(1000);

    zeroByteWatchdog = setTimeout(() => {
      if (recordingState !== 'RECORDING' || mediaRecorder !== mr || recordingChunks.length > 0) return;
      recoveryAttempt += 1;
      log.warn(`0-byte stall detected (attempt ${recoveryAttempt})`);

      if (recoveryAttempt === 1) {
        mr.__sspRecovering = true;
        mr.stop();
        startMediaRecorderInstance(activeCompositeStream, '');
      } else if (recoveryAttempt === 2) {
        mr.__sspRecovering = true;
        mr.stop();
        const vTracks = activeCompositeStream.getVideoTracks();
        const streams = tap.collectActiveStreams();
        const fallbackTracks = [...vTracks];
        if (streams.remoteAudioList[0]) fallbackTracks.push(streams.remoteAudioList[0]);
        activeCompositeStream = new MediaStream(fallbackTracks);
        startMediaRecorderInstance(activeCompositeStream, '');
      } else if (recoveryAttempt === 3) {
        mr.__sspRecovering = true;
        mr.stop();
        activeCompositeStream = new MediaStream(activeCompositeStream.getVideoTracks());
        startMediaRecorderInstance(activeCompositeStream, '');
        emitToast('Auto-recovery activated. Video recording continues.', 'warn');
      }
    }, 3500);
  }

  function startStatsTicker() {
    clearInterval(tickerInterval);
    tickerInterval = setInterval(() => {
      if (recordingState !== 'RECORDING') return;
      const now = Date.now();
      totalElapsedSec = Math.max(0, Math.floor((now - sessionStartTime) / 1000) - pausedElapsedTotal);
      partElapsedSec = Math.max(0, Math.floor((now - partStartTime) / 1000) - pausedElapsedPart);

      const streams = tap.collectActiveStreams();
      audioMixer.hotSync(streams);

      if (currentConfig.saveMethod === 'auto_split' && !isSplittingPart) {
        const threshold = Math.max(60, (Number(currentConfig.splitMinutes) || 30) * 60);
        if (partElapsedSec >= threshold && mediaRecorder) {
          isSplittingPart = true;
          try {
            mediaRecorder.stop();
          } catch (err) {
            isSplittingPart = false;
            log.warn('Auto-split trigger failed', err);
          }
        }
      }

      if (currentConfig.videoMode !== 'tab_fallback') {
        if (streams.inCall) {
          callWasActiveDuringRec = true;
          lostCallTicks = 0;
        } else if (callWasActiveDuringRec) {
          lostCallTicks += 1;
          if (lostCallTicks >= 3 && recordingChunks.length > 0) {
            stopRecording('Video session ended');
            return;
          }
        }
      }

      syncPipBar();
      emitRecState();
    }, 1000);
  }

  async function startRecording(cfg) {
    if (recordingState !== 'IDLE') return;
    currentConfig = { ...currentConfig, ...cfg };

    try {
      const streams = tap.collectActiveStreams();
      let videoTrackForRecorder = null;
      let extraDisplayAudioTracks = [];

      if (currentConfig.videoMode === 'tab_fallback') {
        try {
          displayCaptureStream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: 30 },
            audio: true,
            preferCurrentTab: true
          });
          videoTrackForRecorder = displayCaptureStream.getVideoTracks()[0];
          extraDisplayAudioTracks = displayCaptureStream.getAudioTracks();
          videoTrackForRecorder?.addEventListener('ended', () => {
            if (recordingState === 'RECORDING' || recordingState === 'PAUSED') {
              emitToast('Tab capture ended. Saving recording...', 'info');
              stopRecording('Tab capture ended');
            }
          }, { once: true });
        } catch (dispErr) {
          emitToast(`Tab capture cancelled: ${dispErr.message || ''}`, 'warn');
          return;
        }
      } else {
        if (!streams.inCall) {
          emitToast('No active video session detected yet. Start a session or select Tab Capture fallback.', 'warn');
          return;
        }
        videoTrackForRecorder = compositor.initCanvasTrack(streams);
      }

      if (!videoTrackForRecorder) throw new Error('Video stream could not be initialized.');

      const mixedAudioStream = await audioMixer.setup(currentConfig.audioMode, streams, extraDisplayAudioTracks);
      activeCompositeStream = new MediaStream([videoTrackForRecorder, ...mixedAudioStream.getAudioTracks()]);

      const resolvedFmt = resolveRecordingFormat(currentConfig.videoFormat || 'mp4');
      selectedMimeType = resolvedFmt.mimeType;
      selectedFileExt = resolvedFmt.ext;
      selectedFormatLabel = resolvedFmt.label;
      if (resolvedFmt.fellBack) emitToast(`Browser fell back to ${resolvedFmt.label} format.`, 'info');

      currentSessionId = `ssp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      sessionStartTime = Date.now();
      partStartTime = sessionStartTime;
      pausedElapsedTotal = 0;
      pausedElapsedPart = 0;
      totalElapsedSec = 0;
      partElapsedSec = 0;
      partCounter = 1;
      isSplittingPart = false;
      callWasActiveDuringRec = streams.inCall;
      lostCallTicks = 0;

      recordingState = 'RECORDING';
      if (currentConfig.videoMode !== 'tab_fallback') {
        compositor.startLoop(() => recordingState === 'RECORDING', () => currentConfig);
      }
      startMediaRecorderInstance();
      startStatsTicker();

      bridge.post('SSP_REC_STARTED', { sessionId: currentSessionId, config: currentConfig, startTime: sessionStartTime });
      emitRecState();
    } catch (err) {
      log.error('Start recording failed', err);
      cleanupAllResources();
      emitToast(`Could not start recording: ${err.message}`, 'error');
      emitRecState();
    }
  }

  function togglePauseResume() {
    if (!mediaRecorder) return;
    if (recordingState === 'RECORDING') {
      mediaRecorder.pause();
      recordingState = 'PAUSED';
      pauseStartTime = Date.now();
      emitRecState();
    } else if (recordingState === 'PAUSED') {
      mediaRecorder.resume();
      recordingState = 'RECORDING';
      const delta = Math.floor((Date.now() - pauseStartTime) / 1000);
      pausedElapsedTotal += delta;
      pausedElapsedPart += delta;
      emitRecState();
    }
    syncPipBar();
  }

  function stopRecording(reason = '') {
    if (recordingState === 'IDLE' || recordingState === 'SAVING') return;
    recordingState = 'SAVING';
    isSplittingPart = false;
    clearInterval(tickerInterval);
    tickerInterval = null;
    emitRecState();

    if (reason) emitToast(`${reason}. Saving video safely...`, 'info');

    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try {
        mediaRecorder.stop();
        return;
      } catch (err) {
        log.warn('MediaRecorder stop error, forcing fallback save', err);
      }
    }

    const sid = currentSessionId;
    saveChunksToDisk(recordingChunks.slice(), partCounter, totalElapsedSec, false, sid).finally(() => {
      cleanupAllResources();
      bridge.post('SSP_REC_STOPPED', { sessionId: sid });
      emitRecState();
    });
  }

  window.addEventListener('beforeunload', () => {
    if ((recordingState === 'RECORDING' || recordingState === 'PAUSED') && recordingChunks.length > 0) {
      try {
        const finalBlob = new Blob(recordingChunks, { type: selectedMimeType || 'video/webm' });
        const ext = extFromMime(selectedMimeType, selectedFileExt || 'webm');
        const safeContact = sanitizeFilename(currentConfig.contactName, 'Video_Session');
        const url = URL.createObjectURL(finalBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `SSP_${safeContact}_EmergencySaved_${Date.now()}.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch (err) {
        log.warn('Emergency beforeunload save failed', err);
      }
    }
  });

  bridge.onMessage((type, payload) => {
    if (type === 'SSP_CMD_PING') { scheduleStatusEmit(); emitRecState(); return; }
    if (type === 'SSP_CMD_START') { startRecording(payload); return; }
    if (type === 'SSP_CMD_PAUSE_RESUME') { togglePauseResume(); return; }
    if (type === 'SSP_CMD_STOP') { stopRecording(payload.reason || ''); return; }
    if (type === 'SSP_CMD_SWITCH_VIDEO_MODE') { switchVideoModeLive(payload.videoMode); return; }
    if (type === 'SSP_CMD_SWITCH_AUDIO_MODE' && payload.audioMode) {
      currentConfig.audioMode = payload.audioMode;
      audioMixer.applyGains(payload.audioMode);
      emitRecState();
      return;
    }
    if (type === 'SSP_CMD_DOWNLOAD_ACK' && payload.downloadToken) {
      const fn = downloadAckResolvers.get(payload.downloadToken);
      if (fn) fn();
    }
  });

  setInterval(() => {
    if (recordingState === 'IDLE') scheduleStatusEmit();
  }, 2000);
}
