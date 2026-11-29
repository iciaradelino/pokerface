import { describe, expect, it } from 'vitest';
import {
  TIMING,
  createDetector,
  peaceShape,
  raiseAmountAt,
  turnFrom,
} from '../gestures/detector.js';
import { MY_TURN, backOfHandPeace, hand } from './gestureHands.js';

const FRAME_MS = 50;

/**
 * Shows the same hands for `ms` milliseconds, one frame every 50 ms, starting at `from`.
 * Returns the last output, every fired action, and the time after the last frame.
 */
function show(detector, hands, { from = 0, ms, turn = MY_TURN }) {
  let out;
  const fired = [];
  let now = from;
  for (; now <= from + ms; now += FRAME_MS) {
    out = detector.update(hands, now, turn);
    if (out.fired) fired.push(out.fired);
  }
  return { out, fired, now };
}

const CHECK_TURN = { ...MY_TURN, legalActions: ['fold', 'check', 'raise', 'allin'] };

describe('gesture detector', () => {
  it('calls after a thumbs up held for a second, showing the progress on the way', () => {
    const detector = createDetector();
    const half = show(detector, [hand('Thumb_Up')], { ms: 500 });
    expect(half.out).toMatchObject({ action: 'call', fired: null });
    expect(half.out.progress).toBeCloseTo(0.5);
    expect(half.fired).toEqual([]);

    const rest = show(detector, [hand('Thumb_Up')], { from: half.now, ms: 500 });
    expect(rest.fired).toEqual([{ action: 'call' }]);
  });

  it('folds with a thumbs down', () => {
    const { fired } = show(createDetector(), [hand('Thumb_Down')], { ms: 1100 });
    expect(fired).toEqual([{ action: 'fold' }]);
  });

  it('goes all-in with the 🤟 sign', () => {
    const { fired } = show(createDetector(), [hand('ILoveYou')], { ms: 1100 });
    expect(fired).toEqual([{ action: 'allin' }]);
  });

  it('switches from choosing a raise to all-in, and two palms are only a raise', () => {
    const detector = createDetector();
    const palm = show(detector, [hand('Open_Palm')], { ms: 200 });
    expect(palm.out.raising).toBe(true);
    const allin = show(detector, [hand('ILoveYou')], { from: palm.now, ms: 1000 });
    expect(allin.fired).toEqual([{ action: 'allin' }]);

    const twoPalms = show(createDetector(), [hand('Open_Palm'), hand('Open_Palm')], { ms: 1500 });
    expect(twoPalms.fired).toEqual([]);
    expect(twoPalms.out.raising).toBe(true);
  });

  it('does nothing when it is not my turn, and forgets a hold when my turn ends', () => {
    const detector = createDetector();
    expect(show(detector, [hand('Thumb_Up')], { ms: 2000, turn: null }).fired).toEqual([]);

    const started = show(detector, [hand('Thumb_Up')], { ms: 800 });
    expect(started.out.action).toBe('call');
    detector.update([hand('Thumb_Up')], started.now, null);
    const after = detector.update([hand('Thumb_Up')], started.now + FRAME_MS, MY_TURN);
    expect(after.progress).toBe(0);
  });

  it('ignores gestures for actions that are not legal', () => {
    const turn = { legalActions: ['fold', 'check'], minRaise: null, maxRaise: null, step: 10 };
    const detector = createDetector();
    expect(show(detector, [hand('Thumb_Up')], { ms: 1500, turn }).fired).toEqual([]);
    expect(show(detector, [hand('ILoveYou')], { ms: 1500, turn }).fired).toEqual([]);
    expect(show(detector, [hand('Open_Palm', { y: 0.2 })], { ms: 300, turn }).out.raising).toBe(
      false,
    );
    expect(show(detector, [hand('Victory')], { ms: 1500, turn: MY_TURN }).fired).toEqual([]);
  });

  it('ignores gestures MediaPipe is unsure about', () => {
    const { fired, out } = show(createDetector(), [hand('Thumb_Up', { score: 0.4 })], { ms: 1500 });
    expect(fired).toEqual([]);
    expect(out.action).toBeNull();
  });

  it('raises to the amount the open palm points at, confirmed with a fist', () => {
    const detector = createDetector();
    const palm = show(detector, [hand('Open_Palm', { y: 0.2 })], { ms: 300 });
    expect(palm.out).toMatchObject({ raising: true, raiseAmount: 980, action: null });

    const lower = show(detector, [hand('Open_Palm', { y: 0.525 })], { from: palm.now, ms: 100 });
    expect(lower.out.raiseAmount).toBe(500);

    const fist = show(detector, [hand('Closed_Fist', { curled: true })], {
      from: lower.now,
      ms: TIMING.raiseConfirmMs,
    });
    expect(fist.fired).toEqual([{ action: 'raise', amount: 500 }]);
  });

  it('does not raise with a fist alone, and ends the raise when the hand goes away', () => {
    const detector = createDetector();
    expect(
      show(detector, [hand('Closed_Fist', { curled: true })], { ms: 1000, turn: MY_TURN }).fired,
    ).toEqual([]);

    const palm = show(detector, [hand('Open_Palm')], { ms: 100 });
    expect(palm.out.raising).toBe(true);
    const gone = show(detector, [], { from: palm.now, ms: TIMING.raiseTimeoutMs + 100 });
    expect(gone.out.raising).toBe(false);
  });

  it('cancels a raise with a thumbs down', () => {
    const detector = createDetector();
    const palm = show(detector, [hand('Open_Palm')], { ms: 100 });
    const down = detector.update([hand('Thumb_Down')], palm.now, MY_TURN);
    expect(down).toMatchObject({ raising: false, action: 'fold' });
  });

  it('checks with a ✌️ peace sign held for a second, with the ring on the way', () => {
    const detector = createDetector();
    const half = show(detector, [hand('Victory')], { ms: 500, turn: CHECK_TURN });
    expect(half.out).toMatchObject({ action: 'check', fired: null });
    expect(half.out.progress).toBeCloseTo(0.5);
    const rest = show(detector, [hand('Victory')], { from: half.now, ms: 500, turn: CHECK_TURN });
    expect(rest.fired).toEqual([{ action: 'check' }]);
  });

  it('does not check on a quick peace sign, and a fist or knocking no longer checks', () => {
    expect(show(createDetector(), [hand('Victory')], { ms: 600, turn: CHECK_TURN }).fired).toEqual(
      [],
    );
    const fist = show(createDetector(), [hand('Closed_Fist', { curled: true })], {
      ms: 2000,
      turn: CHECK_TURN,
    });
    expect(fist.fired).toEqual([]);
    expect(fist.out.action).toBeNull();
  });

  it('cancels a raise with a peace sign and checks instead', () => {
    const detector = createDetector();
    const palm = show(detector, [hand('Open_Palm')], { ms: 100, turn: CHECK_TURN });
    expect(palm.out.raising).toBe(true);
    const peace = show(detector, [hand('Victory')], {
      from: palm.now,
      ms: 1000,
      turn: CHECK_TURN,
    });
    expect(peace.fired).toEqual([{ action: 'check' }]);
  });

  it('checks with a peace sign from the back of the hand, which MediaPipe does not label', () => {
    const detector = createDetector();
    const half = show(detector, [backOfHandPeace()], { ms: 500, turn: CHECK_TURN });
    expect(half.out).toMatchObject({ action: 'check' });
    const rest = show(detector, [backOfHandPeace()], { from: half.now, ms: 500, turn: CHECK_TURN });
    expect(rest.fired).toEqual([{ action: 'check' }]);
    // Not when checking is not allowed, and the label wins over the shape for other gestures.
    expect(show(createDetector(), [backOfHandPeace()], { ms: 1500 }).fired).toEqual([]);
    const thumb = hand('Thumb_Up', { out: ['index', 'middle'] });
    expect(show(createDetector(), [thumb], { ms: 1100, turn: MY_TURN }).fired).toEqual([
      { action: 'call' },
    ]);
  });

  it('keeps a raise when a closing fist passes through the peace shape', () => {
    const detector = createDetector();
    const palm = show(detector, [hand('Open_Palm', { y: 0.525 })], { ms: 100 });
    const passing = detector.update([backOfHandPeace()], palm.now, MY_TURN);
    expect(passing).toMatchObject({ raising: true, raiseAmount: 500 });
    const fist = show(detector, [hand('Closed_Fist', { curled: true })], {
      from: palm.now + FRAME_MS,
      ms: TIMING.raiseConfirmMs,
    });
    expect(fist.fired).toEqual([{ action: 'raise', amount: 500 }]);
  });

  it('keeps a peace sign that is lost for a frame', () => {
    const detector = createDetector();
    const held = show(detector, [hand('Victory')], { ms: 600, turn: CHECK_TURN });
    expect(detector.update([], held.now, CHECK_TURN)).toMatchObject({ action: 'check' });
    const back = show(detector, [hand('Victory')], {
      from: held.now + FRAME_MS,
      ms: 400,
      turn: CHECK_TURN,
    });
    expect(back.fired).toEqual([{ action: 'check' }]);
  });

  it('pauses after an action so one gesture does not fire twice', () => {
    const detector = createDetector();
    const first = show(detector, [hand('Thumb_Up')], { ms: 1000 });
    expect(first.fired).toHaveLength(1);
    const during = show(detector, [hand('Thumb_Up')], { from: first.now, ms: 1000 });
    expect(during.fired).toEqual([]);
    expect(during.out.cooling).toBe(true);
    const later = show(detector, [hand('Thumb_Up')], {
      from: first.now + TIMING.cooldownMs,
      ms: 1100,
    });
    expect(later.fired).toEqual([{ action: 'call' }]);
  });

  it('keeps the hold through frames where the gesture is missed', () => {
    const detector = createDetector();
    const held = show(detector, [hand('Thumb_Up')], { ms: 400 });
    // Missed for a moment: the hold carries on, on the clock, but only leadMs past the last frame
    // the thumb was seen in, so a lowered hand does not fill the ring up for nothing.
    const missed = show(detector, [], { from: held.now, ms: TIMING.graceMs - 100 });
    expect(missed.out.action).toBe('call');
    expect(missed.out.progress).toBeCloseTo((400 + TIMING.leadMs) / 1000);
    const back = show(detector, [hand('Thumb_Up')], { from: missed.now, ms: 50 });
    expect(back.fired).toEqual([{ action: 'call' }]); // more than a second since it started

    // Gone for longer than graceMs, the hold ends
    const lost = createDetector();
    const again = show(lost, [hand('Thumb_Up')], { ms: 600 });
    expect(lost.update([], again.now + TIMING.graceMs + 1, MY_TURN).action).toBeNull();
  });

  it('keeps going while MediaPipe is less sure of a gesture already held', () => {
    const detector = createDetector();
    const start = show(detector, [hand('Thumb_Up')], { ms: 300 });
    const unsure = show(detector, [hand('Thumb_Up', { score: 0.45 })], {
      from: start.now,
      ms: 800,
    });
    expect(unsure.fired).toEqual([{ action: 'call' }]);
    // ...but an unsure reading does not start a hold
    expect(show(createDetector(), [hand('Thumb_Up', { score: 0.45 })], { ms: 1500 }).fired).toEqual(
      [],
    );
  });

  it('fills and fires on a slow laptop that misses frames', () => {
    // 4 frames a second, and every third one MediaPipe sees no thumbs up
    const detector = createDetector();
    let fired = null;
    let now = 0;
    const seen = [];
    for (let frame = 0; !fired && now < 3000; frame += 1, now += 250) {
      const out = detector.update(frame % 3 === 2 ? [] : [hand('Thumb_Up')], now, MY_TURN);
      fired = out.fired;
      if (!fired) seen.push(out.progress);
    }
    expect(fired).toEqual({ action: 'call' });
    expect(now).toBeLessThanOrEqual(1500);
    expect(seen.every((progress, i) => i === 0 || progress >= seen[i - 1])).toBe(true); // never set back
  });

  it('ignores a single misread frame of another gesture', () => {
    const detector = createDetector();
    const up = show(detector, [hand('Thumb_Up')], { ms: 500 });
    expect(detector.update([hand('Thumb_Down')], up.now, MY_TURN).action).toBe('call');
    const rest = show(detector, [hand('Thumb_Up')], { from: up.now + FRAME_MS, ms: 500 });
    expect(rest.fired).toEqual([{ action: 'call' }]);
  });

  it('says when the hold started, so the ring can fill between frames', () => {
    const detector = createDetector();
    const out = show(detector, [hand('Thumb_Up')], { from: 200, ms: 300 }).out;
    expect(out).toMatchObject({ action: 'call', startedAt: 200, holdMs: TIMING.holdMs });
    expect(detector.update([], 2000, MY_TURN)).toMatchObject({ startedAt: null, holdMs: null });
  });

  it('starts the hold again when the gesture changes', () => {
    const detector = createDetector();
    const up = show(detector, [hand('Thumb_Up')], { ms: 700 });
    const down = show(detector, [hand('Thumb_Down')], { from: up.now, ms: 500 });
    expect(down.fired).toEqual([]);
    expect(down.out.action).toBe('fold');
    expect(down.out.progress).toBeCloseTo(0.5);
  });
});

