import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { createLiveTables } from '../src/liveTables.js';
import { attachTableSockets, CLOSE } from '../src/tableSockets.js';
import { fakePlayersClient, fakeTablesRepository } from './fakes.js';

// The table WebSocket against a real HTTP server on a random port, with the real live tables
// and engine and a fake database. Hands start 50 ms after two players are seated.
const ana = '00000000-0000-4000-8000-000000000001';
const ben = '00000000-0000-4000-8000-000000000002';
const cleo = '00000000-0000-4000-8000-000000000003';
const UI = 'http://localhost:5173';

let server;
let live;
let sockets;
let tables;
let logs;
let port;
const open = [];

beforeEach(async () => {
  tables = fakeTablesRepository();
  logs = [];
  live = createLiveTables({
    tables,
    handPauseMs: 50,
    onChange: (id, game, extra) => sockets.broadcast(id, game, extra),
    onRemove: (id) => sockets.closeTable(id),
    logger: () => {},
  });
  const app = createApp({
    checkDatabase: async () => {},
    tables,
    live,
    players: fakePlayersClient({ [ana]: 'Ana', [ben]: 'Ben', [cleo]: 'Cleo' }),
    generateId: () => 'K7QX2M',
    uiOrigin: UI,
    logger: () => {},
  });
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  port = server.address().port;
  sockets = attachTableSockets({
    server,
    live,
    uiOrigin: UI,
    logger: (l) => logs.push(JSON.parse(l)),
  });
  await request(server).post('/tables').send({ playerId: ana });
});

afterEach(async () => {
  for (const ws of open) ws.terminate();
  open.length = 0;
  sockets.close();
  live.close();
  await new Promise((resolve) => server.close(resolve));
});

// Opens a socket and records everything it receives.
function connect(playerId, { code = 'K7QX2M', origin = UI } = {}) {
  const ws = new WebSocket(`ws://localhost:${port}/tables/${code}/ws?playerId=${playerId}`, {
    headers: origin ? { Origin: origin } : {},
  });
  ws.messages = [];
  ws.on('message', (data) => ws.messages.push(JSON.parse(data.toString())));
  ws.closed = new Promise((resolve) =>
    ws.on('close', (closeCode, reason) => resolve({ code: closeCode, reason: reason.toString() })),
  );
  ws.on('error', () => {});
  open.push(ws);
  return ws;
}

async function until(check, what) {
  for (let i = 0; i < 200; i++) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const last = (ws, type) => ws.messages.filter((m) => m.type === type).at(-1);
const join = (playerId) => request(server).post('/tables/K7QX2M/join').send({ playerId });

describe('connecting', () => {
  it('sends the state and the private view on connect, and logs a 101', async () => {
    const ws = connect(ana);
    await until(() => last(ws, 'private'), 'the private message');
    expect(last(ws, 'state')).toMatchObject({ type: 'state', stage: 'waiting' });
    expect(last(ws, 'private')).toMatchObject({ type: 'private', playerId: ana, holeCards: [] });
    const line = logs.find((l) => l.status === 101);
    expect(line).toMatchObject({ method: 'GET', path: '/tables/K7QX2M/ws' });
    expect(JSON.stringify(line)).not.toContain(ana); // No playerId in the logs.
  });

  it('refuses another origin before opening the connection', async () => {
    const ws = connect(ana, { origin: 'https://evil.example' });
    const status = await new Promise((resolve) =>
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode)),
    );
    expect(status).toBe(403);
    expect(logs.at(-1).status).toBe(403);
  });

  it('refuses a request without an origin', async () => {
    const ws = connect(ana, { origin: null });
    const status = await new Promise((resolve) =>
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode)),
    );
    expect(status).toBe(403);
  });

  it('answers 404 for a path that is not a table socket', async () => {
    const ws = new WebSocket(`ws://localhost:${port}/nothing`, { headers: { Origin: UI } });
    ws.on('error', () => {});
    open.push(ws);
    const status = await new Promise((resolve) =>
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode)),
    );
    expect(status).toBe(404);
  });

  it.each([
    ['a player who is not seated', () => connect(cleo), CLOSE.NOT_SEATED],
    ['an unknown table', () => connect(ana, { code: 'ZZZZZZ' }), CLOSE.NOT_FOUND],
    ['a malformed table code', () => connect(ana, { code: 'abc' }), CLOSE.BAD_REQUEST],
    ['a malformed playerId', () => connect('nope'), CLOSE.BAD_REQUEST],
  ])('closes the socket of %s with a code the UI can read', async (_label, open, code) => {
    const ws = open();
    expect((await ws.closed).code).toBe(code);
    expect(ws.messages).toEqual([]);
  });

  it('closes the socket when the database is down, with a code the UI keeps retrying on', async () => {
    live.close();
    tables.getTable = async () => {
      throw new Error('down');
    };
    const ws = connect(ana);
    const { code } = await ws.closed;
    // The server closes with 1011. On a busy machine the client can see the connection drop
    // before that close frame arrives (1006). Either way it is not 4400/4403/4404, so the UI
    // reconnects, which is what matters while the database is down.
    expect([1011, 1006]).toContain(code);
    expect(ws.messages).toEqual([]);
    expect(logs).toContainEqual(
      expect.objectContaining({ path: '/tables/K7QX2M/ws', status: 1011 }),
    );
  });
});

