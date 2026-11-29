import './Chips.css';

const formatter = new Intl.NumberFormat('en-US');

/** 8450 → "8,450". Negative numbers use a real minus sign: −1,200 */
export function formatChips(amount) {
  const n = Math.round(Number(amount) || 0);
  return n < 0 ? `−${formatter.format(-n)}` : formatter.format(n);
}

/** +450 / −1,200, for leaderboard and results */
export function formatDelta(amount) {
  const n = Math.round(Number(amount) || 0);
  return n > 0 ? `+${formatChips(n)}` : formatChips(n);
}

// Chip values, biggest first. An amount is shown as stacks of these, like real chips.
const DENOMINATIONS = [
  { value: 5000, name: 'gold' },
  { value: 1000, name: 'yellow' },
  { value: 500, name: 'purple' },
  { value: 100, name: 'black' },
  { value: 25, name: 'green' },
  { value: 5, name: 'red' },
  { value: 1, name: 'white' },
];
const MAX_STACKS = 4; // more would be wider than the room in front of a seat
const MAX_PER_STACK = 7; // taller stacks would cover the cards and the tiles

/**
 * What to draw for an amount: the fewest chips (biggest values first), as stacks of one colour.
 * Stacks are capped, so a huge amount still fits; the exact number is always written next to them.
 */
export function chipStacks(amount) {
  let rest = Math.max(0, Math.round(Number(amount) || 0));
  const stacks = [];
  for (const { value, name } of DENOMINATIONS) {
    const count = Math.floor(rest / value);
    if (count > 0) stacks.push({ value, name, count: Math.min(count, MAX_PER_STACK) });
    rest -= count * value;
  }
  return stacks.slice(0, MAX_STACKS);
}

/** Stacks of 3D chips with the amount next to them, e.g. a bet in front of a seat or the pot. */
export function ChipAmount({ amount, label }) {
  return (
    <span className="chip-amount">
      <span className="chip-stacks" aria-hidden="true">
        {chipStacks(amount).map(({ value, name, count }) => (
          <span key={value} className={`chip-stack chip-stack--${name}`}>
            {Array.from({ length: count }, (_, i) => (
              <span key={i} className="chip3d" style={{ '--level': i }} />
            ))}
          </span>
        ))}
      </span>
      <span className="chip-amount__text tabular">
        {label ? `${label} ` : ''}
        {formatChips(amount)}
      </span>
    </span>
  );
}

const BLINDS = {
  small: { letter: 'S', label: 'Small blind' },
  big: { letter: 'B', label: 'Big blind' },
};

/** "S" or "B" coin, like the dealer button, for the small and big blind. kind: "small" | "big" */
export function BlindButton({ kind }) {
  const { letter, label } = BLINDS[kind];
  return (
    <span
      className={`dealer-button blind-button blind-button--${kind}`}
      role="img"
      aria-label={label}
    >
      {letter}
    </span>
  );
}

/** Yellow "D" dealer button. */
export function DealerButton() {
  return (
    <span className="dealer-button" role="img" aria-label="Dealer">
      D
    </span>
  );
}
