import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createLiveTables } from '../src/liveTables.js';
import { fakePlayersClient, fakeTablesRepository } from './fakes.js';

// Leaving, pausing and deleting through HTTP, with the real live tables and a fake database.
const ana = '00000000-0000-4000-8000-000000000001';
const ben = '00000000-0000-4000-8000-000000000002';
const cleo = '00000000-0000-4000-8000-000000000003';
const PAUSE = 5000;

let app;
let tables;
let live;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  tables = fakeTablesRepository();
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
});

afterEach(() => {
  live.close();
  vi.useRealTimers();
});

const join = (playerId) => request(app).post('/tables/K7QX2M/join').send({ playerId });
const leave = (playerId) => request(app).post('/tables/K7QX2M/leave').send({ playerId });
const pause = (playerId) => request(app).post('/tables/K7QX2M/pause').send({ playerId });
const resume = (playerId) => request(app).post('/tables/K7QX2M/resume').send({ playerId });
const remove = (playerId) => request(app).delete('/tables/K7QX2M').query({ playerId });
const startHand = () => vi.advanceTimersByTimeAsync(PAUSE);

describe('POST /tables/:id/leave', () => {
  it('frees the seat at once between hands', async () => {
    await join(ben);
    const response = await leave(ben);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ leftNow: true });
    expect((await request(app).get('/tables/K7QX2M')).body.seats).toHaveLength(1);
  });

  it('folds a player in a hand and frees the seat when it ends', async () => {
    await join(ben);
    await join(cleo);
    await startHand();
    const response = await leave(cleo);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ leftNow: false });
    expect(response.body.message).toContain('when this hand ends');
  });

  it('returns 404 NOT_SEATED for a player who is not at the table, and 400 without playerId', async () => {
    const response = await leave(ben);
    expect(response.status).toBe(404);
    expect(response.body.code).toBe('NOT_SEATED');
    expect((await leave('nope')).status).toBe(400);
    expect((await request(app).post('/tables/ZZZZZZ/leave').send({ playerId: ben })).status).toBe(
      404,
    );
  });
});

describe('POST /tables/:id/pause and /resume', () => {
  it('lets the creator pause and resume, and returns the table', async () => {
    const paused = await pause(ana);
    expect(paused.status).toBe(200);
    expect(paused.body.paused).toBe(true);
    const resumed = await resume(ana);
    expect(resumed.body.paused).toBe(false);
  });

  it('forbids anyone else and checks the playerId', async () => {
    await join(ben);
    expect((await pause(ben)).status).toBe(403);
    expect((await pause('nope')).status).toBe(400);
    expect((await request(app).post('/tables/K7QX2M/pause').send([])).status).toBe(400);
    expect((await request(app).post('/tables/ZZZZZZ/pause').send({ playerId: ana })).status).toBe(
      404,
    );
  });

  it('returns 404 if the table disappeared in the meantime', async () => {
    live.setPaused = async () => false;
    expect((await pause(ana)).status).toBe(404);
  });
});

describe('DELETE /tables/:id during a hand', () => {
  it('returns 409 while a hand is played or its results are unsent, and deletes the table after', async () => {
    await join(ben);
    await startHand();
    const blocked = await remove(ana);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('HAND_IN_PROGRESS');
    await leave(ben); // Ben folds: the hand ends and is saved.
    const pending = await remove(ana);
    expect(pending.status).toBe(409);
    expect(pending.body.code).toBe('RESULTS_PENDING');
    for (const r of await tables.getUnsentResults(10))
      await tables.markResultSent(r.handId, r.playerId);
    expect((await remove(ana)).status).toBe(204);
  });
});

