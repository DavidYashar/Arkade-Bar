import { afterEach, describe, expect, it, vi } from 'vitest';

import { armouredHullHit, GUNBOAT_HP, GUNBOAT_SCORE, GUNBOAT_BRIDGE_LEAD } from '../src/games/rescue-boat/armouredGunboat';
import { Narrows, type Entity } from '../src/games/rescue-boat/narrows';
import { closestLaneX, riverAt, FIRST_BRIDGE_Z, BRIDGE_SPACING, RIVER_LENGTH, flightLanesAt } from '../src/games/rescue-boat/river';

afterEach(() => vi.restoreAllMocks());

describe('armoured gunboat entry faces', () => {
  const hull = { x: 0, z: 0, hullHeading: { x: 0, z: -1 } };
  it('blocks the bow rather than using the bullet endpoint', () => {
    expect(armouredHullHit({ x: 0, z: -100 }, { x: 0, z: 100 }, hull)?.face).toBe('bow');
  });
  it('accepts stern hits', () => {
    expect(armouredHullHit({ x: 0, z: 100 }, { x: 0, z: -100 }, hull)?.face).toBe('stern');
  });
  it.each([-1, 1])('accepts a side hit from side %s', (side) => {
    expect(armouredHullHit({ x: side * 100, z: 0 }, { x: -side * 100, z: 0 }, hull)?.face).toBe('side');
  });
  it('uses the hull heading while the boat turns sideways', () => {
    expect(armouredHullHit({ x: 0, z: -100 }, { x: 0, z: 100 }, { ...hull, hullHeading: { x: 1, z: 0 } })?.face).toBe('side');
  });
  it('rejects a shot outside the hull', () => {
    expect(armouredHullHit({ x: 60, z: -100 }, { x: 60, z: 100 }, hull)).toBeNull();
  });
  it('does not hit empty water beside the pointed bow', () => {
    expect(armouredHullHit({ x: 26, z: -65 }, { x: 26, z: -35 }, hull)).toBeNull();
  });
  it('protects both sloped bow plates', () => {
    for (const x of [-20, 20]) expect(armouredHullHit({ x, z: -100 }, { x, z: 0 }, hull)?.face).toBe('bow');
  });
  it('does not treat a round born inside the armour as a free weak-point hit', () => {
    expect(armouredHullHit({ x: 0, z: 0 }, { x: 0, z: 100 }, hull)?.face).toBe('bow');
  });
});

type Harness = {
  spawnZ: number; patrolZ: number; gunboatZ: number; cannonZ: number; bridgeZ: number; mineZ: number; heliTimer: number;
  shieldPlan: number[];
  spawn: (kind: Entity['kind'], ahead: number) => void;
  updateGunboat: (boat: Entity, dt: number) => void;
};
const idle = { left: false, right: false, fast: false, slow: false, fire: false };
function fixture() {
  vi.spyOn(Math, 'random').mockReturnValue(.5);
  const game = new Narrows(); game.reset();
  const internals = game as unknown as Harness;
  for (const key of ['spawnZ', 'patrolZ', 'gunboatZ', 'cannonZ', 'bridgeZ', 'mineZ', 'heliTimer'] as const) internals[key] = Infinity;
  // shield barrels are a separate economy and would otherwise appear in these counts
  internals.shieldPlan = [];
  game.z = 0; game.x = riverAt(0).center;
  const boat: Entity = { kind: 'gunboat', x: game.x, z: 600, hp: GUNBOAT_HP, vx: 0, vz: 0, wobble: 0, alive: true, fire: 0, hullHeading: { x: 0, z: -1 } };
  game.entities = [boat];
  return { game, boat, internals };
}

