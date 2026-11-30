import { useState } from 'react';
import { PlayingCard } from '../components/PlayingCard.jsx';
import './HandRankings.css';

/**
 * Poker hands from strongest to weakest, each with an example of the cards that make it.
 * The names match the engine's hand names (services/game/src/engine/evaluator.js), plus Royal
 * Flush, the best straight flush.
 */
export const HAND_RANKINGS = [
  { name: 'Royal Flush', cards: ['Ah', 'Kh', 'Qh', 'Jh', 'Th'] },
  { name: 'Straight Flush', cards: ['5s', '4s', '3s', '2s', 'As'] },
  { name: 'Four of a Kind', cards: ['4h', '4s', '4d', '4c'] },
  { name: 'Full House', cards: ['3c', '3d', '3s', '2h', '2c'] },
  { name: 'Flush', cards: ['Qd', '6d', '8d', 'Ad', '7d'] },
  { name: 'Straight', cards: ['5c', '4d', '3s', '2h', 'Ac'] },
  { name: 'Three of a Kind', cards: ['3h', '3c', '3d'] },
  { name: 'Two Pair', cards: ['2d', '2s', 'Ah', 'Ac'] },
  { name: 'Pair', cards: ['2h', '2c'] },
  { name: 'High Card', cards: ['As'] },
];

const KEY = 'pokerface.handRankingsOpen';

function savedOpen() {
  try {
    return localStorage.getItem(KEY) !== 'false';
  } catch {
    return true; // storage blocked: open by default
  }
}

/**
 * Whether the cheat sheet is shown at the table. Open by default so new players find it; the
 * choice is remembered on this device.
 */
export function useHandRankingsOpen() {
  const [open, setOpen] = useState(savedOpen);
  const change = (next) => {
    setOpen(next);
    try {
      localStorage.setItem(KEY, String(next));
    } catch {
      // Not remembered, but it still opens and closes.
    }
  };
  return [open, change];
}

/**
 * The list of hands, strongest first, like a printed cheat sheet. `current` (a name from the
 * list) highlights the hand I have right now.
 */
export function HandRankingsList({ current = null }) {
  return (
    <ol className="hand-rankings__list">
      {HAND_RANKINGS.map(({ name, cards }) => (
        <li
          key={name}
          className={`hand-rankings__row${name === current ? ' hand-rankings__row--current' : ''}`}
          aria-current={name === current ? 'true' : undefined}
        >
          <span className="hand-rankings__name">
            {name}
            {name === current && <span className="visually-hidden"> (your hand)</span>}
          </span>
          {/* Examples only: hidden from screen readers so they are not mistaken for the
              cards in play. The name says the hand. */}
          <span className="hand-rankings__cards" aria-hidden="true">
            {cards.map((card) => (
              <PlayingCard key={card} card={card} size="xs" />
            ))}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The cheat sheet as a panel in the table's side column, beside the game. */
export function HandRankingsPanel({ id, onClose, current = null }) {
  return (
    <section id={id} className="panel panel--dark hand-rankings" aria-label="Hand rankings">
      <header className="hand-rankings__header">
        <h2>Hand rankings</h2>
        <button
          type="button"
          className="hand-rankings__close"
          aria-label="Hide hand rankings"
          title="Hide hand rankings"
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <HandRankingsList current={current} />
      <p className="hand-rankings__hint">Strongest at the top. Your best 5 cards count.</p>
    </section>
  );
}
