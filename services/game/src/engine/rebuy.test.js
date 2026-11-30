import { describe, expect, it } from 'vitest';
import { act, createTable, rebuy, sitDown, startNextHand } from '../../src/engine/table.js';
import { publicState } from '../../src/engine/messages.js';
import { ErrorCode } from '../../src/engine/errors.js';

const seated = (...names) =>
  names.reduce((t, name) => sitDown(t, { id: name.toLowerCase(), name }), createTable());

function expectError(fn, code) {
  try {
    fn();
  } catch (error) {
    expect(error.code).toBe(code);
    return;
  }
  throw new Error(`Expected an EngineError ${code}`);
}

describe('rebuy', () => {
  it('gives chips to a player who has none, who is dealt in from the next hand', () => {
    let table = seated('Ana', 'Ben', 'Cy');
    table.seats[0].stack = 0;
    table = startNextHand(table);
    expect(table.hand.players.map((p) => p.id)).toEqual(['ben', 'cy']);

    table = rebuy(table, 'ana', 500);
    expect(table.seats[0].stack).toBe(500);
    expect(table.hand.players.map((p) => p.id)).toEqual(['ben', 'cy']); // Not this hand.
    table = act(table, table.hand.players[table.hand.toAct].id, { type: 'fold' });
    table = startNextHand(table);
    expect(table.hand.players.map((p) => p.id)).toContain('ana');
  });

  it('refuses a player who still has chips, is leaving or is not seated, and a bad amount', () => {
    let table = seated('Ana', 'Ben', 'Cy');
    expectError(() => rebuy(table, 'ana', 500), ErrorCode.ILLEGAL_ACTION);
    expectError(() => rebuy(table, 'zoe', 500), ErrorCode.UNKNOWN_PLAYER);
    table.seats[0].stack = 0;
    expectError(() => rebuy(table, 'ana', 0), ErrorCode.INVALID_AMOUNT);
    expectError(() => rebuy(table, 'ana', 2.5), ErrorCode.INVALID_AMOUNT);
    table.seats[0].leaving = true;
    expectError(() => rebuy(table, 'ana', 500), ErrorCode.ILLEGAL_ACTION);
  });

  it('does not change the table it was given', () => {
    const table = seated('Ana', 'Ben');
    table.seats[0].stack = 0;
    rebuy(table, 'ana', 500);
    expect(table.seats[0].stack).toBe(0);
  });
});

describe('rebuyAt in the state message', () => {
  it('is the time given for each player, and left out for everyone else', () => {
    const table = seated('Ana', 'Ben');
    table.seats[0].stack = 0;
    const at = '2026-11-29T18:02:00.000Z';
    const seats = publicState(table, { rebuyAt: { ana: at } }).seats;
    expect(seats.map((seat) => seat.rebuyAt)).toEqual([at, undefined]);
    expect(publicState(table).seats[0].rebuyAt).toBeUndefined();
  });
});
