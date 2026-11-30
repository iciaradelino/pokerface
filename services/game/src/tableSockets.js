import { WebSocketServer } from 'ws';
import { privateState, publicState } from './engine/index.js';
import { isUuid, normalizeTableId } from './validation.js';

// Close codes the UI can read to stop reconnecting (4000-4999 are free for applications).
export const CLOSE = Object.freeze({
  BAD_REQUEST: 4400, // malformed table code or playerId
  NOT_SEATED: 4403, // not at this table, or just left it
  NOT_FOUND: 4404, // no such table, or it was deleted
});

const PATH = /^\/tables\/([^/]+)\/ws$/;
export const HEARTBEAT_MS = 30_000;
// How long a seated player may be without an open connection before they are stood up. A page
// reload reconnects in a few seconds, so it never costs a player their seat.
export const DISCONNECT_GRACE_MS = 60_000;
// The same, for a player whose page said "bye" as it closed (tab or window closed, or a reload).
// Short, so closing the tab is like pressing Leave, but long enough for a reload to reconnect.
export const CLOSED_TAB_GRACE_MS = 10_000;
const MAX_MESSAGE_BYTES = 64 * 1024; // An SDP offer is a few KB.

/**
 * Live table updates over WebSockets, on the same HTTP server as the API:
 *   ws(s)://<game>/tables/:id/ws?playerId=<uuid>
 *
 * Only the UI's origin may connect (CORS does not cover WebSockets). Only players seated at the
 * table get its updates: on connect they receive the "state" message and their own "private"
 * one, and again after every change. Several connections of the same player (two tabs) all get
 * them. A client may send a video "signal", which is relayed to the player `to` at the same table
 * with `from` set by the server, and "bye" as its page closes (see below).
 *
 * A connection is only "admitted" once the database confirms the player is seated. Until then it
 * neither sends nor receives anything: no signals, no state.
 *
 * A seated player whose last connection closes (tab closed, connection lost) and who does not
 * reconnect within `disconnectGraceMs` leaves the table, as if they had pressed Leave: folded if a
 * hand is being played, with the seat freed when it ends. Otherwise their seat would stay taken,
 * with the turn timer folding for them every hand. A page that is closing sends { type: "bye" }
 * first, and then `closedTabGraceMs` is used instead: closing the tab is like pressing Leave,
 * while a reload still reconnects in time to keep the seat.
 */