describe('live updates', () => {
  it("tells everyone when a player joins and when a hand starts, with each player's own cards", async () => {
    const anaWs = connect(ana);
    await until(() => last(anaWs, 'private'), 'Ana connected');
    await join(ben);
    const benWs = connect(ben);
    await until(() => last(anaWs, 'state')?.stage === 'preflop', 'the hand to start for Ana');
    await until(() => last(benWs, 'state')?.stage === 'preflop', 'the hand to start for Ben');

    const anaCards = last(anaWs, 'private').holeCards;
    const benCards = last(benWs, 'private').holeCards;
    expect(anaCards).toHaveLength(2);
    expect(benCards).toHaveLength(2);
    expect(anaCards).not.toEqual(benCards);
    // Nobody ever receives another player's private message or cards.
    expect(anaWs.messages.every((m) => m.type !== 'private' || m.playerId === ana)).toBe(true);
    // Search with the quotes: a bare "Ac" also matches inside "lastAction".
    expect(JSON.stringify(anaWs.messages.filter((m) => m.type === 'state'))).not.toContain(
      `"${benCards[0]}"`,
    );
    expect(last(anaWs, 'state').timerEndsAt).toEqual(expect.any(String));
  });

  it('sends the new state to both tabs of the same player after an action', async () => {
    await join(ben);
    const tab1 = connect(ana);
    const tab2 = connect(ana);
    await until(
      () => last(tab1, 'state')?.stage === 'preflop' && last(tab2, 'state')?.stage === 'preflop',
      'the hand',
    );
    const game = await live.get('K7QX2M');
    const player = game.hand.players[game.hand.toAct].id;
    const before = tab2.messages.length;
    await request(server).post('/tables/K7QX2M/actions').send({ playerId: player, action: 'call' });
    await until(() => tab2.messages.length > before, 'the update in the second tab');
    expect(sockets.count('K7QX2M')).toBe(2);
  });

  it('closes the socket of a player who leaves, with 4403', async () => {
    await join(ben);
    const benWs = connect(ben);
    await until(() => last(benWs, 'private'), 'Ben connected');
    await request(server).post('/tables/K7QX2M/leave').send({ playerId: ben });
    expect((await benWs.closed).code).toBe(CLOSE.NOT_SEATED);
  });

  it('closes every socket when the table is deleted, with 4404', async () => {
    const ws = connect(ana);
    await until(() => last(ws, 'private'), 'Ana connected');
    await request(server).delete('/tables/K7QX2M').query({ playerId: ana });
    expect((await ws.closed).code).toBe(CLOSE.NOT_FOUND);
    expect(sockets.count('K7QX2M')).toBe(0);
  });

  it('loads the table on connect, so hands resume after a restart', async () => {
    await join(ben);
    live.close(); // As after a scale-to-zero: nothing in memory.
    const ws = connect(ana);
    await until(
      () => last(ws, 'state')?.stage === 'preflop',
      'the hand to start after reconnecting',
    );
  });
});

