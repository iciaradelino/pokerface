// "Simple auth" from plan.md: the player id lives in localStorage on this device. No passwords.
const KEY = 'pokerface.playerId';

export function getPlayerId() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function savePlayerId(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Storage blocked (private mode): the player works until the tab closes.
  }
}

export function clearPlayerId() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing stored.
  }
}

// The players used on this device, so you can go back to one without a password: the same "simple
// auth" as the id above. Only what the menu shows (id, name, colour); the player itself, with its
// chips, stays on the server.
const KNOWN_KEY = 'pokerface.knownPlayers';
const MAX_KNOWN = 8;

export function getKnownPlayers() {
  try {
    const list = JSON.parse(localStorage.getItem(KNOWN_KEY));
    return Array.isArray(list)
      ? list.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
      : [];
  } catch {
    return [];
  }
}

function saveKnownPlayers(list) {
  try {
    localStorage.setItem(KNOWN_KEY, JSON.stringify(list.slice(-MAX_KNOWN)));
  } catch {
    // Storage blocked: the menu just has nobody to switch to.
  }
}

/** Remembers a player on this device. One already known keeps its place, with the new name. */
export function rememberPlayer({ id, name, avatar }) {
  const known = getKnownPlayers();
  const entry = { id, name, avatar };
  const at = known.findIndex((p) => p.id === id);
  if (at === -1) known.push(entry);
  else known[at] = entry;
  saveKnownPlayers(known);
}

/** Forgets a player on this device, e.g. one that was deleted. */
export function forgetPlayer(id) {
  saveKnownPlayers(getKnownPlayers().filter((p) => p.id !== id));
}

/**
 * Opens a page from scratch (a full reload), so nothing of the player we leave stays in memory:
 * no table connection, camera or loaded profile.
 */
export function openFresh(path) {
  window.location.assign(path);
}

/** Display names: 1 to 20 characters after trimming. Returns an error message or null. */
export const NAME_MAX = 20;

export function validateName(name) {
  const trimmed = name.trim();
  if (trimmed.length === 0) return 'Enter a name so friends know who you are.';
  if (trimmed.length > NAME_MAX) return `Use ${NAME_MAX} characters or fewer.`;
  return null;
}
