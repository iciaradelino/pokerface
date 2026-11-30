import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import {
  HAND_RANKINGS,
  HandRankingsPanel,
  useHandRankingsOpen,
} from '../src/table/HandRankings.jsx';
import { parseCard } from '../src/components/PlayingCard.jsx';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('hand rankings cheat sheet', () => {
  it('lists the ten hands from strongest to weakest with valid example cards', () => {
    expect(HAND_RANKINGS.map((hand) => hand.name)).toEqual([
      'Royal Flush',
      'Straight Flush',
      'Four of a Kind',
      'Full House',
      'Flush',
      'Straight',
      'Three of a Kind',
      'Two Pair',
      'Pair',
      'High Card',
    ]);
    for (const { cards } of HAND_RANKINGS) {
      expect(cards.every((card) => parseCard(card) !== null)).toBe(true);
      expect(new Set(cards).size).toBe(cards.length); // no card twice in one example
    }
  });

  it('highlights the hand I have right now, and nothing without one', () => {
    const { rerender } = render(<HandRankingsPanel onClose={() => {}} current="Pair" />);
    const current = () =>
      screen.getAllByRole('listitem').filter((row) => row.getAttribute('aria-current') === 'true');
    expect(current()).toHaveLength(1);
    expect(current()[0]).toHaveTextContent('Pair (your hand)');
    expect(current()[0]).toHaveClass('hand-rankings__row--current');

    rerender(<HandRankingsPanel onClose={() => {}} current={null} />);
    expect(current()).toHaveLength(0);
  });

  it('shows every hand with its example cards', () => {
    render(<HandRankingsPanel onClose={() => {}} />);
    const panel = screen.getByRole('region', { name: 'Hand rankings' });
    const rows = within(panel).getAllByRole('listitem');
    expect(rows).toHaveLength(10);
    expect(rows[0]).toHaveTextContent('Royal Flush');
    const cards = (row) => [...row.querySelectorAll('.playing-card')];
    expect(cards(rows[0]).map((card) => card.getAttribute('aria-label'))).toEqual([
      'Ace of hearts',
      'King of hearts',
      'Queen of hearts',
      'Jack of hearts',
      'Ten of hearts',
    ]);
    expect(cards(rows[9])).toHaveLength(1);
    // The examples are not announced as cards, so they are never confused with the cards in play.
    expect(within(panel).queryAllByRole('img')).toEqual([]);
  });

  it('hides with the close button', () => {
    const onClose = vi.fn();
    render(<HandRankingsPanel onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide hand rankings' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('useHandRankingsOpen', () => {
  it('is open by default and remembers when it is hidden', () => {
    const first = renderHook(() => useHandRankingsOpen());
    expect(first.result.current[0]).toBe(true);
    act(() => first.result.current[1](false));
    expect(first.result.current[0]).toBe(false);

    const again = renderHook(() => useHandRankingsOpen());
    expect(again.result.current[0]).toBe(false);
  });

  it('still opens and closes when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useHandRankingsOpen());
    expect(result.current[0]).toBe(true);
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
  });
});
