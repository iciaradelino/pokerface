import { useCallback, useSyncExternalStore } from 'react';
import { formatClock, secondsLeft } from './tableView.js';

/**
 * Seconds left on a turn timer, counting down; null without a timer.
 * It is read from the clock every time it is shown, so a new timer never starts a second or two
 * high. Ticks fall on the timer's own second boundaries, so every clock showing the same timer
 * (the action bar and a seat) changes at the same instant.
 */
export function useSecondsLeft(timerEndsAt) {
  const subscribe = useCallback(
    (onTick) => {
      const end = timerEndsAt ? new Date(timerEndsAt).getTime() : NaN;
      if (Number.isNaN(end)) return () => {};
      let timer = null;
      const schedule = () => {
        const ms = end - Date.now();
        if (ms <= 0) return;
        timer = setTimeout(
          () => {
            onTick();
            schedule();
          },
          ms % 1000 || 1000,
        );
      };
      schedule();
      return () => clearTimeout(timer);
    },
    [timerEndsAt],
  );
  return useSyncExternalStore(subscribe, () => secondsLeft(timerEndsAt));
}

/** " · 1:05" after a seat's note while that player is thinking; nothing without a timer. */
export function TurnClock({ timerEndsAt }) {
  const seconds = useSecondsLeft(timerEndsAt);
  if (seconds === null) return null;
  return <span className="tabular"> · {formatClock(seconds)}</span>;
}