describe('gesture helpers', () => {
  const limits = { minRaise: 20, maxRaise: 980, step: 10 };

  it('sees ✌️ in the finger joints, and no other gesture we use', () => {
    expect(peaceShape(backOfHandPeace().landmarks)).toBe(true);
    expect(peaceShape(hand('None', { out: ['index', 'middle'], y: 0.3 }).landmarks)).toBe(true);
    const not = {
      fist: [],
      pointing: ['index'],
      loveYou: ['index', 'little'], // 🤟, the thumb is not checked
      threeFingers: ['index', 'middle', 'ring'],
      openHand: ['index', 'middle', 'ring', 'little'],
      middleAndRing: ['middle', 'ring'],
    };
    for (const [name, out] of Object.entries(not)) {
      expect(peaceShape(hand('None', { out }).landmarks), name).toBe(false);
    }
    expect(peaceShape([])).toBe(false);
    expect(peaceShape(undefined)).toBe(false);
  });

  it('maps palm height to a raise within the limits, rounded to the big blind', () => {
    expect(raiseAmountAt(0.95, limits)).toBe(20);
    expect(raiseAmountAt(0.85, limits)).toBe(20);
    expect(raiseAmountAt(0.1, limits)).toBe(980);
    expect(raiseAmountAt(0.525, limits)).toBe(500);
    expect(raiseAmountAt(0.5, limits) % 10).toBe(0);
    // The maximum is reachable even when it is not a multiple of the step.
    expect(raiseAmountAt(0.2, { minRaise: 20, maxRaise: 975, step: 10 })).toBe(975);
    expect(raiseAmountAt(0.3, { minRaise: 20, maxRaise: 975, step: 10 })).toBeLessThanOrEqual(975);
    // Only one amount possible (e.g. a short stack).
    expect(raiseAmountAt(0.3, { minRaise: 300, maxRaise: 300, step: 10 })).toBe(300);
  });

  it('builds the turn from the private message', () => {
    const mine = { legalActions: ['fold', 'call'], minRaise: null, maxRaise: null };
    expect(turnFrom({ myTurn: false, mine, bigBlind: 10 })).toBeNull();
    expect(turnFrom({ myTurn: true, mine: null, bigBlind: 10 })).toBeNull();
    expect(turnFrom({ myTurn: true, mine, bigBlind: 10 })).toEqual({
      legalActions: ['fold', 'call'],
      minRaise: null,
      maxRaise: null,
      step: 10,
    });
    expect(turnFrom({ myTurn: true, mine: {}, bigBlind: undefined })).toEqual({
      legalActions: [],
      minRaise: null,
      maxRaise: null,
      step: 1,
    });
  });
});
