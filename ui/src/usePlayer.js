import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from './api/http.js';
import { playersApi } from './api/playersApi.js';
import { clearPlayerId, forgetPlayer, getPlayerId, rememberPlayer } from './player.js';

/** True when a service says the saved player no longer exists. */
export const isPlayerGone = (err) =>
  err instanceof ApiError && err.status === 404 && err.message === 'Player not found';

/**
 * Loads the player saved on this device.
 * Returns { playerId, player, setPlayer, unavailable, startOver }:
 *   player       null until loaded
 *   setPlayer    replaces it, e.g. with the player a save returned
 *   unavailable  true when the players service could not be reached
 *   startOver()  forgets the player and opens "Create your player"
 * A player deleted on the server (or an old id on this device) starts over by itself.
 */
export function usePlayer() {
  const navigate = useNavigate();
  const playerId = getPlayerId();
  const [player, setPlayer] = useState(null);
  const [unavailable, setUnavailable] = useState(false);

  const startOver = useCallback(() => {
    // The server no longer has this player, so the menu should not offer it either
    if (playerId) forgetPlayer(playerId);
    clearPlayerId();
    navigate('/', { replace: true });
  }, [navigate, playerId]);

  useEffect(() => {
    let active = true;
    playersApi
      .get(playerId)
      .then((data) => active && setPlayer(data))
      .catch((err) => {
        if (!active) return;
        if (isPlayerGone(err)) startOver();
        else setUnavailable(true);
      });
    return () => {
      active = false;
    };
  }, [playerId, startOver]);

  // Remember who plays here (and their latest name), for "Switch player" in the menu
  useEffect(() => {
    if (player) rememberPlayer(player);
  }, [player]);

  return { playerId, player, setPlayer, unavailable, startOver };
}
