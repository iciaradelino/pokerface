import { describe, expect, it } from 'vitest';
import { createDeck, shuffle } from '../../src/engine/cards.js';
import { secureRandomInt } from '../../src/engine/random.js';

// Statistical checks that the shuffle is fair: every card is equally likely to end up in every
// position. We shuffle many decks, count how often each card lands in each position, and compare
// the counts with what a fair shuffle would give using a chi-square test.
//
// For 52 cards in 52 positions the statistic of a fair shuffle averages 51 × 51 = 2601 (its
// "degrees of freedom") with a standard deviation of √(2 × 2601) ≈ 72. We accept anything within
// 6 standard deviations, so a fair shuffle fails less than once in a billion runs, while a biased
// shuffle lands far above the range and a predictable one far below it.

const SHUFFLES = 100_000;
const DEGREES = 51 * 51;
const MARGIN = 6 * Math.sqrt(2 * DEGREES);

/** How often each card (row) ends up in each position (column) over many shuffles. */
function positionCounts(shuffleFn, times = SHUFFLES) {
  const deck = createDeck();
  const indexOf = new Map(deck.map((card, i) => [card, i]));
  const counts = deck.map(() => new Array(deck.length).fill(0));
  for (let n = 0; n < times; n++) {
    shuffleFn(deck).forEach((card, position) => {
      counts[indexOf.get(card)][position] += 1;
    });
  }
  return counts;
}

/** Chi-square statistic: how far the counts are, in total, from a perfectly even spread. */
function chiSquare(counts, times = SHUFFLES) {
  const expected = times / counts.length;
  return counts.flat().reduce((sum, observed) => sum + (observed - expected) ** 2 / expected, 0);
}

describe('the shuffle is fair', () => {
  it('puts every card in every position equally often, with random variation', () => {
    const statistic = chiSquare(positionCounts((deck) => shuffle(deck, secureRandomInt)));
    expect(statistic).toBeGreaterThan(DEGREES - MARGIN);
    expect(statistic).toBeLessThan(DEGREES + MARGIN);
  });

  it('would catch a biased shuffle', () => {
    // The classic mistake: swapping each card with ANY position instead of only the ones not
    // shuffled yet. It looks almost the same but some orders come up more often than others.
    const naive = (deck) => {
      const cards = [...deck];
      for (let i = 0; i < cards.length; i++) {
        const j = secureRandomInt(cards.length);
        [cards[i], cards[j]] = [cards[j], cards[i]];
      }
      return cards;
    };
    expect(chiSquare(positionCounts(naive))).toBeGreaterThan(DEGREES + MARGIN);
  });

  it('would catch a predictable shuffle that is too even to be random', () => {
    // Rotating the deck one more place each time spreads the cards perfectly evenly, but anyone
    // could predict the next deal.
    let turn = 0;
    const rotate = (deck) => {
      turn += 1;
      return deck.map((_, i) => deck[(i + turn) % deck.length]);
    };
    expect(chiSquare(positionCounts(rotate, 52 * 1000), 52 * 1000)).toBeLessThan(DEGREES - MARGIN);
  });

  it('draws random numbers uniformly', () => {
    const draws = 520_000;
    const counts = new Array(52).fill(0);
    for (let n = 0; n < draws; n++) counts[secureRandomInt(52)] += 1;
    const expected = draws / 52;
    const statistic = counts.reduce((sum, o) => sum + (o - expected) ** 2 / expected, 0);
    const margin = 6 * Math.sqrt(2 * 51);
    expect(statistic).toBeGreaterThan(51 - margin);
    expect(statistic).toBeLessThan(51 + margin);
  });
});