describe('armoured gunboat combat and patrol', () => {
  it('spawns a distinct armoured enemy', () => {
    const { game, internals } = fixture(); game.entities = [];
    internals.spawn('gunboat', 600);
    expect(game.entities).toHaveLength(1);
    expect(game.entities[0]).toMatchObject({ kind: 'gunboat', hp: 3, alive: true });
  });
  it('absorbs a swept front hit without losing armour or awarding a kill', () => {
    const { game, boat, internals } = fixture(); internals.updateGunboat = () => {};
    game.bullets = [{ x: boat.x, z: 500, vx: 0, vz: 5000, from: 'player' }];
    game.update(.05, idle);
    expect(boat.hp).toBe(3); expect(boat.armourFlash).toBeGreaterThan(0);
    expect(game.bullets).toHaveLength(0); expect(game.killEvents).toHaveLength(0);
    expect(game.score).toBeLessThan(1);
  });
  it.each([{ x: 1, z: 0 }, { x: 0, z: 1 }])('takes three side/stern hits and awards the high score once (%j)', (heading) => {
    const { game, boat, internals } = fixture(); internals.updateGunboat = () => {}; boat.hullHeading = heading;
    for (let i = 0; i < 3; i++) {
      game.bullets = [{ x: boat.x, z: boat.z - 100, vx: 0, vz: 5000, from: 'player' }];
      game.update(.05, idle); expect(boat.hp).toBe(2 - i);
    }
    expect(boat.alive).toBe(false); expect(game.entities).toHaveLength(0);
    expect(game.score).toBeGreaterThanOrEqual(GUNBOAT_SCORE); expect(game.score).toBeLessThan(GUNBOAT_SCORE + 1);
    expect(game.killEvents).toHaveLength(1);
    expect(game.booms).toHaveLength(1); expect(game.booms[0].kind).toBe('armour');
    expect(game.bursts).toHaveLength(0);
  });
  it('fires exactly two parallel shells at once, with one cannon sound event', () => {
    const { game, boat, internals } = fixture();
    internals.updateGunboat(boat, .01);
    expect(game.bullets).toHaveLength(2);
    const [a, b] = game.bullets;
    expect(a.vx).toBe(b.vx); expect(a.vz).toBe(b.vz);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(20);
    expect(game.shotEvents).toHaveLength(1); expect(game.shotEvents[0].who).toBe('cannon');
  });
  it('keeps the bow protected from a nearby mine blast', () => {
    const { game, boat, internals } = fixture(); internals.updateGunboat = () => {}; boat.z = 700;
    const mine: Entity = { kind: 'mine', x: boat.x, z: 600, hp: 1, vx: 0, vz: 0, wobble: 0, alive: true };
    game.entities.push(mine); game.bullets = [{ x: mine.x, z: 500, vx: 0, vz: 2000, from: 'player' }];
    game.update(.05, idle);
    expect(mine.alive).toBe(false); expect(boat.alive).toBe(true); expect(boat.hp).toBe(3);
    expect(boat.armourFlash).toBeGreaterThan(0);
  });
  it('preserves mine blast damage to an exposed side', () => {
    const { game, boat, internals } = fixture(); internals.updateGunboat = () => {};
    const mine: Entity = { kind: 'mine', x: boat.x - 90, z: 600, hp: 1, vx: 0, vz: 0, wobble: 0, alive: true };
    game.entities.push(mine); game.bullets = [{ x: mine.x, z: 500, vx: 0, vz: 2000, from: 'player' }];
    game.update(.05, idle);
    expect(mine.alive).toBe(false); expect(boat.alive).toBe(false);
    expect(game.score).toBeGreaterThanOrEqual(GUNBOAT_SCORE + 50);
    expect(game.booms).toHaveLength(1); expect(game.booms[0].kind).toBe('armour');
    expect(game.splashes).toHaveLength(1);
  });
  it('moves both ways while staying in water, with a normalized hull heading', () => {
    const { boat, internals } = fixture();
    boat.x = riverAt(600).center;
    let left = false, right = false;
    for (let i = 0; i < 1500; i++) {
      boat.wobble += 1 / 60; internals.updateGunboat(boat, 1 / 60);
      left ||= boat.vx < -10; right ||= boat.vx > 10;
      expect(closestLaneX(boat.z, boat.x)).toBeCloseTo(boat.x, 5);
      expect(Math.hypot(boat.hullHeading!.x, boat.hullHeading!.z)).toBeCloseTo(1);
    }
    expect(left && right).toBe(true);
  });
  it.each(Array.from({ length: Math.floor((99_000 - FIRST_BRIDGE_Z) / BRIDGE_SPACING) + 1 }, (_, i) => FIRST_BRIDGE_Z + i * BRIDGE_SPACING))('spawns exactly one guard in front of bridge %s', (bridge) => {
    const { game, internals } = fixture(); game.entities = [];
    game.z = bridge - 1499; game.x = riverAt(game.z).center;
    internals.bridgeZ = bridge; internals.gunboatZ = bridge - GUNBOAT_BRIDGE_LEAD;
    game.update(.001, idle);
    const guards = game.entities.filter(e => e.kind === 'gunboat');
    expect(guards).toHaveLength(1); expect(game.entities.filter(e => e.kind === 'bridge')).toHaveLength(1);
    expect(guards[0].guardZ).toBe(bridge - GUNBOAT_BRIDGE_LEAD);
    expect(Math.abs(guards[0].z - guards[0].guardZ!)).toBeLessThan(1);
    expect(internals.gunboatZ).toBe(bridge + BRIDGE_SPACING - GUNBOAT_BRIDGE_LEAD);
    for (let i = 0; i < 20; i++) game.update(.001, idle);
    expect(game.entities.filter(e => e.kind === 'gunboat')).toHaveLength(1);
  });
  it('has room for a large guard before every bridge on the generated route', () => {
    for (let bridge = FIRST_BRIDGE_Z; bridge < RIVER_LENGTH; bridge += BRIDGE_SPACING) {
      const lanes = flightLanesAt(bridge - GUNBOAT_BRIDGE_LEAD, 60);
      expect(lanes.some(lane => lane.right - lane.left >= 20)).toBe(true);
    }
  });
  it('keeps the guard patrolling its own bridge approach', () => {
    const { game, internals } = fixture(); game.entities = [];
    game.z = FIRST_BRIDGE_Z - 1500;
    internals.spawn('gunboat', 1500 - GUNBOAT_BRIDGE_LEAD);
    const guard = game.entities[0];
    let left = false, right = false;
    for (let i = 0; i < 1800; i++) {
      guard.wobble += 1 / 60; internals.updateGunboat(guard, 1 / 60);
      expect(Math.abs(guard.z - guard.guardZ!)).toBeLessThanOrEqual(45.01);
      expect(closestLaneX(guard.z, guard.x)).toBeCloseTo(guard.x, 5);
      left ||= guard.vx < -10; right ||= guard.vx > 10;
    }
    expect(left && right).toBe(true);
  });
  it('restores bridge guard scheduling when a new run starts', () => {
    const { game, internals } = fixture(); game.reset();
    expect(internals.gunboatZ).toBe(FIRST_BRIDGE_Z - GUNBOAT_BRIDGE_LEAD);
  });
});
