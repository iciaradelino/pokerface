import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createLiveTables, REBUY_CHIPS, REBUY_WAIT_MS } from '../src/liveTables.js';
import { MAX_CHIPS_PER_TABLE } from '../src/validation.js';
import { fakePlayersClient, fakeTablesRepository } from './fakes.js';
import { riggedDeck } from './engine/helpers.js';

// Getting chips again after running out, through HTTP, with the real live tables and a fake
// database. The clock is faked too, so the wait can be skipped.
const ana = '00000000-0000-4000-8000-000000000001';
const ben = '00000000-0000-4000-8000-000000000002';
const cleo = '00000000-0000-4000-8000-000000000003';
const PAUSE = 5000;
const NOW = new Date('2026-11-29T18:00:00.000Z');

// Heads-up, Ana (the button) holds 7-2 and Ben aces: if they get all-in, Ben wins.
const anaLoses = riggedDeck({
  hands: [
    ['7c', '2d'],
    ['As', 'Ad'],
  ],
  board: ['3s', '8h', '9s', 'Jd', '4c'],
});

let app;
let tables;
let live;
let deck;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: NOW });
  tables = fakeTablesRepository();
  deck = undefined;
  live = createLiveTables({
    tables,
    handPauseMs: PAUSE,
    dealOptions: () => (deck ? { deck } : {}),
    logger: () => {},
  });
  app = createApp({
    checkDatabase: async () => {},
    tables,
    live,
    players: fakePlayersClient({ [ana]: 'Ana', [ben]: 'Ben', [cleo]: 'Cleo' }),
    generateId: () => 'K7QX2M',
    uiOrigin: 'http://localhost:5173',
    logger: () => {},
  });
  await request(app).post('/tables').send({ playerId: ana });
});

afterEach(() => {
  live.close();
  vi.useRealTimers();
});

const join = (playerId) => request(app).post('/tables/K7QX2M/join').send({ playerId });
const act = (playerId, action) =>
  request(app).post('/tables/K7QX2M/actions').send({ playerId, action });
const rebuy = (playerId) => request(app).post('/tables/K7QX2M/rebuy').send({ playerId });
const wait = (ms) => vi.advanceTimersByTimeAsync(ms);
const seatOf = async (playerId) =>
  (await live.view('K7QX2M', playerId)).state.seats.find((seat) => seat.playerId === playerId);
const storedStack = (playerId) =>
  tables.rows.get('K7QX2M').seats.find((seat) => seat.playerId === playerId).stack;

// Ana starts with no chips: the table is loaded into memory on the first join, after this.
function anaHasNoChips() {
  tables.rows.get('K7QX2M').seats[0].stack = 0;
}

describe('POST /tables/:id/rebuy', () => {
  it('starts the wait when a player loses their last chip in a hand', async () => {
    deck = anaLoses;
    await join(ben);
    await wait(PAUSE);
    expect((await act(ana, 'allin')).status).toBe(200);
    expect((await act(ben, 'call')).status).toBe(200);
    const seat = await seatOf(ana);
    expect(seat).toMatchObject({ stack: 0, status: 'out' });
    expect(seat.rebuyAt).toBe(new Date(NOW.getTime() + PAUSE + REBUY_WAIT_MS).toISOString());
    expect((await seatOf(ben)).rebuyAt).toBeUndefined();
  });

  it('refuses before the wait is over, then gives the chips', async () => {
    anaHasNoChips();
    await join(ben);
    const early = await rebuy(ana);
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('TOO_SOON');
    expect(early.body.rebuyAt).toBe((await seatOf(ana)).rebuyAt);

    await wait(REBUY_WAIT_MS);
    const response = await rebuy(ana);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ stack: REBUY_CHIPS });
    expect(storedStack(ana)).toBe(REBUY_CHIPS);
    expect(await seatOf(ana)).toMatchObject({ stack: REBUY_CHIPS });
    expect((await seatOf(ana)).rebuyAt).toBeUndefined();
  });

  it('deals the player in from the next hand', async () => {
    anaHasNoChips();
    await join(ben);
    await wait(REBUY_WAIT_MS); // Only Ben has chips, so no hand starts.
    expect((await live.get('K7QX2M')).handNumber).toBe(0);
    await rebuy(ana);
    await wait(PAUSE);
    const game = await live.get('K7QX2M');
    expect(game.handNumber).toBe(1);
    expect(game.hand.players.map((p) => p.id)).toContain(ana);
  });

  it('lets a player get chips while the others play a hand', async () => {
    anaHasNoChips();
    await join(ben);
    await join(cleo);
    await wait(REBUY_WAIT_MS); // Ben and Cleo are playing.
    expect((await rebuy(ana)).status).toBe(200);
    const game = await live.get('K7QX2M');
    expect(game.hand.players.map((p) => p.id)).not.toContain(ana);
    expect((await seatOf(ana)).status).toBe('waiting');
  });

  it('refuses a player who still has chips or is not at the table', async () => {
    await join(ben);
    const hasChips = await rebuy(ben);
    expect(hasChips.status).toBe(409);
    expect(hasChips.body.code).toBe('HAS_CHIPS');
    expect((await rebuy(cleo)).status).toBe(403);
    expect((await rebuy('nope')).status).toBe(400);
    expect((await request(app).post('/tables/ZZZZZZ/rebuy').send({ playerId: ana })).status).toBe(
      404,
    );
  });

  it('keeps the table within its chip limit', async () => {
    anaHasNoChips();
    await join(ben);
    tables.rows.get('K7QX2M').seats[1].stack = MAX_CHIPS_PER_TABLE - REBUY_CHIPS + 1;
    await wait(REBUY_WAIT_MS);
    const response = await rebuy(ana);
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('TABLE_CHIP_LIMIT');
    expect(storedStack(ana)).toBe(0);
    expect((await seatOf(ana)).stack).toBe(0);
  });

  it('starts the wait again after a restart', async () => {
    anaHasNoChips();
    await join(ben);
    await wait(REBUY_WAIT_MS / 2);
    live.close(); // Like a restart: the table is loaded again from the database.
    live = createLiveTables({ tables, handPauseMs: PAUSE, logger: () => {} });
    const seat = (await live.view('K7QX2M', ana)).state.seats[0];
    expect(seat.rebuyAt).toBe(new Date(Date.now() + REBUY_WAIT_MS).toISOString());
  });
});
