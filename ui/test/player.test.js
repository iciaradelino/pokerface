import { afterEach, describe, expect, it } from 'vitest';
import {
  clearPlayerId,
  forgetPlayer,
  getKnownPlayers,
  getPlayerId,
  rememberPlayer,
  savePlayerId,
  validateName,
} from '../src/player.js';

afterEach(() => {
  clearPlayerId();
  localStorage.clear();
});

describe('player id', () => {
  it('is saved on this device and can be cleared', () => {
    expect(getPlayerId()).toBeNull();
    savePlayerId('p-1');
    expect(getPlayerId()).toBe('p-1');
    clearPlayerId();
    expect(getPlayerId()).toBeNull();
  });
});

describe('validateName', () => {
  it('accepts 1 to 20 characters after trimming', () => {
    expect(validateName(' A ')).toBeNull();
    expect(validateName('x'.repeat(20))).toBeNull();
  });

  it('rejects empty and long names', () => {
    expect(validateName('   ')).toMatch(/Enter a name/);
    expect(validateName('x'.repeat(21))).toMatch(/20 characters/);
  });
});

describe('players known on this device', () => {
  const sofia = { id: 's', name: 'Sofía', avatar: '#8FB3FF' };

  it('remembers players, keeping their place when the name changes', () => {
    expect(getKnownPlayers()).toEqual([]);
    rememberPlayer({ id: 'a', name: 'Alex', avatar: '#B8F23A' });
    rememberPlayer(sofia);
    rememberPlayer({ id: 'a', name: 'Alexa', avatar: '#B8F23A' });
    expect(getKnownPlayers().map((p) => p.name)).toEqual(['Alexa', 'Sofía']);
  });

  it('forgets one, and keeps only the latest eight', () => {
    rememberPlayer(sofia);
    forgetPlayer('s');
    expect(getKnownPlayers()).toEqual([]);
    for (let i = 0; i < 10; i += 1) rememberPlayer({ id: `p${i}`, name: `P${i}`, avatar: '#fff' });
    expect(getKnownPlayers().map((p) => p.id)).toEqual([
      'p2',
      'p3',
      'p4',
      'p5',
      'p6',
      'p7',
      'p8',
      'p9',
    ]);
  });

  it('ignores a damaged list', () => {
    localStorage.setItem('pokerface.knownPlayers', '{not json');
    expect(getKnownPlayers()).toEqual([]);
    localStorage.setItem('pokerface.knownPlayers', JSON.stringify([{ id: 1 }, null, sofia]));
    expect(getKnownPlayers()).toEqual([sofia]);
  });
});