describe('POST /tables/:id/kick and /readmit', () => {
  const kick = (playerId, targetId) =>
    request(app).post('/tables/K7QX2M/kick').send({ playerId, targetId });
  const readmit = (playerId, targetId) =>
    request(app).post('/tables/K7QX2M/readmit').send({ playerId, targetId });

  it('removes a player between hands, who cannot join again until let back in', async () => {
    await join(ben);
    const kicked = await kick(ana, ben);
    expect(kicked.status).toBe(200);
    expect(kicked.body.leftNow).toBe(true);
    expect(kicked.body.table.seats.map((seat) => seat.playerId)).toEqual([ana]);
    expect(kicked.body.table.kicked).toEqual([{ playerId: ben, name: 'Ben' }]);

    const refused = await join(ben);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('KICKED');

    const readmitted = await readmit(ana, ben);
    expect(readmitted.status).toBe(200);
    expect(readmitted.body.kicked).toEqual([]);
    expect((await join(ben)).status).toBe(200);
  });

  it('folds a player removed mid-hand and frees the seat when the hand ends', async () => {
    await join(ben);
    await join(cleo);
    await startHand();
    const kicked = await kick(ana, cleo);
    expect(kicked.status).toBe(200);
    expect(kicked.body.leftNow).toBe(false);
    expect((await join(cleo)).status).toBe(200); // Still seated until the hand ends.
    await leave(ben); // Ana is the last player in the hand, so it ends.
    expect(tables.rows.get('K7QX2M').seats.map((seat) => seat.playerId)).toEqual([ana]);
    expect((await join(cleo)).body.code).toBe('KICKED');
  });

  it('lets only the creator remove or let back in, and checks the request', async () => {
    await join(ben);
    expect((await kick(ben, ana)).status).toBe(403);
    expect((await readmit(ben, ana)).status).toBe(403);
    expect((await kick(ana, 'nope')).status).toBe(400);
    expect((await readmit(ana, 'nope')).status).toBe(400);
    const self = await kick(ana, ana);
    expect(self.status).toBe(400);
    expect(self.body.message).toBe('You cannot remove yourself');
    const notSeated = await kick(ana, cleo);
    expect(notSeated.status).toBe(404);
    expect(notSeated.body.code).toBe('NOT_SEATED');
    expect((await readmit(ana, cleo)).status).toBe(404);
  });

  it('returns 404 if the table disappeared in the meantime', async () => {
    await join(ben);
    live.kick = async () => ({ status: 'not_found' });
    expect((await kick(ana, ben)).status).toBe(404);
  });
});

describe('when the host leaves', () => {
  const host = () => tables.rows.get('K7QX2M').createdBy;
  const stateHost = async (playerId) => (await live.view('K7QX2M', playerId)).state.host;

  it('makes the next player in seat order the host, who can then control the table', async () => {
    await join(ben);
    await join(cleo);
    expect(await stateHost(ben)).toBe(ana);
    expect((await leave(ana)).body).toEqual({ leftNow: true });
    expect(host()).toBe(ben);
    expect(await stateHost(cleo)).toBe(ben);
    expect((await pause(ben)).status).toBe(200);
    expect((await pause(cleo)).status).toBe(403);
  });

  it('wraps around the table to find the next player', async () => {
    await join(ben); // seat 1
    await join(cleo); // seat 2
    await leave(ana); // Ben (seat 1) is next after seat 0.
    await join(ana); // Ana sits down again at seat 0.
    await leave(ben); // Cleo (seat 2) is next after seat 1.
    expect(host()).toBe(cleo);
    await leave(cleo); // Nobody after seat 2, so it wraps to Ana at seat 0.
    expect(host()).toBe(ana);
  });

  it('passes it on at once when the host leaves mid-hand', async () => {
    await join(ben);
    await join(cleo);
    await startHand();
    expect((await leave(ana)).body.leftNow).toBe(false); // Ana is folded; the hand goes on.
    expect(host()).toBe(ben);
    expect((await pause(ben)).status).toBe(200);
  });

  it('skips a player who is already leaving', async () => {
    await join(ben);
    await join(cleo);
    await startHand();
    expect((await leave(ben)).body.leftNow).toBe(false); // Ben leaves when the hand ends.
    await leave(ana);
    expect(host()).toBe(cleo);
  });

  it('keeps the host when nobody else is at the table', async () => {
    expect((await leave(ana)).status).toBe(200);
    expect(host()).toBe(ana);
  });
});
