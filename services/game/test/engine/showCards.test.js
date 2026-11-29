import { describe, expect, it } from 'vitest';
import { act, createTable, setShowCards, sitDown, startNextHand } from '../../src/engine/table.js';
import { privateState, publicState } from '../../src/engine/messages.js';
import { ErrorCode } from '../../src/engine/errors.js';
import { riggedDeck } from './helpers.js';

// Ana (button) has aces, Ben kings, Cy 7-2. Nobody improves on this board, so Ana wins.
const deck = riggedDeck({
  hands: [
    ['As', 'Ad'],
    ['Kc', 'Kd'],
    ['7c', '2d'],
  ],
  board: ['3s', '8h', '9s', 'Jd', '4c'],
});

const seated = (...names) =>
  names.reduce((t, name) => sitDown(t, { id: name.toLowerCase(), name }), createTable());

/** Everyone still in calls or checks until the hand ends. */
function playToShowdown(table) {
  let t = table;
  while (t.hand.phase !== 'complete') {
    const player = t.hand.players[t.hand.toAct];
    const owed = t.hand.currentBet - player.streetBet;
    t = act(t, player.id, { type: owed > 0 ? 'call' : 'check' });
  }
  return t;
}

const expectError = (fn, code) => {
  try {
    fn();
  } catch (error) {
    expect(error.code).toBe(code);
    return;
  }
  throw new Error(`Expected an error with code ${code}`);
};

describe('showing or hiding cards at showdown', () => {
  it('shows every hand by default, as before', () => {
    const table = playToShowdown(startNextHand(seated('Ana', 'Ben', 'Cy'), { deck }));
    expect(Object.keys(table.lastResult.revealed).sort()).toEqual(['ana', 'ben', 'cy']);
  });

  it('hides the cards of a losing player who chose not to show them', () => {
    let table = setShowCards(seated('Ana', 'Ben', 'Cy'), 'ben', false);
    table = playToShowdown(startNextHand(table, { deck }));
    const { revealed, hands } = table.lastResult;
    expect(Object.keys(revealed).sort()).toEqual(['ana', 'cy']);
    expect(hands.ben).toBeUndefined();
    const json = JSON.stringify(publicState(table));
    expect(json).not.toContain('"Kc"');
    expect(json).not.toContain('"Kd"');
  });

  it('always shows the winner of a contested pot, even if they chose not to', () => {
    let table = setShowCards(seated('Ana', 'Ben', 'Cy'), 'ana', false);
    table = playToShowdown(startNextHand(table, { deck }));
    expect(table.lastResult.revealed.ana).toEqual(['As', 'Ad']);
    expect(table.lastResult.pots[0].winners[0]).toMatchObject({ id: 'ana', handName: 'Pair' });
  });

  it('does not count getting back an uncalled bet as winning', () => {
    // Ana (7-2, 1000 chips) goes all-in, Ben (aces, 200 chips) calls and wins the main pot.
    // Ana only gets back the 800 nobody called, so with show off her cards stay hidden.
    let table = seated('Ana', 'Ben');
    table.seats[1].stack = 200;
    table = setShowCards(table, 'ana', false);
    const headsUp = riggedDeck({
      hands: [
        ['7c', '2d'],
        ['As', 'Ad'],
      ],
      board: ['3s', '8h', '9s', 'Jd', '4c'],
    });
    table = startNextHand(table, { deck: headsUp });
    table = act(table, 'ana', { type: 'allIn' });
    table = act(table, 'ben', { type: 'call' });
    expect(table.lastResult.showdown).toBe(true);
    expect(Object.keys(table.lastResult.revealed)).toEqual(['ben']);
  });

  it('applies a change made during the hand, and keeps it for the next hands', () => {
    let table = startNextHand(seated('Ana', 'Ben', 'Cy'), { deck });
    table = setShowCards(table, 'cy', false);
    expect(privateState(table, 'cy').showCards).toBe(false);
    table = playToShowdown(table);
    expect(table.lastResult.revealed.cy).toBeUndefined();

    table = startNextHand(table, { deck });
    expect(table.hand.players.find((p) => p.id === 'cy').showCards).toBe(false);
    table = setShowCards(table, 'cy', true);
    table = playToShowdown(table);
    expect(table.lastResult.revealed.cy).toBeDefined();
  });

  it('does not change a hand that has already ended', () => {
    let table = playToShowdown(startNextHand(seated('Ana', 'Ben', 'Cy'), { deck }));
    const before = table.lastResult;
    table = setShowCards(table, 'ben', false);
    expect(table.lastResult).toEqual(before);
  });

  it('rejects unknown players and values that are not true or false', () => {
    const table = seated('Ana', 'Ben');
    expectError(() => setShowCards(table, 'zoe', false), ErrorCode.UNKNOWN_PLAYER);
    expectError(() => setShowCards(table, 'ana', 'no'), ErrorCode.INVALID_ACTION);
    expect(setShowCards(table, 'ana', false).seats[0].showCards).toBe(false);
    expect(table.seats[0].showCards).toBeUndefined();
  });
});
