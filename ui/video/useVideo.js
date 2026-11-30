import { useCallback, useEffect, useRef, useState } from 'react';
import { createMesh } from './mesh.js';

// Small on purpose: six tiles of 640x480 would be heavy on a weak connection (README risks).
const VIDEO = { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15 } };
// Echo cancellation matters: players will often sit close to their speakers.
export const CAMERA_CONSTRAINTS = {
  video: VIDEO,
  audio: { echoCancellation: true, noiseSuppression: true },
};
const VIDEO_ONLY = { video: VIDEO, audio: false };
const CAMERA_OFF_KEY = 'pokerface.cameraOff';

/** Camera and microphone; if that fails, the camera alone (the mic may be missing or blocked). */
async function openMedia(devices) {
  if (!devices?.getUserMedia) throw new Error('getUserMedia is not available');
  try {
    return await devices.getUserMedia(CAMERA_CONSTRAINTS);
  } catch {
    return devices.getUserMedia(VIDEO_ONLY);
  }
}

/** Maps the browser's getUserMedia errors to something the tile can explain. */
export function cameraProblem(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') return 'denied';
  return 'unavailable'; // no camera, in use by another app, or no getUserMedia at all
}

/**
 * Video for one table.
 *   playerId   me
 *   send       (toPlayerId, data, toConnection) => void, relays a signal
 *   onVideo    (listener) => unsubscribe; calls listener(message) with the roster and signals
 *
 * Returns { camera, local, remotes, retry, hasMic, micOn, toggleMic, cameraOff, toggleCamera }:
 *   camera   "asking" | "on" | "off" | "denied" | "unavailable"
 *   local    my MediaStream (or null)
 *   remotes  { [playerId]: { stream, state, media } }; media is { camera, mic } or null
 *   hasMic   false when only the camera could be opened
 *   micOn    whether others can hear me; toggleMic() mutes and unmutes
 *   cameraOff whether video sharing is paused in this tab
 * Only the people at the table receive the video and sound, and it never goes through the server.
 */
export function useVideo({ playerId, send, onVideo }) {
  const [camera, setCamera] = useState('asking');
  const [local, setLocal] = useState(null);
  const [remotes, setRemotes] = useState({});
  const [attempt, setAttempt] = useState(0);
  const [micOn, setMicOn] = useState(true);
  const [cameraOff, setCameraOff] = useState(() => {
    try {
      return sessionStorage.getItem(CAMERA_OFF_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const cameraOffRef = useRef(cameraOff);
  const meshRef = useRef(null);
  const sendRef = useRef(send);

  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  // One mesh per table visit.
  useEffect(() => {
    const mesh = createMesh({
      selfId: playerId,
      send: (...args) => sendRef.current?.(...args),
      onChange: () => setRemotes(mesh.remotes()),
    });
    meshRef.current = mesh;
    const unsubscribe = onVideo((message) => {
      if (message.type === 'video-peers') {
        mesh.setPeers(message.peers);
      } else {
        mesh.handleSignal(message.from, message.data);
      }
    });
    return () => {
      unsubscribe?.();
      mesh.close();
      meshRef.current = null;
      setRemotes({});
    };
  }, [playerId, onVideo]);

  // My camera. Stopped when leaving, so the light goes off.
  useEffect(() => {
    let stream = null;
    let active = true;
    // A browser without camera support fails the same way as having no camera.
    openMedia(globalThis.navigator?.mediaDevices)
      .then((media) => {
        if (!active) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = media;
        media.getVideoTracks().forEach((track) => (track.enabled = !cameraOffRef.current));
        setMicOn(true);
        setLocal(media);
        setCamera('on');
        meshRef.current?.setLocalStream(media);
      })
      .catch((error) => active && setCamera(cameraProblem(error)));
    return () => {
      active = false;
      stream?.getTracks().forEach((track) => track.stop());
      setLocal(null);
      meshRef.current?.setLocalStream(null);
    };
  }, [attempt, playerId, onVideo]);

  const toggleMic = useCallback(() => {
    const next = !micOn;
    local?.getAudioTracks().forEach((track) => (track.enabled = next));
    setMicOn(next);
  }, [local, micOn]);

  const toggleCamera = useCallback(() => {
    if (!local) return;
    const off = !cameraOffRef.current;
    local.getVideoTracks().forEach((track) => (track.enabled = !off));
    cameraOffRef.current = off;
    setCameraOff(off);
    try {
      // The lobby and game use separate video hooks. Remember the choice across that transition.
      sessionStorage.setItem(CAMERA_OFF_KEY, String(off));
    } catch {
      // The current view still works when browser storage is unavailable.
    }
  }, [local]);

  const hasMic = (local?.getAudioTracks().length ?? 0) > 0;

  // Tell the others whether my camera and mic are on, once the camera has been asked for.
  const sharingCamera = camera === 'on' && !cameraOff;
  const sharingMic = Boolean(local) && hasMic && micOn;
  useEffect(() => {
    if (camera === 'asking') return;
    meshRef.current?.setLocalMedia({ camera: sharingCamera, mic: sharingMic });
  }, [camera, sharingCamera, sharingMic, playerId, onVideo]);

  const retry = useCallback(() => {
    setCamera('asking');
    setAttempt((n) => n + 1);
  }, []);
  return {
    camera: camera === 'on' && cameraOff ? 'off' : camera,
    local,
    remotes,
    retry,
    hasMic,
    micOn,
    toggleMic,
    cameraOff,
    toggleCamera,
  };
}
