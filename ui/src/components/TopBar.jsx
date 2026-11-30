import { useEffect, useId, useReducer, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { ApiError } from '../api/http.js';
import { playersApi } from '../api/playersApi.js';
import { Avatar } from './Avatar.jsx';
import { formatChips } from './Chips.jsx';
import { Icon } from './Icon.jsx';
import { Logo } from './Logo.jsx';
import {
  clearPlayerId,
  forgetPlayer,
  getKnownPlayers,
  openFresh,
  savePlayerId,
} from '../player.js';
import './TopBar.css';

// The pages reached from your avatar, instead of a row of nav links.
export const MENU_LINKS = [
  { to: '/menu', label: 'Main menu' },
  { to: '/tutorial', label: 'How to play' },
  { to: '/profile', label: 'Profile & settings' },
];

/**
 * Logo on the left; Main menu (optional), your chips and avatar on the right. `onMainMenu`, if
 * given, runs instead of following the Main menu link (e.g. to leave the table first).
 * `onLeaveSeat`, if given, is awaited before switching to another player, so the player we leave
 * does not keep their seat.
 */
export function TopBar({ player, showMainMenu = false, onMainMenu, onLeaveSeat }) {
  return (
    <header className="top-bar">
      <Logo />
      {(showMainMenu || player) && (
        <div className="row top-bar__me">
          {showMainMenu && (
            <Link
              className="btn btn--ghost top-bar__main-menu"
              to="/menu"
              onClick={
                onMainMenu &&
                ((event) => {
                  event.preventDefault();
                  onMainMenu();
                })
              }
            >
              Main menu
            </Link>
          )}
          {player && (
            <>
              <span className="pill pill--quiet tabular">
                <span className="top-bar__chip" aria-hidden="true" />
                {formatChips(player.chips)} <span className="muted">play chips</span>
              </span>
              <PlayerMenu player={player} onLeaveSeat={onLeaveSeat} />
            </>
          )}
        </div>
      )}
    </header>
  );
}

/**
 * Your avatar as a button that opens a small menu: Main menu, How to play, Profile & settings,
 * and Switch player (the other players used on this device, and a new one).
 */
function PlayerMenu({ player, onLeaveSeat }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const wrapper = useRef(null);
  const button = useRef(null);
  const menuId = useId();
  const [, refresh] = useReducer((n) => n + 1, 0);
  const [confirming, setConfirming] = useState(null); // id of the player asked about
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  // Read when the menu opens, so a player added in another tab shows up
  const others = open ? getKnownPlayers().filter((p) => p.id !== player.id) : [];

  // The seat is given up first, with the id of the player who is leaving; only then does the
  // device change player.
  const switchTo = async (id) => {
    await onLeaveSeat?.();
    savePlayerId(id);
    openFresh('/menu');
  };
  const newPlayer = async () => {
    await onLeaveSeat?.();
    clearPlayerId();
    openFresh('/');
  };

  function askToDelete(id) {
    setDeleteError(null);
    setConfirming(id);
  }

  // Deletes another player for good (the same call as "Delete player" in the profile), then takes
  // them off this device's list. A player the server no longer has just leaves the list.
  async function deletePlayer(id) {
    setDeleting(true);
    setDeleteError(null);
    try {
      await playersApi.remove(id);
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) {
        setDeleteError('Player service unavailable. That player was not deleted; try again.');
        setDeleting(false);
        return;
      }
    }
    forgetPlayer(id);
    setConfirming(null);
    setDeleting(false);
    refresh();
  }

  // Closes on a click anywhere else, or on Escape (back to the avatar, so focus is not lost).
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!wrapper.current?.contains(event.target)) {
        setOpen(false);
        setConfirming(null);
      }
    };
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      setConfirming(null);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="top-bar__menu" ref={wrapper}>
      <button
        ref={button}
        type="button"
        className="top-bar__avatar"
        aria-label={`${player.name}: open menu`}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <Avatar name={player.name} colourKey={player.avatar} />
      </button>

      {open && (
        <nav id={menuId} className="top-bar__dropdown" aria-label="Menu">
          <p className="top-bar__dropdown-name">{player.name}</p>
          <ul>
            {MENU_LINKS.map(({ to, label }) => (
              <li key={to}>
                <Link
                  to={to}
                  className="top-bar__link"
                  aria-current={pathname === to ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
          <p className="top-bar__dropdown-name top-bar__switch-title">Switch player</p>
          <ul>
            {others.map((other) =>
              confirming === other.id ? (
                <li key={other.id} className="top-bar__confirm">
                  <p className="text-small">Delete {other.name}? This cannot be undone.</p>
                  {deleteError && (
                    <p className="text-small top-bar__error" role="alert">
                      {deleteError}
                    </p>
                  )}
                  <div className="row">
                    <button
                      type="button"
                      className="top-bar__confirm-btn"
                      onClick={() => setConfirming(null)}
                      disabled={deleting}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="top-bar__confirm-btn top-bar__confirm-btn--danger"
                      onClick={() => deletePlayer(other.id)}
                      disabled={deleting}
                    >
                      {deleting ? 'Deleting…' : 'Yes, delete'}
                    </button>
                  </div>
                </li>
              ) : (
                <li key={other.id} className="top-bar__player">
                  <button
                    type="button"
                    className="top-bar__link"
                    onClick={() => switchTo(other.id)}
                  >
                    {other.name}
                  </button>
                  <button
                    type="button"
                    className="top-bar__delete"
                    aria-label={`Delete ${other.name}`}
                    title={`Delete ${other.name}`}
                    onClick={() => askToDelete(other.id)}
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </li>
              ),
            )}
            <li>
              <button type="button" className="top-bar__link" onClick={newPlayer}>
                New player…
              </button>
            </li>
          </ul>
        </nav>
      )}
    </div>
  );
}