describe('hidden cards', () => {
  // Everything a socket received up to and including the end of hand 1. The next hand starts
  // 50 ms later with a new deck, and an old hole card may then appear on the new board.
  function handOne(ws) {
    const end = ws.messages.findIndex(
      (m) => m.type === 'state' && m.handNumber === 1 && m.stage === 'complete',
    );
    return end === -1 ? ws.messages : ws.messages.slice(0, end + 1);
  }

  const mentions = (messages, cards) =>
    cards.some((card) => JSON.stringify(messages).includes(`"${card}"`));

  const act = (playerId, action) =>
    request(server).post('/tables/K7QX2M/actions').send({ playerId, action });

  // Ana and Ben connected and the first hand dealt; returns each player's hole cards.
  async function startHeadsUp() {
    const anaWs = connect(ana);
    await until(() => last(anaWs, 'private'), 'Ana connected');
    await join(ben);
    const benWs = connect(ben);
    await until(
      () => last(anaWs, 'state')?.stage === 'preflop' && last(benWs, 'state')?.stage === 'preflop',
      'the hand to start',
    );
    const game = await live.get('K7QX2M');
    const cards = Object.fromEntries(game.hand.players.map((p) => [p.id, p.holeCards]));
    return { anaWs, benWs, cards };
  }

  const bothSaw = (anaWs, benWs) =>
    handOne(anaWs).at(-1)?.stage === 'complete' && handOne(benWs).at(-1)?.stage === 'complete';

  it("never sends a player the other player's cards when the hand ends with a fold", async () => {
    const { anaWs, benWs, cards } = await startHeadsUp();
    const game = await live.get('K7QX2M');
    const folder = game.hand.players[game.hand.toAct].id;
    expect((await act(folder, 'fold')).status).toBe(200);
    await until(() => bothSaw(anaWs, benWs), 'the end of the hand');

    for (const [ws, me, other] of [
      [anaWs, ana, ben],
      [benWs, ben, ana],
    ]) {
      const received = handOne(ws);
      expect(received.every((m) => m.type !== 'private' || m.playerId === me)).toBe(true);
      expect(mentions(received, cards[other])).toBe(false);
      expect(received.at(-1).result).toMatchObject({ showdown: false, revealed: {} });
    }
  });

  it("reveals the other player's cards only in the showdown message", async () => {
    const { anaWs, benWs, cards } = await startHeadsUp();
    for (let moves = 0; moves < 20; moves++) {
      const game = await live.get('K7QX2M');
      if (game.hand.handNumber !== 1 || game.hand.phase === 'complete') break;
      const player = game.hand.players[game.hand.toAct].id;
      const legal = (await live.view('K7QX2M', player)).private.legalActions;
      expect((await act(player, legal.includes('check') ? 'check' : 'call')).status).toBe(200);
    }
    await until(() => bothSaw(anaWs, benWs), 'the showdown');

    for (const [ws, me, other] of [
      [anaWs, ana, ben],
      [benWs, ben, ana],
    ]) {
      const received = handOne(ws);
      const showdown = received.at(-1);
      expect(received.every((m) => m.type !== 'private' || m.playerId === me)).toBe(true);
      expect(mentions(received.slice(0, -1), cards[other])).toBe(false);
      expect(showdown.result.showdown).toBe(true);
      expect(showdown.result.revealed[other]).toEqual(cards[other]);
    }
  });
});

