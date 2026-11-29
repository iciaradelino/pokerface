import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createLiveTables } from '../src/liveTables.js';
import { fakePlayersClient, fakeTablesRepository } from './fakes.js';

// Showing or hiding your cards when you lose at showdown, through HTTP.
const ana = '00000000-0000-4000-8000-000000000001';
const ben = '00000000-0000-4000-8000-000000000002';
const cleo = '00000000-0000-4000-8000-000000000003';
const PAUSE = 5000;

let app;
let live;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const tables = fakeTablesRepository();
  live = createLiveTables({ tables, handPauseMs: PAUSE, logger: () => {} });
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
  await request(app).post('/tables/K7QX2M/join').send({ playerId: ben });
});

afterEach(() => {
  live.close();
  vi.useRealTimers();
});

const showCards = (playerId, show, code = 'K7QX2M') =>
  request(app).post(`/tables/${code}/show-cards`).send({ playerId, show });
const privateOf = async (playerId) => (await live.view('K7QX2M', playerId)).private;
const handPlayer = async (playerId) =>
  (await live.get('K7QX2M')).hand.players.find((p) => p.id === playerId);

describe('POST /tables/:id/show-cards', () => {
  it('lets a seated player turn showing off and on, and tells only them', async () => {
    expect((await privateOf(ben)).showCards).toBe(true);
    const response = await showCards(ben, false);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ showCards: false });
    expect((await privateOf(ben)).showCards).toBe(false);
    expect((await privateOf(ana)).showCards).toBe(true);

    expect((await showCards(ben, true)).body).toEqual({ showCards: true });
    expect((await privateOf(ben)).showCards).toBe(true);
  });

  it('applies to the hand being played and to the next ones', async () => {
    await vi.advanceTimersByTimeAsync(PAUSE);
    expect((await live.get('K7QX2M')).hand.handNumber).toBe(1);
    await showCards(ana, false);
    expect((await handPlayer(ana)).showCards).toBe(false);

    for (const playerId of [ana, ben]) {
      if (
        (await request(app).post('/tables/K7QX2M/actions').send({ playerId, action: 'fold' }))
          .status === 200
      )
        break;
    }
    await vi.advanceTimersByTimeAsync(PAUSE);
    expect((await live.get('K7QX2M')).hand.handNumber).toBe(2);
    expect((await handPlayer(ana)).showCards).toBe(false);
  });

  it('checks the request', async () => {
    expect((await showCards(ben, 'no')).status).toBe(400);
    expect((await showCards(ben)).status).toBe(400);
    expect((await showCards('not-a-uuid', false)).status).toBe(400);
    const outsider = await showCards(cleo, false);
    expect(outsider.status).toBe(403);
    expect(outsider.body.code).toBe('NOT_SEATED');
    expect((await showCards(ben, false, 'ZZZZZZ')).status).toBe(404);
  });
});
