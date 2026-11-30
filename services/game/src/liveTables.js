import { randomUUID } from 'node:crypto';

import {
  act,
  actOnTimeout,
  isHandInProgress,
  playerToAct,
  privateState,
  publicState,
  rebuy,
  sitDown,
  standUp,
  startNextHand,
  toEngineAction,
  setShowCards,
} from './engine/index.js';
import { restoreEngineTable } from './engineRestore.js';

export const REBUY_WAIT_MS = 120_000; // A player with no chips left waits this long for more
export const REBUY_CHIPS = 500;
export const HAND_PAUSE_MS = 5000;
export const SAVE_RETRY_MS = 3000;
export const TURN_MS = 120_000; // For tables saved without their own turn time.

/**
 * The tables being played, kept in memory with their poker engine state (max 1 replica, so one
 * process owns every table). The database stays the source of truth for tables, seats, stacks
 * and finished hands; a hand in progress only lives here.
 *
 * Every change to a table goes through its own queue, so a join, a leave or the start of a hand
 * never interleaves with a hand being saved. Different tables never wait for each other.
 *
 * The host (the table's creator at first, `created_by`) can start, pause, delete and remove
 * players. When the host leaves, the next player seated after them, in seat order, becomes the
 * host at once, so the table never ends up without one.
 *
 * A player left with no chips stays seated and can ask for REBUY_CHIPS more once `rebuyWaitMs`
 * has passed (the wait starts again after a restart, like a hand in progress).
 *
 * Statuses returned to the routes:
 *   join:   'joined' | 'already_seated' | 'full' | 'chip_limit' | 'not_found'   (+ seatIndex)
 *   leave:  'left' | 'leaving' (at the end of the current hand) | 'not_seated' | 'not_found'
 *   kick:   same as leave
 *   remove: 'deleted' | 'hand_in_progress' | 'results_pending' | 'not_found'
 *   act:    'ok' (+ state, private) | 'not_found'; a rule violation throws the engine's EngineError
 *   showCards: 'ok' | 'not_seated' | 'not_found'
 *   rebuy:  'ok' (+ chips) | 'too_soon' (+ rebuyAt) | 'has_chips' | 'chip_limit' | 'not_seated'
 *           | 'not_found'
 *
 * Each player has the table's turn time (`turnSeconds`, chosen when it was created) to act. When
 * the time runs out the engine checks for them if it can, otherwise folds them, so a player who
 * walks away never blocks the table. Tests can set `turnMs` to use one time for every table.
 */