describe('video signalling', () => {
  async function seatedPair() {
    await join(ben);
    const anaWs = connect(ana);
    const benWs = connect(ben);
    await until(() => last(anaWs, 'private') && last(benWs, 'private'), 'both connected');
    return { anaWs, benWs };
  }

  it('relays a signal to the other player with `from` set by the server', async () => {
    const { anaWs, benWs } = await seatedPair();
    anaWs.send(JSON.stringify({ type: 'signal', from: cleo, to: ben, data: { candidate: 'x' } }));
    const signal = await until(() => last(benWs, 'signal'), 'the signal');
    expect(signal).toEqual({
      type: 'signal',
      from: ana,
      fromConnection: last(anaWs, 'video-peers').peers[ana],
      to: ben,
      data: { candidate: 'x' },
    });
    expect(last(anaWs, 'signal')).toBeUndefined();
  });

  it('updates the peers after a reconnect and drops signals to the old socket', async () => {
    const { anaWs, benWs } = await seatedPair();
    const oldId = (await until(() => last(benWs, 'video-peers'), 'the roster')).peers[ben];
    benWs.close();
    await until(() => !last(anaWs, 'video-peers').peers[ben], 'Ben to disconnect');
    const reconnected = connect(ben);
    const newId = await until(() => last(anaWs, 'video-peers').peers[ben], 'Ben to reconnect');
    expect(newId).not.toBe(oldId);
    anaWs.send(JSON.stringify({ type: 'signal', to: ben, toConnection: oldId, data: 'old' }));
    anaWs.send(JSON.stringify({ type: 'signal', to: ben, toConnection: newId, data: 'new' }));
    await until(() => last(reconnected, 'signal')?.data === 'new', 'the new signal');
    expect(reconnected.messages.filter((m) => m.type === 'signal').map((m) => m.data)).toEqual([
      'new',
    ]);
  });

  it('drops signals for players who are not at the table, and anything that is not a signal', async () => {
    const { anaWs, benWs } = await seatedPair();
    anaWs.send(JSON.stringify({ type: 'signal', to: cleo, data: {} }));
    anaWs.send(JSON.stringify({ type: 'action', action: 'fold' }));
    anaWs.send('not json');
    anaWs.send(JSON.stringify({ type: 'signal', to: ben })); // no data
    anaWs.send(JSON.stringify({ type: 'signal', to: ben, data: { candidate: 'y' } }));
    const signal = await until(() => last(benWs, 'signal'), 'the valid signal');
    expect(signal.data).toEqual({ candidate: 'y' });
    expect(benWs.messages.filter((m) => m.type === 'signal')).toHaveLength(1);
  });
});

describe('heartbeat', () => {
  it('terminates a connection that stops answering pings', async () => {
    sockets.close();
    sockets = attachTableSockets({ server, live, uiOrigin: UI, heartbeatMs: 30, logger: () => {} });
    const ws = connect(ana);
    await until(() => last(ws, 'private'), 'Ana connected');
    ws._socket.pause(); // The client stops reading, so it never answers the pings.
    await until(() => sockets.count('K7QX2M') === 0, 'the dead connection to be removed');
  });
});

