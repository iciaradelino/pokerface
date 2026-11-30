import { useEffect, useRef } from 'react';
import './VideoTile.css';

const MESSAGES = {
  asking: 'Allow the camera…',
  off: 'Camera off',
  denied: 'Camera blocked',
  unavailable: 'No camera',
  connecting: 'Connecting video…',
  failed: 'Video unavailable',
};

/**
 * What to say over the tile, or null when there is a picture and nothing to add. `media` is what
 * another player told us ({ camera, mic }, true when on); `micOff` adds that the mic is muted.
 */
export function videoNotice({ stream, camera, state, isMe, media, micOff = false }) {
  const picture = isMe ? cameraNotice(stream, camera) : remoteNotice(stream, state, media);
  if (!micOff) return picture;
  return picture ? `${picture} · Mic off` : 'Mic off';
}

function cameraNotice(stream, camera) {
  return camera === 'on' && stream ? null : MESSAGES[camera];
}

function remoteNotice(stream, state, media) {
  if (state === 'failed') return MESSAGES.failed;
  if (media?.camera === false) return MESSAGES.off;
  return stream ? null : MESSAGES.connecting;
}

/**
 * The picture for one seat. Mine is muted (no echo) and mirrored like a mirror; the others'
 * are not mirrored so text and gestures read the right way round. Children are shown as the
 * fallback (the seat silhouette) while there is no picture. `media` is what another player says
 * about their camera and mic; `micOff` says my own mic is muted. When another player turns their
 * camera off, their video element stays (hidden) so they can still be heard.
 */
export function VideoTile({
  stream,
  isMe = false,
  silent = false,
  camera,
  state,
  media,
  micOff = false,
  onRetry,
  children,
}) {
  const ref = useRef(null);
  const picture = isMe && camera === 'off' ? null : stream;
  const hidden = !isMe && media?.camera === false;
  const remoteMicOff = !isMe && media?.mic === false;

  useEffect(() => {
    if (ref.current && ref.current.srcObject !== (picture ?? null)) {
      ref.current.srcObject = picture ?? null;
    }
  }, [picture]);

  const notice = videoNotice({
    stream: picture,
    camera,
    state,
    isMe,
    media,
    micOff: isMe ? micOff : remoteMicOff,
  });
  return (
    <div className="video-tile">
      {picture && (
        <video
          ref={ref}
          className={
            isMe
              ? 'video-tile__video video-tile__video--me'
              : `video-tile__video${hidden ? ' video-tile__video--hidden' : ''}`
          }
          autoPlay
          playsInline
          muted={isMe || silent}
          aria-label={isMe ? 'Your camera' : 'Player camera'}
        />
      )}
      {(!picture || hidden) && children}
      {notice && (
        <span className="video-tile__notice" role="status">
          {notice}
          {isMe && (camera === 'denied' || camera === 'unavailable') && onRetry && (
            <button type="button" className="video-tile__retry" onClick={onRetry}>
              Try again
            </button>
          )}
        </span>
      )}
    </div>
  );
}