export function attachTableSockets({
  server,
  live,
  uiOrigin,
  heartbeatMs = HEARTBEAT_MS,
  disconnectGraceMs = DISCONNECT_GRACE_MS,
  closedTabGraceMs = CLOSED_TAB_GRACE_MS,
  logger = console.log,
}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const rooms = new Map(); // table id -> Set of socket connections
  let nextConnectionId = 0;
  const goneTimers = new Map(); // "tableId:playerId" -> timer that stands the player up

  const logLine = (path, status, started) =>
    logger(
      JSON.stringify({
        level: 'info',
        event: 'request',
        method: 'GET',
        path,
        status,
        durationMs: Math.round((performance.now() - started) * 100) / 100,
      }),
    );

  const logEvent = (event, fields) => logger(JSON.stringify({ level: 'info', event, ...fields }));

  const sendJson = (socket, message) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  };

  function join(tableId, connection) {
    if (!rooms.has(tableId)) rooms.set(tableId, new Set());
    rooms.get(tableId).add(connection);
  }

  // A player's newest admitted socket handles their video. Other tabs still get game state.
  function videoSockets(tableId) {
    const byPlayer = new Map();
    for (const connection of rooms.get(tableId) ?? []) {
      if (connection.videoReady && connection.socket.readyState === connection.socket.OPEN) {
        byPlayer.set(connection.playerId, connection);
      }
    }
    return byPlayer;
  }

  function broadcastVideoPeers(tableId) {
    const active = videoSockets(tableId);
    const peers = Object.fromEntries(
      [...active].map(([playerId, connection]) => [playerId, connection.id]),
    );
    for (const connection of rooms.get(tableId) ?? []) {
      if (!connection.admitted) continue;
      sendJson(connection.socket, {
        type: 'video-peers',
        peers: active.get(connection.playerId) === connection ? peers : {},
      });
    }
  }

  function leave(tableId, connection) {
    const room = rooms.get(tableId);
    room?.delete(connection);
    if (room?.size === 0) rooms.delete(tableId);
    else if (connection.admitted) broadcastVideoPeers(tableId);
    if (connection.admitted && !connection.removed) {
      standUpIfGone(
        tableId,
        connection.playerId,
        connection.saidBye ? closedTabGraceMs : disconnectGraceMs,
      );
    }
  }

  const hasConnection = (tableId, playerId) =>
    [...(rooms.get(tableId) ?? [])].some((c) => c.admitted && c.playerId === playerId);

  // Starts the grace period when the player's last connection to this table has closed. A
  // shorter one (the page said bye) replaces a longer one already running.
  function standUpIfGone(tableId, playerId, graceMs) {
    const key = `${tableId}:${playerId}`;
    if (hasConnection(tableId, playerId)) return;
    const running = goneTimers.get(key);
    if (running && running.graceMs <= graceMs) return;
    clearTimeout(running);
    const timer = setTimeout(() => {
      goneTimers.delete(key);
      if (hasConnection(tableId, playerId)) return;
      live
        .leave(tableId, playerId)
        .then(({ status }) => {
          if (status === 'left' || status === 'leaving') {
            logEvent('player_disconnected', { tableId, leftNow: status === 'left' });
          }
        })
        .catch(() => logEvent('player_disconnect_failed', { tableId }));
    }, graceMs);
    timer.unref();
    timer.graceMs = graceMs;
    goneTimers.set(key, timer);
  }

  function cancelStandUp(tableId, playerId) {
    const key = `${tableId}:${playerId}`;
    clearTimeout(goneTimers.get(key));
    goneTimers.delete(key);
  }

  // A client sends video "signal"s to relay, and "bye" when its page is closing.
  function onMessage(tableId, sender, raw) {
    if (!sender.admitted) return;
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (message?.type === 'bye') {
      sender.saidBye = true;
      return;
    }
    if (message?.type !== 'signal' || !isUuid(message.to) || message.data === undefined) return;
    const to = message.to.toLowerCase();
    const active = videoSockets(tableId);
    if (active.get(sender.playerId) !== sender) return;
    const receiver = active.get(to);
    if (!receiver || (message.toConnection != null && message.toConnection !== receiver.id)) return;
    sendJson(receiver.socket, {
      type: 'signal',
      from: sender.playerId,
      fromConnection: sender.id,
      to,
      data: message.data,
    });
  }

  async function accept(socket, request, tableId, playerId, path, started) {
    const refuse = (code, reason) => {
      socket.close(code, reason);
      logLine(path, code, started);
    };
    if (!tableId || !isUuid(playerId))
      return refuse(CLOSE.BAD_REQUEST, 'Invalid table code or playerId');

    // In the room from the start so the heartbeat and cleanup see it, but not admitted: it gets
    // no state and no signals, and its own signals are dropped, until membership is confirmed.
    const connection = {
      id: ++nextConnectionId,
      socket,
      playerId: playerId.toLowerCase(),
      alive: true,
      admitted: false,
    };
    join(tableId, connection);
    socket.on('close', () => leave(tableId, connection));
    socket.on('pong', () => {
      connection.alive = true;
    });
    socket.on('message', (data) => onMessage(tableId, connection, data.toString()));

    let game;
    try {
      game = await live.get(tableId);
    } catch {
      leave(tableId, connection);
      return refuse(1011, 'Tables unavailable');
    }
    if (!game) {
      leave(tableId, connection);
      return refuse(CLOSE.NOT_FOUND, 'Table not found');
    }
    if (!game.seats.some((seat) => seat?.id === connection.playerId)) {
      leave(tableId, connection);
      return refuse(CLOSE.NOT_SEATED, 'You are not at this table');
    }
    // Admitted from here. A change that lands before the view below is also in the view, which
    // is read after it, so the last state the player gets is always the newest.
    connection.admitted = true;
    cancelStandUp(tableId, connection.playerId);
    const view = await live.view(tableId, connection.playerId);
    if (!view) return refuse(CLOSE.NOT_FOUND, 'Table not found');
    sendJson(socket, view.state);
    sendJson(socket, view.private);
    connection.videoReady = true;
    broadcastVideoPeers(tableId);
    logLine(path, 101, started);
  }

  function onUpgrade(request, socket, head) {
    const started = performance.now();
    const url = new URL(request.url, 'http://localhost');
    const match = PATH.exec(url.pathname);
    if (!match) {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return logLine(url.pathname, 404, started);
    }
    if (request.headers.origin !== uiOrigin) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return logLine(url.pathname, 403, started);
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      // Without a listener, a socket error (e.g. a message over maxPayload) is thrown and stops
      // the whole process. ws closes the connection itself (1009 for a message too big).
      ws.on('error', (error) =>
        logEvent('socket_error', { path: url.pathname, code: error.code ?? 'unknown' }),
      );
      accept(
        ws,
        request,
        normalizeTableId(match[1]),
        url.searchParams.get('playerId'),
        url.pathname,
        started,
      ).catch(() => ws.close(1011, 'Tables unavailable'));
    });
  }
  server.on('upgrade', onUpgrade);

  // Ping every connection; one that did not answer the previous ping is dead.
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const connection of room) {
        if (!connection.alive) {
          connection.socket.terminate();
          continue;
        }
        connection.alive = false;
        connection.socket.ping();
      }
    }
  }, heartbeatMs);
  heartbeat.unref();

  return {
    /** Sends the new state to everyone at the table, and closes the sockets of players who left. */
    broadcast(tableId, game, options) {
      const room = rooms.get(tableId);
      if (!room) return;
      const state = publicState(game, options);
      const seated = new Set(game.seats.filter((seat) => seat !== null).map((seat) => seat.id));
      for (const connection of [...room]) {
        if (!connection.admitted) continue; // It gets the full state when admitted.
        if (!seated.has(connection.playerId)) {
          connection.removed = true; // They left on purpose: nothing to stand up.
          leave(tableId, connection);
          connection.socket.close(CLOSE.NOT_SEATED, 'You left the table');
          continue;
        }
        sendJson(connection.socket, state);
        sendJson(connection.socket, privateState(game, connection.playerId));
      }
    },

    /** Closes every socket of a deleted table. */
    closeTable(tableId) {
      for (const connection of rooms.get(tableId) ?? []) {
        connection.removed = true;
        connection.socket.close(CLOSE.NOT_FOUND, 'The table was deleted');
      }
      rooms.delete(tableId);
      for (const key of goneTimers.keys()) {
        if (key.startsWith(`${tableId}:`)) cancelStandUp(...key.split(':'));
      }
    },

    /** Number of open connections at a table (for tests). */
    count: (tableId) => rooms.get(tableId)?.size ?? 0,

    close() {
      server.off('upgrade', onUpgrade);
      clearInterval(heartbeat);
      for (const timer of goneTimers.values()) clearTimeout(timer);
      goneTimers.clear();
      for (const room of rooms.values()) {
        for (const connection of room) {
          connection.removed = true; // Shutting down: nobody is standing up.
          connection.socket.terminate();
        }
      }
      rooms.clear();
      wss.close();
    },
  };
}
