import { createLogger } from '../shared/logger.js';

const log = createLogger('audio-mixer');

export function createAudioMixer(onToast) {
  let audioCtx = null;
  let audioDest = null;
  let remoteGain = null;
  let localGain = null;
  let helperMicStream = null;
  let preUnlockedCtx = null;
  const connectedTrackIds = new Set();

  function unlockOnGesture() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!preUnlockedCtx || preUnlockedCtx.state === 'closed') preUnlockedCtx = new AudioCtx();
      if (preUnlockedCtx.state === 'suspended') {
        preUnlockedCtx.resume().catch((err) => log.debug('AudioContext pre-unlock pending', err));
      }
    } catch (err) {
      log.debug('AudioContext pre-unlock skipped', err);
    }
  }

  window.addEventListener('pointerdown', unlockOnGesture, { capture: true, passive: true });
  window.addEventListener('click', unlockOnGesture, { capture: true, passive: true });

  function applyGains(mode) {
    if (!remoteGain || !localGain) return;
    if (mode === 'remote') {
      remoteGain.gain.value = 1.0;
      localGain.gain.value = 0.0;
    } else if (mode === 'local') {
      remoteGain.gain.value = 0.0;
      localGain.gain.value = 1.0;
    } else {
      remoteGain.gain.value = 1.0;
      localGain.gain.value = 1.0;
    }
  }

  function connectTrack(track, side) {
    if (!audioCtx || !track || track.readyState !== 'live') return;
    const key = `${side}_${track.id}`;
    if (connectedTrackIds.has(key)) return;
    try {
      const src = audioCtx.createMediaStreamSource(new MediaStream([track]));
      src.connect(side === 'remote' ? remoteGain : localGain);
      connectedTrackIds.add(key);
      track.addEventListener('ended', () => connectedTrackIds.delete(key), { once: true });
    } catch (err) {
      log.warn('Audio track connect failed', err);
    }
  }

  function cleanup() {
    connectedTrackIds.clear();
    if (helperMicStream) {
      helperMicStream.getTracks().forEach((t) => t.stop());
      helperMicStream = null;
    }
    if (audioCtx) {
      audioCtx.close().catch((err) => log.debug('AudioContext close notice', err));
      audioCtx = null;
    }
    audioDest = null;
    remoteGain = null;
    localGain = null;
  }

  async function setup(audioMode, initialStreams, extraDisplayAudioTracks = []) {
    cleanup();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (preUnlockedCtx && preUnlockedCtx.state !== 'closed') {
      audioCtx = preUnlockedCtx;
      preUnlockedCtx = null;
    } else {
      audioCtx = new AudioCtx();
    }

    if (audioCtx.state === 'suspended') {
      await Promise.race([
        audioCtx.resume().catch((err) => log.debug('AudioContext resume pending', err)),
        new Promise((r) => setTimeout(r, 400))
      ]);
    }

    if (audioCtx.state !== 'running') {
      log.warn('AudioContext remained suspended; falling back to direct live audio track');
      audioCtx.close().catch((err) => log.debug('Suspended AudioContext close notice', err));
      audioCtx = null;
      const fallback = [];
      if (extraDisplayAudioTracks.length > 0) fallback.push(extraDisplayAudioTracks[0]);
      else if (audioMode !== 'local' && initialStreams.remoteAudioList.length > 0) fallback.push(initialStreams.remoteAudioList[0]);
      else if (initialStreams.localAudioList.length > 0) fallback.push(initialStreams.localAudioList[0]);
      return new MediaStream(fallback);
    }

    audioDest = audioCtx.createMediaStreamDestination();
    remoteGain = audioCtx.createGain();
    localGain = audioCtx.createGain();
    remoteGain.connect(audioDest);
    localGain.connect(audioDest);

    const osc = audioCtx.createOscillator();
    const silentGain = audioCtx.createGain();
    silentGain.gain.value = 0.00001;
    osc.connect(silentGain);
    silentGain.connect(audioDest);
    osc.start();

    applyGains(audioMode);
    initialStreams.remoteAudioList.forEach((t) => connectTrack(t, 'remote'));
    extraDisplayAudioTracks.forEach((t) => connectTrack(t, 'remote'));

    if (initialStreams.localAudioList.length > 0) {
      initialStreams.localAudioList.forEach((t) => connectTrack(t, 'local'));
    } else if (audioMode === 'both' || audioMode === 'local') {
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        });
        micStream.__sspInternalHelper = true;
        helperMicStream = micStream;
        micStream.getAudioTracks().forEach((t) => connectTrack(t, 'local'));
      } catch (err) {
        log.warn('Microphone fallback unavailable', err);
        onToast('Microphone access unavailable; remote audio will still be recorded.', 'warn');
      }
    }

    return audioDest.stream;
  }

  function hotSync(streams) {
    if (!audioCtx) return;
    streams.remoteAudioList.forEach((t) => connectTrack(t, 'remote'));
    streams.localAudioList.forEach((t) => connectTrack(t, 'local'));
  }

  return { setup, applyGains, hotSync, cleanup };
}
