import { describe, expect, it } from 'vitest';
import { gunboatExplosionFrame, GUNBOAT_EXPLOSION_LIFETIME } from '../src/games/rescue-boat/gunboatExplosion';
import { Narrows } from '../src/games/rescue-boat/narrows';

describe('armoured hull breakup', () => {
  it('flashes first, then leaves smoke after the hull and foam disappear', () => {
    expect(gunboatExplosionFrame(0)!.flash).toBe(1);
    const late = gunboatExplosionFrame(1.7)!;
    expect(late.flash).toBe(0); expect(late.hull).toBe(0); expect(late.foam).toBe(0);
    expect(late.smoke).toBeGreaterThan(0);
  });
  it('throws a fixed set of plates which fall back into the water', () => {
    expect(gunboatExplosionFrame(.2)).toEqual(gunboatExplosionFrame(.2));
    expect(gunboatExplosionFrame(.1)!.fragments.every(p => p.impact < 0)).toBe(true);
    expect(gunboatExplosionFrame(1)!.fragments.every(p => p.impact > 0)).toBe(true);
    for (let age = 0; age < GUNBOAT_EXPLOSION_LIFETIME; age += .02) {
      const frame = gunboatExplosionFrame(age)!;
      expect(frame.fragments).toHaveLength(12);
      for (const piece of frame.fragments) for (const n of Object.values(piece)) expect(Number.isFinite(n)).toBe(true);
    }
    for (const age of [-1, NaN, Infinity, GUNBOAT_EXPLOSION_LIFETIME]) expect(gunboatExplosionFrame(age)).toBeNull();
  });
  it('retains the longer smoke tail, expires it, and clears it on restart', () => {
    const game = new Narrows(); game.reset(); game.phase = 'crashed';
    game.booms = [{ x: 0, z: 600, age: 1.7, size: 1, kind: 'armour' }, { x: 0, z: 600, age: 1.7, size: 1 }];
    const idle = { left: false, right: false, fast: false, slow: false, fire: false };
    game.update(.01, idle); expect(game.booms).toHaveLength(1);
    game.booms[0].age = GUNBOAT_EXPLOSION_LIFETIME;
    game.update(.01, idle); expect(game.booms).toHaveLength(0);
    game.booms.push({ x: 0, z: 600, age: 0, size: 1, kind: 'armour' });
    game.reset(); expect(game.booms).toHaveLength(0);
  });
});
