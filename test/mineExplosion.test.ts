import { describe, expect, it } from 'vitest';
import { mineExplosionFrame, MINE_EXPLOSION_LIFETIME } from '../src/games/rescue-boat/mineExplosion';
import { Narrows } from '../src/games/rescue-boat/narrows';

describe('mine water explosion', () => {
  it('keeps spray deterministic throughout the animation', () => {
    expect(mineExplosionFrame(.32, 41)).toEqual(mineExplosionFrame(.32, 41));
    expect(mineExplosionFrame(.32, 41)).not.toEqual(mineExplosionFrame(.32, 42));
  });
  it('uses a brief flash followed by rising and falling water', () => {
    expect(mineExplosionFrame(0)!.flash).toBe(1);
    expect(mineExplosionFrame(.15)!.flash).toBe(0);
    expect(mineExplosionFrame(.5)!.jets[3].height).toBeGreaterThan(mineExplosionFrame(.1)!.jets[3].height);
    expect(mineExplosionFrame(1.3)!.jets.every(jet => jet.height === 0)).toBe(true);
    expect(mineExplosionFrame(.1)!.particles.every(p => p.impactAge < 0)).toBe(true);
    expect(mineExplosionFrame(1)!.particles.every(p => p.impactAge > 0)).toBe(true);
  });
  it('bounds work and fades cleanly without invalid geometry', () => {
    for (let age = 0; age < MINE_EXPLOSION_LIFETIME; age += .01) {
      const frame = mineExplosionFrame(age, -734)!;
      expect(frame.jets).toHaveLength(7);
      expect(frame.particles).toHaveLength(34);
      expect(frame.foam).toBeGreaterThanOrEqual(0);
      expect(frame.foam).toBeLessThanOrEqual(1);
      for (const item of [...frame.jets, ...frame.particles]) {
        for (const value of Object.values(item)) if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
      }
    }
    for (const age of [-1, NaN, Infinity, MINE_EXPLOSION_LIFETIME, 10]) expect(mineExplosionFrame(age)).toBeNull();
    expect(mineExplosionFrame(1.44)!.foam).toBeLessThan(.001);
  });
  it('clears old splashes on restart', () => {
    const game = new Narrows();
    game.splashes.push({ x: 0, z: 600, age: .2, size: 1 });
    game.reset();
    expect(game.splashes).toHaveLength(0);
  });
});