describe('robustness', () => {
  it('closes a connection that sends a message over 64 KB without stopping the service', async () => {
    await join(ben);
    const anaWs = connect(ana);
    const benWs = connect(ben);
    await until(() => last(anaWs, 'private') && last(benWs, 'private'), 'both connected');

    anaWs.send('x'.repeat(70 * 1024));
    expect((await anaWs.closed).code).toBe(1009); // Message too big.
    expect(logs).toContainEqual(
      expect.objectContaining({ event: 'socket_error', code: 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH' }),
    );

    // The service and the other players are unaffected.
    expect((await request(server).get('/health')).status).toBe(200);
    const before = benWs.messages.length;
    await request(server).post('/tables/K7QX2M/leave').send({ playerId: ana });
    await until(() => benWs.messages.length > before, 'Ben to keep getting updates');
  });

  it('lets a connection neither send nor receive signals until its membership is confirmed', async () => {
    await join(ben);
    const benWs = connect(ben);
    await until(() => last(benWs, 'private'), 'Ben connected');

    // Slow down the membership lookup, so Cleo's socket is open but not yet checked.
    const realGet = live.get;
    let release;
    const lookupDone = new Promise((resolve) => {
      release = resolve;
    });
    live.get = async (id) => {
      await lookupDone;
      return realGet(id);
    };

    const cleoWs = connect(cleo); // Cleo is not seated.
    await new Promise((resolve) => cleoWs.once('open', resolve));
    cleoWs.send(JSON.stringify({ type: 'signal', to: ben, data: { candidate: 'from-cleo' } }));
    benWs.send(JSON.stringify({ type: 'signal', to: cleo, data: { candidate: 'to-cleo' } }));
    await new Promise((resolve) => setTimeout(resolve, 50)); // Give both signals time to arrive.

    release(); // Now the lookup finds that Cleo is not seated.
    expect((await cleoWs.closed).code).toBe(CLOSE.NOT_SEATED);
    expect(benWs.messages.filter((m) => m.type === 'signal')).toEqual([]);
    expect(cleoWs.messages).toEqual([]);
    live.get = realGet;
  });
});

describe('players who disconnect', () => {
  const GRACE = 150;

  beforeEach(() => {
    sockets.close();
    sockets = attachTableSockets({
      server,
      live,
      uiOrigin: UI,
      disconnectGraceMs: GRACE,
      closedTabGraceMs: GRACE,
      logger: (l) => logs.push(JSON.parse(l)),
    });
  });

  const seatedIds = () => tables.rows.get('K7QX2M').seats.map((seat) => seat.playerId);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  it('frees the seat of a player who closes the page and does not come back', async () => {
    await join(ben);
    const anaWs = connect(ana);
    const benWs = connect(ben);
    await until(() => last(benWs, 'private'), 'Ben connected');
    benWs.close();
    await until(() => !seatedIds().includes(ben), "Ben's seat to be freed");
    await until(() => last(anaWs, 'state')?.seats.length === 1, 'Ana to see the empty seat');
    expect(logs).toContainEqual(expect.objectContaining({ event: 'player_disconnected' }));
  });

  it('folds a player who disconnects mid-hand and frees the seat when the hand ends', async () => {
    await join(ben);
    const anaWs = connect(ana);
    const benWs = connect(ben);
    await until(() => last(anaWs, 'state')?.stage === 'preflop', 'the hand to start');
    benWs.close();
    await until(() => !seatedIds().includes(ben), "Ben's seat to be freed");
    expect(tables.hands).toHaveLength(1); // Ben folded, so Ana won the hand and it was saved.
  });

  it('keeps the seat of a player who reloads the page', async () => {
    await join(ben);
    const first = connect(ben);
    await until(() => last(first, 'private'), 'Ben connected');
    first.close();
    await first.closed;
    const second = connect(ben); // The reload reconnects well within the grace period.
    await until(() => last(second, 'private'), 'Ben reconnected');
    await wait(GRACE * 2);
    expect(seatedIds()).toContain(ben);
  });

  it('keeps the seat while the player still has another tab open', async () => {
    await join(ben);
    const tab1 = connect(ben);
    const tab2 = connect(ben);
    await until(() => last(tab1, 'private') && last(tab2, 'private'), 'both tabs connected');
    tab1.close();
    await wait(GRACE * 2);
    expect(seatedIds()).toContain(ben);
  });

  it('frees the seat soon after a page that said bye closes', async () => {
    sockets.close();
    sockets = attachTableSockets({
      server,
      live,
      uiOrigin: UI,
      disconnectGraceMs: 60_000, // A plain disconnect would keep the seat for the whole test.
      closedTabGraceMs: GRACE,
      logger: (l) => logs.push(JSON.parse(l)),
    });
    await join(ben);
    const benWs = connect(ben);
    await until(() => last(benWs, 'private'), 'Ben connected');
    benWs.send(JSON.stringify({ type: 'bye' }));
    benWs.close();
    await until(() => !seatedIds().includes(ben), "Ben's seat to be freed");
  });

  it('keeps the seat of a player whose page said bye and reloaded', async () => {
    await join(ben);
    const first = connect(ben);
    await until(() => last(first, 'private'), 'Ben connected');
    first.send(JSON.stringify({ type: 'bye' }));
    first.close();
    await first.closed;
    const second = connect(ben);
    await until(() => last(second, 'private'), 'Ben reconnected');
    await wait(GRACE * 2);
    expect(seatedIds()).toContain(ben);
  });

  it('does nothing more for a player who pressed Leave, or when the table is deleted', async () => {
    await join(ben);
    const benWs = connect(ben);
    await until(() => last(benWs, 'private'), 'Ben connected');
    await request(server).post('/tables/K7QX2M/leave').send({ playerId: ben });
    await benWs.closed;
    const anaWs = connect(ana);
    await until(() => last(anaWs, 'private'), 'Ana connected');
    await request(server).delete('/tables/K7QX2M').query({ playerId: ana });
    await anaWs.closed;
    await wait(GRACE * 2);
    expect(logs.filter((l) => l.event.startsWith('player_disconnect'))).toEqual([]);
  });
});