export function createLiveTables({
  tables,
  handPauseMs = HAND_PAUSE_MS,
  saveRetryMs = SAVE_RETRY_MS,
  turnMs = null,
  generateHandId = randomUUID,
  dealOptions = () => ({}),
  onChange = () => {},
  onRemove = () => {},
  onHandSaved = () => {},
  logger = console.log,
  rebuyWaitMs = REBUY_WAIT_MS,
}) {
  const live = new Map(); // table id -> entry
  const queues = new Map(); // table id -> tail of its queue

  function run(id, work) {
    const result = (queues.get(id) ?? Promise.resolve()).then(work);
    const tail = result.catch(() => {});
    queues.set(id, tail);
    tail.then(() => {
      if (queues.get(id) === tail) queues.delete(id);
    });
    return result;
  }

  const log = (event, fields) => logger(JSON.stringify({ level: 'info', event, ...fields }));
  const isCurrent = (entry) => live.get(entry.id) === entry;
  const playable = (game) =>
    game.seats.filter((seat) => seat !== null && !seat.leaving && seat.stack > 0).length;
  const unsaved = (entry) => (entry.game.lastResult?.handNumber ?? 0) > entry.savedHandNumber;

  // Loads a table into memory the first time it is used. Returns null if it does not exist.
  async function load(id) {
    if (live.has(id)) return live.get(id);
    const stored = await tables.getTable(id);
    if (!stored) return null;
    const lastHandNumber = await tables.getLastHandNumber(id);
    const entry = {
      id,
      paused: stored.paused,
      host: stored.createdBy,
      autoNext: true, // not stored: a restart goes back to dealing by itself
      game: restoreEngineTable(stored, lastHandNumber),
      savedHandNumber: lastHandNumber,
      rebuyAt: new Map(), // playerId -> when a player with no chips can ask for more (ms)
      pendingHandId: null,
      nextHandTimer: null,
      retryTimer: null,
      turnMs: turnMs ?? (stored.turnSeconds ? stored.turnSeconds * 1000 : TURN_MS),
      turn: null, // { handNumber, phase, playerId, endsAt, timer } for the player whose turn it is
    };
    live.set(id, entry);
    trackRebuys(entry);
    scheduleNextHand(entry);
    return entry;
  }

  function scheduleNextHand(entry) {
    const ready =
      !entry.paused &&
      entry.autoNext &&
      !entry.nextHandTimer &&
      !entry.retryTimer &&
      !isHandInProgress(entry.game) &&
      !unsaved(entry) &&
      playable(entry.game) >= 2;
    if (!ready) return;
    entry.nextHandTimer = setTimeout(() => {
      entry.nextHandTimer = null;
      run(entry.id, () => startHand(entry)).catch(() => {});
    }, handPauseMs);
  }

  async function startHand(entry) {
    if (!isCurrent(entry) || entry.paused || isHandInProgress(entry.game)) return;
    if (playable(entry.game) < 2) return;
    entry.game = startNextHand(entry.game, dealOptions());
    log('hand_started', { tableId: entry.id, handNumber: entry.game.handNumber });
    await afterChange(entry);
  }

  // Starts the turn timer when the turn passes to someone else or to a new street: the player
  // who closes one street can be the first to act on the next (heads-up the big blind is), and
  // they get a fresh timer too. A change that keeps the same player to act on the same street
  // (e.g. someone joining mid-hand) leaves their timer running.
  function updateTurnTimer(entry) {
    const playerId = playerToAct(entry.game);
    const handNumber = entry.game.handNumber;
    const phase = entry.game.hand?.phase ?? null;
    const { turn } = entry;
    if (
      turn &&
      turn.playerId === playerId &&
      turn.handNumber === handNumber &&
      turn.phase === phase
    )
      return;
    clearTimeout(entry.turn?.timer);
    entry.turn = null;
    if (playerId === null) return;
    const timer = setTimeout(() => {
      run(entry.id, () => timeOut(entry, handNumber, playerId)).catch(() => {});
    }, entry.turnMs);
    entry.turn = {
      handNumber,
      phase,
      playerId,
      endsAt: new Date(Date.now() + entry.turnMs).toISOString(),
      timer,
    };
  }

  async function timeOut(entry, handNumber, playerId) {
    if (!isCurrent(entry) || playerToAct(entry.game) !== playerId) return;
    if (entry.game.handNumber !== handNumber) return;
    entry.game = actOnTimeout(entry.game);
    log('turn_timed_out', { tableId: entry.id, handNumber });
    await afterChange(entry);
  }

  // Starts the wait for each player who has just run out of chips, and forgets the players who
  // got chips again or left.
  function trackRebuys(entry) {
    const broke = new Set();
    for (const seat of entry.game.seats) {
      if (seat === null || seat.leaving || seat.stack > 0) continue;
      broke.add(seat.id);
      if (!entry.rebuyAt.has(seat.id)) entry.rebuyAt.set(seat.id, Date.now() + rebuyWaitMs);
    }
    for (const playerId of entry.rebuyAt.keys()) {
      if (!broke.has(playerId)) entry.rebuyAt.delete(playerId);
    }
  }

  // What the players see: the "state" message for everyone and the "private" one for a player.
  const timerEndsAt = (entry) => entry.turn?.endsAt ?? null;
  const stateOptions = (entry) => ({
    timerEndsAt: timerEndsAt(entry),
    paused: entry.paused,
    autoNext: entry.autoNext,
    host: entry.host,
    rebuyAt: Object.fromEntries(
      [...entry.rebuyAt].map(([playerId, at]) => [playerId, new Date(at).toISOString()]),
    ),
  });
  const stateOf = (entry) => publicState(entry.game, stateOptions(entry));

  // Called after every change to the engine state: tells the listeners (the WebSocket), saves a
  // hand that just ended, or schedules the next one.
  async function afterChange(entry) {
    updateTurnTimer(entry);
    trackRebuys(entry);
    onChange(entry.id, entry.game, stateOptions(entry));
    if (unsaved(entry)) await saveHand(entry);
    else scheduleNextHand(entry);
  }

  // Saves the finished hand, every player's result and the new stacks in one transaction. If the
  // database fails, the table waits and retries: no new hand starts until the result is saved.
  async function saveHand(entry) {
    const result = entry.game.lastResult;
    entry.pendingHandId ??= generateHandId();
    const seated = entry.game.seats.filter((seat) => seat !== null);
    try {
      await tables.saveHand(entry.id, {
        handId: entry.pendingHandId,
        handNumber: result.handNumber,
        result: {
          showdown: result.showdown,
          board: result.board,
          revealed: result.revealed,
          winners: result.pots.flatMap((pot) =>
            pot.winners.map((w) => ({ playerId: w.id, amount: w.amount, handName: w.handName })),
          ),
        },
        deltas: result.players.map((p) => ({ playerId: p.id, delta: p.net })),
        stacks: seated.map((seat) => ({ playerId: seat.id, stack: seat.stack })),
      });
    } catch {
      log('hand_save_failed', { tableId: entry.id, handNumber: result.handNumber });
      entry.retryTimer = setTimeout(() => {
        entry.retryTimer = null;
        run(entry.id, () => (isCurrent(entry) && unsaved(entry) ? saveHand(entry) : null)).catch(
          () => {},
        );
      }, saveRetryMs);
      return;
    }
    entry.savedHandNumber = result.handNumber;
    entry.pendingHandId = null;
    log('hand_saved', { tableId: entry.id, handNumber: result.handNumber });
    onHandSaved(entry.id);
    scheduleNextHand(entry);
  }

  // The next player seated after `seatIndex`, in seat order and wrapping around, who is staying
  // at the table. Null if there is nobody else.
  function nextSeated(game, seatIndex) {
    const count = game.seats.length;
    for (let step = 1; step < count; step++) {
      const seat = game.seats[(seatIndex + step) % count];
      if (seat && !seat.leaving) return seat.id;
    }
    return null;
  }

  // Frees the seat now, or folds the player and frees it when the current hand ends. If the
  // player was the host, the next player in seat order becomes the host straight away.
  async function standUpPlayer(entry, playerId) {
    if (playerId === entry.host) {
      const seatIndex = entry.game.seats.findIndex((seat) => seat?.id === playerId);
      const next = nextSeated(entry.game, seatIndex);
      if (next) {
        await tables.setHost(entry.id, next);
        entry.host = next;
        log('host_changed', { tableId: entry.id });
      }
    }
    const inHand =
      isHandInProgress(entry.game) && entry.game.hand.players.some((p) => p.id === playerId);
    if (!inHand) await tables.removeSeat(entry.id, playerId);
    entry.game = standUp(entry.game, playerId);
    await afterChange(entry);
    const stillSeated = entry.game.seats.some((seat) => seat?.id === playerId);
    return { status: stillSeated ? 'leaving' : 'left' };
  }

  function forget(entry) {
    clearTimeout(entry.turn?.timer);
    clearTimeout(entry.nextHandTimer);
    clearTimeout(entry.retryTimer);
    live.delete(entry.id);
  }

  return {
    /** The engine state of a table, loading it if needed, or null if it does not exist. */
    get: (id) => run(id, async () => (await load(id))?.game ?? null),

    /** The "state" message for everyone and the "private" one for a player, or null. */
    view: (id, playerId) =>
      run(id, async () => {
        const entry = await load(id);
        if (!entry) return null;
        return { state: stateOf(entry), private: privateState(entry.game, playerId) };
      }),

    /**
     * A player acts: { action: check | call | fold | raise | allin, amount? }, where amount is
     * the "raise to" total. Throws the engine's EngineError for anything against the rules.
     */
    act: (id, playerId, body) =>
      run(id, async () => {
        const entry = await load(id);
        if (!entry) return { status: 'not_found' };
        entry.game = act(entry.game, playerId, toEngineAction(body));
        await afterChange(entry);
        return { status: 'ok', state: stateOf(entry), private: privateState(entry.game, playerId) };
      }),

    /** Seats the player in the database and in the engine. Mid-hand, they play from the next hand. */
    join: (id, { playerId, playerName }) =>
      run(id, async () => {
        const wasLoaded = live.has(id);
        const result = await tables.joinTable(id, { playerId, playerName });
        if (result.status !== 'joined') return result;
        const entry = await load(id); // A table loaded just now already has the new seat.
        if (wasLoaded) {
          entry.game = sitDown(entry.game, { id: playerId, name: playerName }, result.seatIndex);
        }
        await afterChange(entry);
        return result;
      }),

    /** Frees the seat now, or folds the player and frees it when the current hand ends. */
    leave: (id, playerId) =>
      run(id, async () => {
        const entry = await load(id);
        if (!entry) return { status: 'not_found' };
        if (!entry.game.seats.some((seat) => seat?.id === playerId))
          return { status: 'not_seated' };
        return standUpPlayer(entry, playerId);
      }),

    /**
     * The creator removes a player: like Leave for that player, and they cannot join again until
     * the creator lets them back in.
     */
    kick: (id, playerId) =>
      run(id, async () => {
        const entry = await load(id);
        if (!entry) return { status: 'not_found' };
        const seat = entry.game.seats.find((s) => s?.id === playerId);
        if (!seat) return { status: 'not_seated' };
        await tables.kickPlayer(id, { playerId, playerName: seat.name });
        return standUpPlayer(entry, playerId);
      }),

    /**
     * A seated player chooses whether to show their cards when they lose at showdown (see the
     * engine's setShowCards). Kept in memory only, like a hand in progress, so a restart goes back
     * to showing.
     */
    setShowCards: (id, playerId, show) =>
      run(id, async () => {
        const entry = await load(id);
        if (!entry) return { status: 'not_found' };
        if (!entry.game.seats.some((seat) => seat?.id === playerId))
          return { status: 'not_seated' };
        entry.game = setShowCards(entry.game, playerId, show);
        await afterChange(entry);
        return { status: 'ok' };
      }),

    /**
     * A seated player with no chips left gets REBUY_CHIPS, once `rebuyWaitMs` has passed since
     * they ran out. They are dealt in from the next hand.
     */
    rebuy: (id, playerId) =>
      run(id, async () => {
        const entry = await load(id);
        if (!entry) return { status: 'not_found' };
        const seat = entry.game.seats.find((s) => s?.id === playerId);
        if (!seat || seat.leaving) return { status: 'not_seated' };
        if (seat.stack > 0) return { status: 'has_chips' };
        const at = entry.rebuyAt.get(playerId);
        // Until the hand they lost is saved, the database still has their old stack.
        if (Date.now() < at || unsaved(entry)) {
          return { status: 'too_soon', rebuyAt: new Date(at).toISOString() };
        }
        const result = await tables.rebuy(id, playerId, REBUY_CHIPS);
        if (result.status !== 'ok') return result;
        entry.game = rebuy(entry.game, playerId, REBUY_CHIPS);
        log('player_rebought', { tableId: id });
        await afterChange(entry);
        return { status: 'ok', chips: REBUY_CHIPS };
      }),

    /** Pausing lets the current hand finish but starts no new one until the table is resumed. */
    setPaused: (id, paused) =>
      run(id, async () => {
        const entry = await load(id);
        if (!entry) return false;
        await tables.setPaused(id, paused);
        entry.paused = paused;
        if (paused) {
          clearTimeout(entry.nextHandTimer);
          entry.nextHandTimer = null;
        }
        await afterChange(entry);
        return true;
      }),

    /**
     * Turns dealing the next hand by itself on or off. Off: when a hand ends nothing happens until
     * a seated player asks for the next one (dealNext). Kept in memory only, like a hand in
     * progress, so a restart goes back to on.
     */
    setAutoNext: (id, autoNext) =>
      run(id, async () => {
        const entry = await load(id);
        if (!entry) return false;
        entry.autoNext = autoNext;
        if (!autoNext) {
          clearTimeout(entry.nextHandTimer);
          entry.nextHandTimer = null;
        }
        await afterChange(entry);
        return true;
      }),

    /**
     * A seated player asks for the next hand right now. Statuses: 'started' | 'not_found' |
     * 'not_seated' | 'hand_in_progress' | 'not_ready' (the table is paused, the last hand is not
     * saved yet, or fewer than two players have chips).
     */
    dealNext: (id, playerId) =>
      run(id, async () => {
        const entry = await load(id);
        if (!entry) return { status: 'not_found' };
        if (!entry.game.seats.some((seat) => seat?.id === playerId)) {
          return { status: 'not_seated' };
        }
        if (isHandInProgress(entry.game)) return { status: 'hand_in_progress' };
        if (entry.paused || unsaved(entry) || playable(entry.game) < 2) {
          return { status: 'not_ready' };
        }
        clearTimeout(entry.nextHandTimer);
        entry.nextHandTimer = null;
        await startHand(entry);
        return { status: 'started' };
      }),

    /**
     * Deletes the table unless a hand is being played or not saved yet, or one of its results has
     * not reached the players service: deleting the table would delete those results with it.
     */
    remove: (id) =>
      run(id, async () => {
        const entry = live.get(id);
        if (entry && (isHandInProgress(entry.game) || unsaved(entry))) {
          return { status: 'hand_in_progress' };
        }
        if (await tables.hasUnsentResults(id)) return { status: 'results_pending' };
        const deleted = await tables.deleteTable(id);
        if (entry) forget(entry);
        if (deleted) onRemove(id);
        return { status: deleted ? 'deleted' : 'not_found' };
      }),

    /** Stops every timer (on shutdown and in tests). */
    close() {
      for (const entry of live.values()) forget(entry);
    },
  };
}
