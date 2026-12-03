import { createLogger } from '../shared/logger.js';

const log = createLogger('webrtc-tap');

export function createWebRtcTap(onStatusChange) {
  const peerConnections = new Set();
  const remoteVideoTracks = new Map();
  const remoteAudioTracks = new Map();
  const localVideoTracks = new Map();
  const localAudioTracks = new Map();

  function registerTrack(map, track) {
    if (!track || track.readyState === 'ended') return;
    map.set(track.id, track);
    track.addEventListener('ended', () => {
      map.delete(track.id);
      onStatusChange();
    }, { once: true });
    onStatusChange();
  }

  function pruneEnded(map) {
    for (const [id, t] of map.entries()) {
      if (!t || t.readyState === 'ended') map.delete(id);
    }
  }

  function installPeerConnectionTap() {
    try {
      const NativePC = window.RTCPeerConnection || window.webkitRTCPeerConnection;
      if (!NativePC) return;

      const WrappedPC = function (...args) {
        const pc = new NativePC(...args);
        try {
          peerConnections.add(pc);
          pc.addEventListener('track', (ev) => {
            const t = ev.track;
            if (t?.kind === 'video') registerTrack(remoteVideoTracks, t);
            if (t?.kind === 'audio') registerTrack(remoteAudioTracks, t);
          });
          pc.addEventListener('connectionstatechange', () => {
            if (pc.connectionState === 'closed') {
              peerConnections.delete(pc);
              onStatusChange();
            }
          });
          const origAddTrack = pc.addTrack.bind(pc);
          pc.addTrack = function (track, ...streams) {
            if (track?.kind === 'video') registerTrack(localVideoTracks, track);
            if (track?.kind === 'audio') registerTrack(localAudioTracks, track);
            return origAddTrack(track, ...streams);
          };
        } catch (err) {
          log.debug('PC hook attach notice', err);
        }
        return pc;
      };

      WrappedPC.prototype = NativePC.prototype;
      Object.setPrototypeOf(WrappedPC, NativePC);
      window.RTCPeerConnection = WrappedPC;
      if (window.webkitRTCPeerConnection) window.webkitRTCPeerConnection = WrappedPC;
    } catch (err) {
      log.warn('RTCPeerConnection tap unavailable', err);
    }
  }

  function installGetUserMediaTap() {
    try {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') return;
      const origGUM = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async function (constraints) {
        const stream = await origGUM(constraints);
        if (stream && !stream.__sspInternalHelper) {
          stream.getVideoTracks().forEach((t) => registerTrack(localVideoTracks, t));
          stream.getAudioTracks().forEach((t) => registerTrack(localAudioTracks, t));
        }
        return stream;
      };
    } catch (err) {
      log.warn('getUserMedia tap unavailable', err);
    }
  }

  function isLocalTrack(track, videoEl) {
    if (!track) return false;
    if (localVideoTracks.has(track.id) || localAudioTracks.has(track.id)) return true;
    if (remoteVideoTracks.has(track.id) || remoteAudioTracks.has(track.id)) return false;
    try {
      const s = typeof track.getSettings === 'function' ? track.getSettings() : {};
      if (s.deviceId && s.deviceId !== 'default') return true;
      if (s.facingMode) return true;
    } catch (err) {
      log.debug('Track settings read skipped', err);
    }
    if (videoEl) {
      try {
        const tf = window.getComputedStyle(videoEl).transform || '';
        if (tf.startsWith('matrix(-1') || tf.includes('scaleX(-1)')) return true;
      } catch (err) {
        log.debug('Computed transform check skipped', err);
      }
    }
    return false;
  }

  function collectAccessibleDocs() {
    const docs = [document];
    try {
      const pipWin = window.documentPictureInPicture?.window;
      if (pipWin?.document) docs.push(pipWin.document);
    } catch (err) {
      log.debug('PiP document inaccessible', err);
    }
    for (let i = 0; i < window.frames.length; i++) {
      try {
        if (window.frames[i].document) docs.push(window.frames[i].document);
      } catch (err) {
        log.debug('Cross-origin frame skipped', err);
      }
    }
    return docs;
  }

  function pickBestTrack(map) {
    const list = Array.from(map.values()).filter((t) => t && t.readyState === 'live');
    if (!list.length) return null;
    return list.find((t) => t.enabled && !t.muted) || list.find((t) => t.enabled) || list[0];
  }

  function collectActiveStreams() {
    pruneEnded(remoteVideoTracks);
    pruneEnded(remoteAudioTracks);
    pruneEnded(localVideoTracks);
    pruneEnded(localAudioTracks);

    for (const pc of peerConnections) {
      try {
        if (pc.connectionState === 'closed' || pc.signalingState === 'closed') {
          peerConnections.delete(pc);
          continue;
        }
        pc.getReceivers?.().forEach((r) => {
          const t = r.track;
          if (t?.readyState === 'live') {
            if (t.kind === 'video') remoteVideoTracks.set(t.id, t);
            if (t.kind === 'audio') remoteAudioTracks.set(t.id, t);
          }
        });
        pc.getSenders?.().forEach((s) => {
          const t = s.track;
          if (t?.readyState === 'live') {
            if (t.kind === 'video') localVideoTracks.set(t.id, t);
            if (t.kind === 'audio') localAudioTracks.set(t.id, t);
          }
        });
      } catch (err) {
        log.debug('PeerConnection scan skipped', err);
      }
    }

    let domRemoteVideoEl = null;
    let domLocalVideoEl = null;
    const domCallVideos = [];

    for (const doc of collectAccessibleDocs()) {
      for (const v of Array.from(doc.querySelectorAll('video'))) {
        if (v.dataset?.desivdoHiddenFeed === '1') continue;
        if (!(v.srcObject instanceof MediaStream)) continue;
        const vTracks = v.srcObject.getVideoTracks().filter((t) => t.readyState === 'live');
        const aTracks = v.srcObject.getAudioTracks().filter((t) => t.readyState === 'live');
        if (vTracks.length > 0) {
          const rect = v.getBoundingClientRect();
          const area = Math.max(rect.width * rect.height, (v.videoWidth || 0) * (v.videoHeight || 0));
          const isLocal = isLocalTrack(vTracks[0], v);
          domCallVideos.push({ el: v, isLocal, area });
          (isLocal ? localVideoTracks : remoteVideoTracks).set(vTracks[0].id, vTracks[0]);
        }
        for (const at of aTracks) {
          (isLocalTrack(at, v) ? localAudioTracks : remoteAudioTracks).set(at.id, at);
        }
      }
      for (const a of Array.from(doc.querySelectorAll('audio'))) {
        if (!(a.srcObject instanceof MediaStream)) continue;
        a.srcObject.getAudioTracks().filter((t) => t.readyState === 'live').forEach((at) => {
          if (!localAudioTracks.has(at.id)) remoteAudioTracks.set(at.id, at);
        });
      }
    }

    if (domCallVideos.length >= 2) {
      domCallVideos.sort((a, b) => b.area - a.area);
      domRemoteVideoEl = domCallVideos.find((x) => !x.isLocal)?.el || domCallVideos[0].el;
      domLocalVideoEl = domCallVideos.find((x) => x.isLocal && x.el !== domRemoteVideoEl)?.el
        || domCallVideos.find((x) => x.el !== domRemoteVideoEl)?.el || null;
    } else if (domCallVideos.length === 1) {
      if (domCallVideos[0].isLocal) domLocalVideoEl = domCallVideos[0].el;
      else domRemoteVideoEl = domCallVideos[0].el;
    }

    const remoteVideoTrack = pickBestTrack(remoteVideoTracks);
    const localVideoTrack = pickBestTrack(localVideoTracks);
    const remoteAudioList = Array.from(remoteAudioTracks.values()).filter((t) => t && t.readyState === 'live');
    const localAudioList = Array.from(localAudioTracks.values()).filter((t) => t && t.readyState === 'live');

    return {
      remoteVideoTrack,
      localVideoTrack,
      remoteAudioList,
      localAudioList,
      domRemoteVideoEl,
      domLocalVideoEl,
      inCall: Boolean(remoteVideoTrack || localVideoTrack || remoteAudioList.length > 0 || domCallVideos.length > 0)
    };
  }

  function isObservedTrack(trackId) {
    return remoteVideoTracks.has(trackId) || localVideoTracks.has(trackId) ||
      remoteAudioTracks.has(trackId) || localAudioTracks.has(trackId);
  }

  installPeerConnectionTap();
  installGetUserMediaTap();

  return { collectActiveStreams, isObservedTrack };
}
