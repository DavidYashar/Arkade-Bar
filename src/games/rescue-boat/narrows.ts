/**
 * The Narrows: a canyon run. The plane holds a line between two rock walls, the
 * fuel gauge never stops falling, and every bridge ahead has to be shot open
 * before you reach it.
 *
 * Everything lives in world units along the canyon. z is distance flown, x is
 * across the river, and the picture is a tilted perspective projection of that
 * world onto a 720 x 1080 board.
 */

import { BRIDGE_SPACING, CRUISE, FIRST_BRIDGE_Z, MAX_THROTTLE, closestLaneX, flightLanesAt, riverAt } from './river';
import { paintGlow } from './glow';
import { drawGunboatExplosion, GUNBOAT_EXPLOSION_LIFETIME } from './gunboatExplosion';
import { drawMineExplosion, MINE_EXPLOSION_LIFETIME } from './mineExplosion';
import { drawRiver2d } from './river2d';
import { armouredHullHit, drawArmouredGunboat, GUNBOAT_HP, GUNBOAT_SCORE, GUNBOAT_BRIDGE_LEAD, GUNBOAT_CLEARANCE, GUNBOAT_BARREL_LENGTH, type Heading } from './armouredGunboat';
import type { CannonSprites, EnemySprites, VehicleSprite } from './boatView';
import { type RiverRow } from './riverbankView';

export { riverAt };

export type Phase = 'ready' | 'flying' | 'crashed' | 'over';

export type Controls = {
  left: boolean;
  right: boolean;
  fast: boolean;
  slow: boolean;
  fire: boolean;
};

export type Entity = {
  kind: 'tank' | 'bridge' | 'heli' | 'boat' | 'cannon' | 'gunboat' | 'mine' | 'shield';
  x: number;
  z: number;
  hp: number;
  vx: number;
  vz: number;
  wobble: number;
  alive: boolean;
  fire?: number;
  burstLeft?: number;
  flash?: number;
  cannonHeading?: { x: number; z: number };
  smoke?: number;
  side?: number;
  hullHeading?: Heading;
  armourFlash?: number;
  guardZ?: number;
};

export type Bullet = { x: number; z: number; vx: number; vz: number; from: 'player' | 'enemy'; height?: number; age?: number; prevZ?: number; prevX?: number };

export type Burst = { x: number; z: number; age: number; size: number };

const W = 720;
const H = 1080;
// Sat lower than this, the hull disappears under the fire pad and the stick when
// you ride the banks, so the anchor sits above both.
const PLAYER_Y = H * 0.775;
const DEPTH = 1500;
// The river reaches the top edge. A horizon band above it read as an empty strip
// on a phone, where the board is stretched taller than it is wide.
const HORIZON = 0;

export const BOARD = { w: W, h: H };
export const BOAT_SPRITE_SIZE = 80;

/**
 * The circle the end card paints, in board pixels. The screen is the only thing
 * the player can touch when a run ends, so its geometry is exported for the
 * handlers that turn a tap into a ride.
 */
export const RIDE_AGAIN = { x: W / 2, y: 648, radius: 96 } as const;

export function hitsRideAgain(x: number, y: number): boolean {
  return Math.hypot(x - RIDE_AGAIN.x, y - RIDE_AGAIN.y) <= RIDE_AGAIN.radius;
}
const HELICOPTER_DISPLAY_SCALE = 1.4;

/** The finish line, and the race distance it stands for: ten miles at cruise speed. */
const FINISH_Z = 99_000;
const RACE_MILES = 10;

/** Twenty in the magazine. Empty to full takes five seconds, so a round a quarter second. */
const AMMO_SIZE = 20;
const RELOAD_SECONDS = 5;
const AMMO_PER_SECOND = AMMO_SIZE / RELOAD_SECONDS;
const PATROL_SHOT_SPEED = 520;
const HELICOPTER_SHOT_SPEED = 610;
const CANNON_SHOT_SPEED = 360;
const CANNON_BARREL_REACH = 92;
const CANNON_BARREL_HEIGHT = 29;

const depthOf = (z: number, playerZ: number) => (z - playerZ) / DEPTH;
const scaleAt = (depth: number) => 1 / (1 + .95 * depth);
const screenY = (depth: number, height = 0) =>
  PLAYER_Y - ((PLAYER_Y - HORIZON) * 1.95 * depth + height) * scaleAt(depth);
const screenX = (x: number, centerAtPlayer: number, depth: number) =>
  W / 2 + (x - centerAtPlayer) * scaleAt(depth);

type Point = [number, number];

export type DrawPerf = { water: number; banks: number; islands: number; entities: number; hud: number; total: number };

function drawRiver(ctx: CanvasRenderingContext2D, distance: number, center: number, time: number,
  perf?: DrawPerf) {
  const rows: RiverRow[] = Array.from({ length: 107 }, (_, i) => {
    const depth = 1 - i * .011;
    const z = distance + depth * DEPTH;
    return { z, depth, river: riverAt(z) };
  });
  const project = (x: number, depth: number, height?: number): Point => [screenX(x, center, depth), screenY(depth, height)];
  const a = performance.now();
  drawRiver2d(ctx, distance, DEPTH, W, H, project, rows, time, (FINISH_Z - distance) / DEPTH - 0.02);
  const d = performance.now();
  if (perf) {
    perf.water = d - a;
    perf.banks = 0;
    perf.islands = 0;
  }
}

function spacedWidth(ctx: CanvasRenderingContext2D, text: string, spacing: number) {
  let width = 0;
  for (const character of text) width += ctx.measureText(character).width + spacing;
  return width - spacing;
}

/** Capital lettering with depth: the same word stacked dark, then lit on top.
 * `visible` types it on: only that many characters are drawn, anchored where the
 * finished word will sit, so the letters never slide as it types.
 */
function drawExtrudedCaps(
  ctx: CanvasRenderingContext2D, text: string, visible: number, centreX: number, y: number,
  size: number, face: string, depth: number, spacing: number,
) {
  ctx.save();
  ctx.font = `900 ${size}px ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const total = spacedWidth(ctx, text, spacing);
  const pass = (offsetY: number, colour: string) => {
    ctx.fillStyle = colour;
    let x = centreX - total / 2;
    let drawn = 0;
    for (const character of text) {
      if (drawn >= visible) break;
      const width = ctx.measureText(character).width;
      ctx.fillText(character, x + width / 2, y + offsetY);
      x += width + spacing;
      drawn += 1;
    }
  };

  for (let step = depth; step > 0; step -= 2) pass(step, step > depth * .5 ? '#5d0a0d' : '#8d1116');
  pass(-3, '#ff6b63');
  pass(0, face);
  ctx.restore();
}

export class Narrows {
  phase: Phase = 'ready';
  lives = 3;
  fuel = 100;
  /** A fraction of a round is loading, so the pips fill smoothly. */
  ammo = AMMO_SIZE;
  /** True when the run ended by reaching the finish line rather than by losing it. */
  reachedEnd = false;
  /** Where the last frame's drawing time went, for the on-phone perf readout. */
  perf: DrawPerf = { water: 0, banks: 0, islands: 0, entities: 0, hud: 0, total: 0 };
  score = 0;
  bridges = 0;
  z = 0;
  x = 360;
  speed = 1;
  bank = 0;
  runTime = 0;
  best = 0;
  fireCooldown = 0;
  /** Scene clock when the end card began, and the queued ride-again tap. */
  private endCardAt: number | null = null;
  private ridePressed = false;
  private pressedAt: number | null = null;
  private spawnZ = 900;
  private patrolZ = 1_250 + Math.random() * 700;
  private gunboatZ = FIRST_BRIDGE_Z - GUNBOAT_BRIDGE_LEAD;
  private bridgeZ = FIRST_BRIDGE_Z;
  private cannonZ = 4_200;
  private mineZ = 1_500;
  private shieldPlan: number[] = [];
  private firstShield = true;
  /** Seconds of shielding left, from a barrel the boat drove into. */
  shield = 0;
  private heliTimer = 6;
  private invuln = 0;
  private crashTimer = 0;
  explosion = { age: -1, x: 0, z: 0 };
  private shake = 0;
  entities: Entity[] = [];
  bullets: Bullet[] = [];
  shotEvents: Array<{ who: 'player' | 'cannon' | 'heli' | 'patrol'; x: number; z: number }> = [];
  killEvents: Array<{ kind: 'bridge' | 'craft' | 'mine' | 'gunboat'; x: number; z: number }> = [];
  bursts: Burst[] = [];
  booms: Array<{ x: number; z: number; age: number; size: number; kind?: 'armour' }> = [];
  splashes: Array<{ x: number; z: number; age: number; size: number }> = [];

  reset() {
    this.phase = 'flying';
    this.endCardAt = null;
    this.ridePressed = false;
    this.pressedAt = null;
    this.lives = 3;
    this.fuel = 100;
    this.ammo = AMMO_SIZE;
    this.reachedEnd = false;
    this.finishedAt = -1;
    this.score = 0;
    this.bridges = 0;
    this.z = 0;
    this.x = 360;
    this.speed = 1;
    this.bank = 0;
    this.runTime = 0;
    this.fireCooldown = 0;
    this.spawnZ = 900;
    this.patrolZ = 1_250 + Math.random() * 700;
    this.gunboatZ = FIRST_BRIDGE_Z - GUNBOAT_BRIDGE_LEAD;
    this.bridgeZ = FIRST_BRIDGE_Z;
    this.cannonZ = 4_200;
    this.mineZ = 1_500;
    this.shield = 0;
    this.firstShield = true;
    this.shieldPlan = [700];
    for (let mile = 1; mile <= 9; mile += 1) {
      const base = mile * (FINISH_Z / RACE_MILES);
      const span = FINISH_Z / RACE_MILES;
      for (let n = 1; n <= 6; n += 1) this.shieldPlan.push(base + span * (n / 7));
    }
    this.heliTimer = 6;
    this.invuln = 1.2;
    this.crashTimer = 0;
    this.explosion = { age: -1, x: 0, z: 0 };
    this.shake = 0;
    this.entities = [];
    this.bullets = [];
    this.shotEvents = [];
    this.killEvents = [];
    this.bursts = [];
    this.booms = [];
    this.splashes = [];
  }

  private spawn(kind: Entity['kind'], ahead: number) {
    const z = this.z + ahead;
    const { center, half } = riverAt(z);
    if (kind === 'gunboat') {
      const lanes = flightLanesAt(z, GUNBOAT_CLEARANCE).filter((lane) => lane.right - lane.left >= 20);
      if (!lanes.length) return;
      const lane = lanes[Math.floor(Math.random() * lanes.length)]!;
      this.entities.push({
        kind, z, x: (lane.left + lane.right) / 2, hp: GUNBOAT_HP, vx: 0, vz: -24,
        wobble: Math.random() * 6, alive: true, fire: 1.2, flash: 0, armourFlash: 0,
        hullHeading: { x: 0, z: -1 }, guardZ: z,
      });
      return;
    }
    if (kind === 'tank') {
      this.entities.push({
        kind, z, x: this.waterSpawnX(z, .9), hp: 1, vx: 0, vz: 0, wobble: Math.random() * 6, alive: true,
      });
      return;
    }
    if (kind === 'shield') {
      this.entities.push({
        kind, z, x: this.waterSpawnX(z, .74), hp: 1, vx: 0, vz: 0,
        wobble: Math.random() * 6, alive: true,
      });
      return;
    }
    if (kind === 'mine') {
      this.entities.push({
        kind, z, x: this.waterSpawnX(z, .9), hp: 1, vx: 0, vz: 0,
        wobble: Math.random() * 6, alive: true,
      });
      return;
    }
    if (kind === 'bridge') {
      this.entities.push({ kind, z, x: center, hp: kind === 'bridge' ? 10 : 3, vx: 0, vz: 0, wobble: 0, alive: true });
      return;
    }
    if (kind === 'cannon') {
      const side = Math.random() > .5 ? 1 : -1;
      this.entities.push({
        kind, z, x: center + side * (half + 58), hp: 2, vx: 0, vz: 0,
        wobble: 0, alive: true, fire: 1 + Math.random(), flash: 0, smoke: 0, side,
      });
      return;
    }
    if (kind === 'heli') {
      const fromLeft = Math.random() > 0.5;
      this.entities.push({
        kind,
        z,
        x: fromLeft ? center - half + 8 : center + half - 8,
        hp: 1,
        vx: (fromLeft ? 1 : -1) * (120 + Math.random() * 80),
        vz: 0,
        wobble: Math.random() * 6,
        alive: true,
        fire: .55 + Math.random() * .65,
      });
      return;
    }
    this.entities.push({
      kind: 'boat', z, x: this.waterSpawnX(z, .88), hp: 1, vx: 0, vz: -(45 + Math.random() * 45),
      wobble: Math.random() * 6, alive: true, fire: .50 + Math.random() * .65, flash: 0,
    });
  }

  private waterSpawnX(z: number, spread: number) {
    const lanes = flightLanesAt(z, 14);
    if (lanes.length === 1) {
      const { center, half } = riverAt(z);
      return center + (Math.random() - .5) * half * spread;
    }
    const lane = lanes[Math.floor(Math.random() * lanes.length)]!;
    return (lane.left + lane.right) / 2 + (Math.random() - .5) * (lane.right - lane.left) * spread;
  }

  private updatePatrol(boat: Entity, dt: number) {
    boat.z += boat.vz * dt;
    boat.x = closestLaneX(boat.z, boat.x + Math.sin(boat.wobble * .9) * 26 * dt);
    boat.flash = Math.max(0, (boat.flash ?? 0) - dt);
    const ahead = boat.z - this.z;
    if (ahead < 100 || ahead > 1_250) return;
    boat.fire = (boat.fire ?? 1) - dt;
    if (boat.fire > 0) return;

    boat.fire = 1.15 + Math.random() * .9;
    boat.flash = .13;
    this.fireAtPlayer(boat.x, boat.z - 24, PATROL_SHOT_SPEED, 'patrol');
  }

  private updateHelicopter(heli: Entity, dt: number) {
    heli.x += heli.vx * dt;
    heli.flash = Math.max(0, (heli.flash ?? 0) - dt);
    const ahead = heli.z - this.z;
    const river = riverAt(heli.z);
    if (ahead < 115 || ahead > 1_200 || Math.abs(heli.x - river.center) > river.half + 28) return;
    heli.fire = (heli.fire ?? .6) - dt;
    if (heli.fire > 0) return;

    const remaining = (heli.burstLeft ?? 3) - 1;
    heli.burstLeft = remaining > 0 ? remaining : 3;
    heli.fire = remaining > 0 ? .15 : 1.55;
    heli.flash = .08;
    this.fireAtPlayer(heli.x + Math.sign(heli.vx) * 22, heli.z - 10, HELICOPTER_SHOT_SPEED, 'heli');
  }

  private updateGunboat(boat: Entity, dt: number) {
    const beforeX = boat.x;
    const beforeZ = boat.z;
    const drift = boat.guardZ === undefined ? -24 + 36 * Math.sin(boat.wobble * .6)
      : Math.max(-40, Math.min(40, (boat.guardZ + Math.sin(boat.wobble * .6) * 45 - boat.z) * 2));
    let nextZ = boat.z + drift * dt;
    let lanes = flightLanesAt(nextZ, GUNBOAT_CLEARANCE).filter((lane) => lane.right - lane.left >= 20);
    // A large hull waits outside a narrow island passage instead of crossing land.
    if (!lanes.length) {
      nextZ = boat.z;
      lanes = flightLanesAt(nextZ, GUNBOAT_CLEARANCE).filter((lane) => lane.right - lane.left >= 20);
    }
    if (!lanes.length) return;
    const distance = (lane: { left: number; right: number }) => Math.abs(Math.min(lane.right, Math.max(lane.left, boat.x)) - boat.x);
    const lane = lanes.reduce((best, candidate) => distance(candidate) < distance(best) ? candidate : best);
    boat.z = nextZ;
    const target = (lane.left + lane.right) / 2 + Math.sin(boat.wobble * .8) * (lane.right - lane.left) * .40;
    boat.x = Math.min(lane.right, Math.max(lane.left, boat.x + Math.max(-120 * dt, Math.min(120 * dt, target - boat.x))));
    boat.vx = dt > 0 ? (boat.x - beforeX) / dt : 0;
    boat.vz = dt > 0 ? (boat.z - beforeZ) / dt : 0;
    const speed = Math.hypot(boat.vx, boat.vz);
    if (speed > 1) {
      const old = boat.hullHeading ?? { x: 0, z: -1 };
      const blend = Math.min(1, dt * 4);
      const hx = old.x + (boat.vx / speed - old.x) * blend;
      const hz = old.z + (boat.vz / speed - old.z) * blend;
      const length = Math.hypot(hx, hz);
      if (length > .001) boat.hullHeading = { x: hx / length, z: hz / length };
    }
    boat.flash = Math.max(0, (boat.flash ?? 0) - dt);
    boat.armourFlash = Math.max(0, (boat.armourFlash ?? 0) - dt);
    if (!boat.flash) boat.cannonHeading = undefined;
    const ahead = boat.z - this.z;
    if (ahead < 140 || ahead > 1_250) return;
    boat.fire = (boat.fire ?? 1.2) - dt;
    if (boat.fire > 0) return;
    boat.fire = 1.9 + Math.random() * .7;
    boat.flash = .16;
    const gun = this.gunboatGun(boat);
    boat.cannonHeading = gun.heading;
    // Both shells leave together as a parallel pair from the two barrels.
    for (const side of [-1, 1]) {
      this.bullets.push({
        x: boat.x + gun.heading.x * GUNBOAT_BARREL_LENGTH - gun.heading.z * side * 10,
        z: boat.z + gun.heading.z * GUNBOAT_BARREL_LENGTH + gun.heading.x * side * 10,
        vx: gun.vx, vz: gun.vz, from: 'enemy',
      });
    }
    this.shotEvents.push({ who: 'cannon', x: boat.x, z: boat.z });
  }

  private gunboatGun(boat: Entity) {
    const vz = -480;
    const crossingTime = Math.max(.15, (boat.z - this.z) / (480 + CRUISE * this.speed));
    const vx = (this.x - boat.x) / crossingTime;
    const length = Math.hypot(vx, vz);
    return { vx, vz, heading: { x: vx / length, z: vz / length } };
  }

  private fireAtPlayer(x: number, z: number, speed: number, who: 'heli' | 'patrol') {
    const crossingTime = (z - this.z) / (speed + CRUISE * this.speed);
    this.bullets.push({ x, z, vx: (this.x - x) / crossingTime, vz: -speed, from: 'enemy' });
    this.shotEvents.push({ who, x, z });
  }

  /**
   * How many more patrols and choppers the back half of the river throws at you:
   * 1.5 from eight miles out, 2 from four miles out.
   */
  private get pressure(): number {
    const miles = this.milesLeft;
    if (miles <= 4) return 2;
    if (miles <= 8) return 1.5;
    return 1;
  }

  /** Miles still to the finish line, for the HUD. */
  get milesLeft(): number {
    return Math.max(0, (FINISH_Z - this.z) / (FINISH_Z / RACE_MILES));
  }

  /** Points earned, awarded the moment a run ends. */
  finish() {
    this.phase = 'over';
    this.best = Math.max(this.best, Math.round(this.score));
    this.finishedAt = this.runTime;
  }

  /** Seconds since the boat reached dry land, for the win banner. */
  finishedAt = -1;

  private crash(reason: 'bank' | 'hit' | 'fuel') {
    if (this.invuln > 0 || this.phase !== 'flying') return;
    this.lives -= 1;
    this.shake = 1;
    this.bursts.push({ x: this.x, z: this.z, age: 0, size: reason === 'fuel' ? 66 : 52 });
    this.phase = 'crashed';
    this.crashTimer = 1.1;
    if (this.lives <= 0) {
      this.explosion = { age: 0, x: this.x, z: this.z };
      this.finish();
    }
  }

  update(dt: number, keys: Controls) {
    this.shake = Math.max(0, this.shake - dt * 2.2);
    if (this.explosion.age >= 0 && this.explosion.age < 1.6) this.explosion.age += dt;
    for (const burst of this.bursts) burst.age += dt;
    for (const boom of this.booms) boom.age += dt;
    this.booms = this.booms.filter((boom) => boom.age < (boom.kind === 'armour' ? GUNBOAT_EXPLOSION_LIFETIME : 1.6));
    for (const splash of this.splashes) splash.age += dt;
    this.splashes = this.splashes.filter((splash) => splash.age < MINE_EXPLOSION_LIFETIME);

    if (this.phase === 'crashed') {
      this.crashTimer -= dt;
      if (this.crashTimer <= 0 && this.lives > 0) {
        this.phase = 'flying';
        this.speed = 1;
        this.fuel = Math.max(this.fuel, 42);
        this.invuln = 1.6;
        const { center } = riverAt(this.z);
        this.x = closestLaneX(this.z, center);
      }
      return;
    }
    if (this.phase !== 'flying') return;

    this.runTime += dt;
    if (this.z >= FINISH_Z - 34) {
      // the beach is the wall: stop at the sand, not on the far side of it
      this.z = FINISH_Z - 34;
      this.speed = 0;
      this.reachedEnd = true;
      this.finish();
      return;
    }

    // throttle and stick
    if (keys.fast) this.speed = Math.min(MAX_THROTTLE, this.speed + dt * 0.9);
    else if (keys.slow) this.speed = Math.max(0.55, this.speed - dt * 0.9);
    else this.speed += (1 - this.speed) * dt * 1.4;

    const dz = CRUISE * this.speed * dt;
    const wasZ = this.z;
    this.z += dz;

    const steer = 300 * (0.55 + this.speed * 0.45) * dt;
    if (keys.left) this.x -= steer;
    if (keys.right) this.x += steer;
    const wantBank = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    this.bank += (wantBank - this.bank) * Math.min(1, dt * 7);

    const legalX = closestLaneX(this.z, this.x);
    if (this.x !== legalX) {
      this.x = legalX;
      // The bank is a wall, not a hazard: it costs speed and a shake, never a life.
      this.speed = Math.max(0.55, this.speed * 0.5);
      this.shake = Math.max(this.shake, 0.55);
    }

    // fuel: it falls with time, faster the harder you push
    this.fuel -= 2 * (1.05 + this.speed * 0.55) * dt;
    if (this.fuel <= 0) {
      this.fuel = 0;
      this.crash('fuel');
    }
    this.invuln = Math.max(0, this.invuln - dt);
    this.shield = Math.max(0, this.shield - dt);

    // firing
    // the magazine refills as it goes: four rounds a second, so a full one takes five
    if (this.ammo < AMMO_SIZE) this.ammo = Math.min(AMMO_SIZE, this.ammo + dt * AMMO_PER_SECOND);
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (keys.fire && this.fireCooldown <= 0 && this.ammo >= 1) {
      this.fireCooldown = 0.13;
      this.ammo -= 1;
      this.bullets.push({ x: this.x, z: this.z + 30, vx: 0, vz: 1200, from: 'player' });
      this.shotEvents.push({ who: 'player', x: this.x, z: this.z });
    }

    for (const bullet of this.bullets) {
      bullet.prevX = bullet.x;
      bullet.prevZ = bullet.z;
      bullet.z += bullet.vz * dt;
      bullet.x += bullet.vx * dt;
      if (bullet.age !== undefined) bullet.age += dt;
    }
    this.bullets = this.bullets.filter((b) => Math.abs(b.z - this.z) < 1900);

    // spawning: tanks to feed you, enemies to spend the fuel on
    if (this.z + DEPTH > this.spawnZ) {
      const roll = Math.random();
      const pressure = this.pressure;
      if (roll < .55) this.spawn('tank', this.spawnZ - this.z);
      else if (roll < Math.min(1, .55 + .225 * pressure)) this.spawn('heli', this.spawnZ - this.z);
      this.spawnZ += 780 + Math.random() * 520;
    }
    if (this.z + DEPTH > this.patrolZ) {
      this.spawn('boat', DEPTH);
      this.patrolZ = this.z + DEPTH + (1_550 + Math.random() * 1_850) / this.pressure;
    }
    if (this.z + DEPTH > this.gunboatZ) {
      // Exactly one guard per bridge, on its downstream approach. Island placement
      // reserves this bridge corridor, so a large hull always has room to spawn.
      this.spawn('gunboat', this.gunboatZ - this.z);
      this.gunboatZ += BRIDGE_SPACING;
    }
    if (this.z + DEPTH > this.bridgeZ) {
      this.spawn('bridge', this.bridgeZ - this.z);
      this.bridgeZ += BRIDGE_SPACING;
    }
    while (this.shieldPlan.length && this.z + DEPTH > this.shieldPlan[0]!) {
      const at = this.shieldPlan.shift()!;
      this.spawn('shield', at - this.z);
      // the opening barrel sits in your lane, so the first one is collected, not missed
      if (this.firstShield) {
        const barrel = this.entities[this.entities.length - 1]!;
        barrel.x = this.x;
        this.firstShield = false;
      }
    }
    if (this.z + DEPTH > this.mineZ) {
      const count = Math.random() < .28 ? 2 : 1;
      for (let i = 0; i < count; i += 1) this.spawn('mine', this.mineZ - this.z + i * 90);
      this.mineZ += 620 + Math.random() * 980;
    }
    if (this.z + DEPTH > this.cannonZ) {
      this.spawn('cannon', this.cannonZ - this.z);
      this.cannonZ += 1_000 + Math.random() * 900;
    }
    this.heliTimer -= dt;
    if (this.heliTimer <= 0) {
      this.heliTimer = (5.5 + Math.random() * 5) / this.pressure;
      this.spawn('heli', 1400);
    }

    // entity behaviour
    for (const e of this.entities) {
      if (!e.alive) continue;
      e.wobble += dt;
      if (e.kind === 'heli') this.updateHelicopter(e, dt);
      if (e.kind === 'boat') this.updatePatrol(e, dt);
      if (e.kind === 'gunboat') this.updateGunboat(e, dt);

      if (e.kind === 'cannon') {
        e.flash = Math.max(0, (e.flash ?? 0) - dt);
        e.smoke = Math.max(0, (e.smoke ?? 0) - dt);
        if (e.smoke === 0) e.cannonHeading = undefined;
        const ahead = e.z - this.z;
        if (ahead < 1_500 && ahead > -60) {
          e.fire = (e.fire ?? 2) - dt;
          if (e.fire <= 0) {
            e.fire = 2;
            const gun = this.cannonGun(e);
            e.cannonHeading = gun.heading;
            e.flash = .22;
            e.smoke = .75;
            this.bullets.push({
              x: gun.x, z: gun.z, height: gun.height, age: 0,
              vx: gun.heading.x * CANNON_SHOT_SPEED, vz: gun.heading.z * CANNON_SHOT_SPEED,
              from: 'enemy',
            });
            this.shotEvents.push({ who: 'cannon', x: gun.x, z: gun.z });
          }
        }
      }

      // A bridge spans the whole river, so an intact one is hit anywhere across it, and
      // the crossing is measured against where the boat was last frame so a fast pass
      // cannot slip through between frames.
      const atBridge = e.kind === 'bridge'
        && (Math.abs(e.z - this.z) < 34 || (wasZ - e.z) * (this.z - e.z) <= 0);
      const atCraft = e.kind === 'gunboat'
        ? armouredHullHit({ x: this.x, z: this.z }, { x: this.x, z: this.z }, e) !== null
        : Math.abs(e.z - this.z) < 34 && Math.abs(e.x - this.x) < 30;
      if ((atBridge || atCraft) && this.invuln <= 0) {
        if (e.kind === 'tank') {
          e.alive = false;
          this.fuel = Math.min(100, this.fuel + 30);
          this.score += 25;
          this.bursts.push({ x: e.x, z: e.z, age: 0, size: 26 });
        } else if (e.kind === 'bridge') {
          this.crash('hit');
        } else if (e.kind === 'shield') {
          e.alive = false;
          this.shield = 5;
          this.bursts.push({ x: e.x, z: e.z, age: 0, size: 34 });
        } else if (e.kind === 'mine') {
          e.alive = false;
          this.splashes.push({ x: e.x, z: e.z, age: 0, size: 1.2 });
          this.killEvents.push({ kind: 'mine', x: e.x, z: e.z });
          this.crash('hit');
        } else {
          e.alive = false;
          if (e.kind !== 'gunboat') this.bursts.push({ x: e.x, z: e.z, age: 0, size: 44 });
          if (e.kind === 'gunboat') {
            this.killEvents.push({ kind: 'gunboat', x: e.x, z: e.z });
            this.booms.push({ x: e.x, z: e.z, age: 0, size: 1, kind: 'armour' });
          }
          this.crash('hit');
        }
      }
    }

    for (const bullet of this.bullets) {
      if (bullet.from !== 'player') continue;
      for (const e of this.entities) {
        if (!e.alive || e.kind === 'tank') continue;
        // A bridge is a wall across the river, not a post in the middle of it: it
        // catches a round anywhere along its span, and a fast round is checked
        // against the whole distance it covered this frame so it cannot tunnel.
        const across = e.kind === 'bridge' ? 380 : 34;
        const crossed = e.kind === 'bridge' && bullet.prevZ !== undefined && (bullet.prevZ - e.z) * (bullet.z - e.z) <= 0;
        const hullHit = e.kind === 'gunboat' ? armouredHullHit(
          { x: bullet.prevX ?? bullet.x, z: bullet.prevZ ?? bullet.z }, bullet, e) : null;
        if (e.kind === 'gunboat' ? hullHit !== null : (crossed || Math.abs(e.z - bullet.z) < 40) && Math.abs(e.x - bullet.x) < across) {
          bullet.z = -99999;
          if (hullHit?.face === 'bow') {
            e.armourFlash = .18;
            break;
          }
          e.hp -= 1;
          if (e.hp <= 0) {
            e.alive = false;
            if (e.kind !== 'mine' && e.kind !== 'gunboat') {
              this.bursts.push({ x: e.x, z: e.z, age: 0, size: e.kind === 'bridge' ? 80 : 40 });
            }
            if (e.kind === 'mine') {
              this.score += 50;
              this.killEvents.push({ kind: 'mine', x: e.x, z: e.z });
              this.splashes.push({ x: e.x, z: e.z, age: 0, size: 1.15 });
              // the blast clears whatever was floating beside it
              for (const other of this.entities) {
                if (!other.alive || other.kind === 'tank' || other.kind === 'bridge' || other.kind === 'cannon') continue;
                if (Math.abs(other.z - e.z) < 150 && Math.abs(other.x - e.x) < 120) {
                  if (other.kind === 'gunboat' && armouredHullHit(e, other, other)?.face === 'bow') {
                    other.armourFlash = .18;
                    continue;
                  }
                  other.alive = false;
                  this.score += other.kind === 'gunboat' ? GUNBOAT_SCORE : other.kind === 'mine' ? 25 : 50;
                  this.killEvents.push({ kind: other.kind === 'gunboat' ? 'gunboat' : other.kind === 'mine' ? 'mine' : 'craft', x: other.x, z: other.z });
                  if (other.kind === 'gunboat') {
                    this.booms.push({ x: other.x, z: other.z, age: 0, size: 1, kind: 'armour' });
                  } else this.splashes.push({ x: other.x, z: other.z, age: 0, size: other.kind === 'mine' ? 1 : .9 });
                }
              }
            } else if (e.kind === 'bridge') {
              this.bridges += 1;
              this.score += 250;
              this.killEvents.push({ kind: 'bridge', x: e.x, z: e.z });
              this.booms.push({ x: e.x, z: e.z, age: 0, size: 1.9 });
            } else {
              if (e.kind === 'gunboat') this.score += GUNBOAT_SCORE;
              else if (e.kind === 'cannon') this.score += 150;
              else this.score += 100;
              this.killEvents.push({ kind: e.kind === 'gunboat' ? 'gunboat' : 'craft', x: e.x, z: e.z });
              this.booms.push({ x: e.x, z: e.z, age: 0, size: 1, kind: e.kind === 'gunboat' ? 'armour' : undefined });
            }
          }
          break;
        }
      }
    }

    for (const bullet of this.bullets) {
      if (bullet.from !== 'enemy') continue;
      if (Math.abs(bullet.z - this.z) < 30 && Math.abs(bullet.x - this.x) < 28) {
        if (this.shield > 0) {
          // the shield takes it
          bullet.z = -99999;
          this.bursts.push({ x: this.x, z: this.z, age: 0, size: 22 });
        } else if (this.invuln <= 0) {
          bullet.z = -99999;
          this.bursts.push({ x: this.x, z: this.z, age: 0, size: 40 });
          this.crash('hit');
        }
      }
    }

    this.entities = this.entities.filter((e) => e.alive && e.z > this.z - 300);
    this.bullets = this.bullets.filter((b) => b.z > -1000 && b.z < this.z + 2200);

    this.score += dz * 0.012;
  }

  /** Shared by the barrel sprite, muzzle effects, and spawned shell. */
  cannonGun(e: Entity) {
    const dx = this.x - e.x;
    const flight = Math.max(.4, (e.z - this.z) / CANNON_SHOT_SPEED);
    const dz = this.z + CRUISE * this.speed * flight - e.z;
    const length = Math.hypot(dx, dz);
    const heading = e.cannonHeading ?? (length > 0 ? { x: dx / length, z: dz / length } : { x: -(e.side ?? 1), z: 0 });
    return {
      x: e.x + heading.x * CANNON_BARREL_REACH,
      z: e.z + heading.z * CANNON_BARREL_REACH,
      height: CANNON_BARREL_HEIGHT,
      heading,
    };
  }

  /** Screen position of the boat, for the 3d model drawn over the canyon. */
  playerScreen() {
    const here = riverAt(this.z);
    return { x: screenX(this.x, here.center, 0), y: PLAYER_Y };
  }

  /**
   * The end card, painted into the board rather than laid over it: on the
   * cabinet this is the glass itself showing the result, and on a phone it is
   * the page canvas, so it is one surface either way.
   *
   * It types itself on: a beat for the hull to come apart, the word revealed a
   * letter at a time, then the circle rising underneath it. Tapping the circle
   * holds it pressed for a beat before the next run starts.
   */
  private drawEndCard(ctx: CanvasRenderingContext2D, time: number) {
    if (this.endCardAt === null) this.endCardAt = time;
    const age = time - this.endCardAt;

    const BEAT = 0.85;
    if (age < BEAT) return;

    const card = 'GAME OVER';
    const perLetter = 0.085;
    const shown = Math.min(card.length, Math.max(0, Math.floor((age - BEAT) / perLetter)));

    let press = 0;
    if (this.ridePressed) {
      if (this.pressedAt === null) this.pressedAt = time;
      const pressAge = time - this.pressedAt;
      if (pressAge >= 0.24) {
        this.reset();
        return;
      }
      press = Math.min(1, pressAge / 0.08);
    }

    const dim = Math.min(1, (age - BEAT) / 0.45) * 0.62;
    ctx.save();
    ctx.fillStyle = `rgba(4, 10, 12, ${dim.toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);

    drawExtrudedCaps(ctx, card, shown, W / 2, H * 0.34, 104, '#e8232c', 16, 5);

    // the circle arrives once the word has finished typing
    const typedAt = BEAT + card.length * perLetter;
    const appear = Math.min(1, Math.max(0, (age - typedAt - 0.08) / 0.40));
    if (appear > 0) {
      const ease = 1 - (1 - appear) ** 3;
      const scale = ease * (1 - 0.12 * press);
      const button = RIDE_AGAIN;
      ctx.globalAlpha = ease;

      const halo = ctx.createRadialGradient(
        button.x, button.y, button.radius * .3, button.x, button.y, button.radius * 1.6,
      );
      halo.addColorStop(0, 'rgba(232, 50, 44, 0.34)');
      halo.addColorStop(1, 'rgba(232, 50, 44, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(button.x, button.y, button.radius * 1.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      // pressed: the circle sinks and shrinks a touch, like a real button
      ctx.translate(button.x, button.y + press * 6);
      ctx.scale(scale, scale);

      ctx.fillStyle = '#6d1712';
      ctx.beginPath();
      ctx.arc(0, press > 0 ? 2 : 9, button.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = press > .5 ? '#a92a21' : '#c8362b';
      ctx.beginPath();
      ctx.arc(0, 0, button.radius, 0, Math.PI * 2);
      ctx.fill();
      const gloss = ctx.createLinearGradient(0, -button.radius, 0, button.radius);
      gloss.addColorStop(0, `rgba(255, 255, 255, ${0.30 - press * 0.16})`);
      gloss.addColorStop(.55, 'rgba(255, 255, 255, 0.05)');
      gloss.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
      ctx.fillStyle = gloss;
      ctx.beginPath();
      ctx.arc(0, 0, button.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 226, 200, 0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, button.radius - 2, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#fff4ee';
      ctx.font = 'bold 30px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('RIDE AGAIN', 0, 0);
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  /** Tapped the circle on the glass. The card plays the press, then restarts. */
  pressRideAgain() {
    if (this.phase !== 'over' || this.ridePressed) return;
    this.ridePressed = true;
  }

  /** Draws the whole machine: canyon, river, boat wash, gauges. */
  draw(ctx: CanvasRenderingContext2D, enemies?: EnemySprites, time = this.runTime) {
    const frameStart = performance.now();
    const here = riverAt(this.z);
    ctx.save();
    if (this.shake > 0) {
      ctx.translate(Math.sin(this.shake * 61) * 6 * this.shake, Math.cos(this.shake * 47) * 5 * this.shake);
    }

    drawRiver(ctx, this.z, here.center, time, this.perf);
    const entitiesStart = performance.now();

    // entities, far ones first
    const sorted = [...this.entities].sort((a, b) => b.z - a.z);
    for (const e of sorted) {
      const d = depthOf(e.z, this.z);
      if (d < -0.06 || d > 1.02) continue;
      const y = screenY(d);
      const x = screenX(e.x, here.center, d);
      const s = scaleAt(d);
      if (e.kind === 'tank') this.drawTank(ctx, x, y, s);
      else if (e.kind === 'shield') this.drawShieldBarrel(ctx, x, y, s, time, e.wobble);
      else if (e.kind === 'mine') this.drawMine(ctx, x, y, s, time, e.wobble);
      else if (e.kind === 'heli') {
        const facing = e.vx < 0 ? 0 : 1;
        const shadow = enemies?.helicopterShadow?.[facing];
        const scale = s * HELICOPTER_DISPLAY_SCALE;
        if (shadow) {
          const size = 128 * scale;
          ctx.save();
          ctx.globalAlpha = .34;
          ctx.drawImage(shadow.canvas, x + 26 * scale - size / 2, y + 40 * scale - size / 2, size, size);
          ctx.restore();
        }
        const frames = enemies?.helicopter?.[facing];
        const sprite = frames && frames[Math.floor(e.wobble * 25) % frames.length];
        if (sprite) this.drawVehicle(ctx, sprite, e, x, y, scale);
        else this.drawHeli(ctx, x, y, scale, e.wobble);
      }
      else if (e.kind === 'cannon') this.drawCannon(ctx, e, enemies?.cannon, here.center, x, d, enemies?.cannonShadow);
      else if (e.kind === 'bridge') this.drawBridge(ctx, e, x, y, s, d, enemies?.bridge ?? null);
      else if (e.kind === 'gunboat') {
        const heading = e.hullHeading ?? { x: 0, z: -1 };
        const gun = e.cannonHeading ?? this.gunboatGun(e).heading;
        const angle = (direction: Heading) => {
          const depth = depthOf(e.z + direction.z * 30, this.z);
          return Math.atan2(-(screenX(e.x + direction.x * 30, here.center, depth) - x), screenY(depth) - y);
        };
        drawArmouredGunboat(ctx, x, y, s, angle(heading), angle(gun), e);
      }
      else if (enemies?.patrol) this.drawVehicle(ctx, enemies.patrol, e, x, y, s);
      else this.drawBoat(ctx, x, y, s);
    }

    for (const bullet of this.bullets) {
      const d = depthOf(bullet.z, this.z);
      if (d < -0.04 || d > 1.02) continue;
      const y = screenY(d, bullet.height);
      const x = screenX(bullet.x, here.center, d);
      if (bullet.from === 'player') {
        ctx.fillStyle = '#ffe9a3';
        ctx.fillRect(x - 1.5, y - 8, 3, 12);
      } else {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 150, 80, .45)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        if (bullet.age === undefined) {
          ctx.lineTo(x - bullet.vx * .03, y - bullet.vz * .03);
        } else {
          const trailTime = Math.min(.03, bullet.age);
          const trailDepth = depthOf(bullet.z - bullet.vz * trailTime, this.z);
          ctx.lineTo(screenX(bullet.x - bullet.vx * trailTime, here.center, trailDepth), screenY(trailDepth, bullet.height));
        }
        ctx.stroke();
        paintGlow(ctx, x, y, 18, 'bullet');
        ctx.fillStyle = '#ffd9a8';
        ctx.beginPath();
        ctx.arc(x, y, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff4d8';
        ctx.beginPath();
        ctx.arc(x - 1, y - 1, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    this.drawProtectionRing(ctx, here);
    this.drawBursts(ctx, here);
    this.drawBooms(ctx, here);
    this.drawSplashes(ctx, here);
    this.drawExplosion(ctx, here);

    this.perf.entities = performance.now() - entitiesStart;

    // gauges
    const hudStart = performance.now();
    if (this.reachedEnd) {
      const since = this.finishedAt >= 0 ? Math.max(0, this.runTime - this.finishedAt) : 1;
      const pop = Math.min(1, since / 0.35);
      const scale = 0.85 + 0.15 * (1 - (1 - pop) ** 3);
      ctx.save();
      ctx.translate(W / 2, H * 0.42);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.font = '900 46px system-ui, sans-serif';
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(6, 30, 16, 0.85)';
      ctx.strokeText('YOU WON!!', 0, 0);
      ctx.fillStyle = '#5ee08a';
      ctx.fillText('YOU WON!!', 0, 0);
      ctx.restore();
    }
    this.drawGauges(ctx);
    ctx.restore();
    this.perf.hud = performance.now() - hudStart;
    this.perf.total = performance.now() - frameStart;

    // the end card goes last, over everything, and outside the shake transform
    if (this.phase === 'over') this.drawEndCard(ctx, time);
  }

  /** Fireballs where a bridge, chopper, patrol or cannon came apart. */
  private drawBooms(ctx: CanvasRenderingContext2D, here: { center: number }) {
    for (const boom of this.booms) {
      const depth = depthOf(boom.z, this.z);
      if (depth < -0.05 || depth > 1.02) continue;
      if (boom.kind === 'armour') {
        drawGunboatExplosion(ctx, screenX(boom.x, here.center, depth), screenY(depth), scaleAt(depth) * boom.size, boom.age);
        continue;
      }
      const t = Math.min(1, boom.age / 1.4);
      const ease = 1 - (1 - t) ** 3;
      const scale = scaleAt(depth) * boom.size;
      const x = screenX(boom.x, here.center, depth);
      const y = screenY(depth);

      ctx.save();
      const radius = (24 + ease * 120) * scale;
      const heat = Math.max(0, 1 - t * .9);
      paintGlow(ctx, x, y, radius, 'fire', heat);

      ctx.strokeStyle = `rgba(255, 224, 170, ${.5 * (1 - t)})`;
      ctx.lineWidth = 1 + 3 * (1 - t);
      ctx.beginPath();
      ctx.arc(x, y, (18 + ease * 170) * scale, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < 12; i += 1) {
        const angle = i * 2.399 + boom.x * .01;
        const reach = (20 + ease * (110 + 70 * Math.abs(Math.sin(i * 5.1)))) * scale;
        ctx.fillStyle = `rgba(255, ${170 + Math.round(50 * Math.sin(i))}, 96, ${.85 * (1 - t)})`;
        ctx.beginPath();
        ctx.arc(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach * .8, 2 * (1 - t) + .8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.save();
      for (let i = 0; i < 7; i += 1) {
        ctx.fillStyle = `rgba(104, 116, 112, ${.16 * (1 - t) * (1 - i / 11)})`;
        ctx.beginPath();
        ctx.ellipse(x + Math.sin(i * 1.7 + t * 2) * 20 * scale, y - ease * (30 + i * 8) * scale,
          12 * scale + ease * 22 * scale, 9 * scale + ease * 16 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /** Mine blast anchored to the water, with ballistic spray and a fading foam tail. */
  private drawSplashes(ctx: CanvasRenderingContext2D, here: { center: number }) {
    for (const splash of this.splashes) {
      const depth = depthOf(splash.z, this.z);
      if (depth < -0.05 || depth > 1.02) continue;
      drawMineExplosion(ctx, screenX(splash.x, here.center, depth), screenY(depth),
        scaleAt(depth) * splash.size, splash.age, Math.floor(splash.x * 17 + splash.z * 13));
    }
  }
  private drawExplosion(ctx: CanvasRenderingContext2D, here: { center: number }) {
    const life = this.explosion.age;
    if (life < 0 || life > 1.6) return;
    const t = Math.min(1, life / 1.6);
    const ease = 1 - (1 - t) ** 3;
    const x = screenX(this.explosion.x, here.center, 0);
    const y = PLAYER_Y;

    ctx.save();

    // the fireball, hottest in the first quarter second
    const radius = 58 + ease * 240;
    const heat = Math.max(0, 1 - t * .85);
    paintGlow(ctx, x, y, radius, 'fire', heat);

    // the white core, gone in a blink
    const core = Math.max(0, 1 - t * 2.4);
    if (core > 0) paintGlow(ctx, x, y, 26 + ease * 70, 'flash', core);

    // shock ring running out over the water
    ctx.strokeStyle = `rgba(255, 226, 176, ${.55 * (1 - t)})`;
    ctx.lineWidth = 1 + 4 * (1 - t);
    ctx.beginPath();
    ctx.arc(x, y, 40 + ease * 250, 0, Math.PI * 2);
    ctx.stroke();

    // debris thrown out on straight lines
    for (let i = 0; i < 18; i += 1) {
      const angle = i * 2.399 + Math.sin(i * 12.98) * .4;
      const reach = (26 + ease * (120 + 90 * Math.abs(Math.sin(i * 7.7)))) * (1 - t * .25);
      const px = x + Math.cos(angle) * reach;
      const py = y + Math.sin(angle) * reach * .78 - ease * 26;
      ctx.fillStyle = `rgba(255, ${160 + Math.round(60 * Math.sin(i))}, 90, ${.9 * (1 - t)})`;
      ctx.beginPath();
      ctx.arc(px, py, 2.6 * (1 - t) + 1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // smoke hanging over the water after the flash
    ctx.save();
    for (let i = 0; i < 9; i += 1) {
      const rise = ease * (40 + i * 7);
      const drift = Math.sin(i * 2.1 + t * 3) * (18 + i * 4);
      const puff = 16 + ease * (34 + i * 5);
      ctx.fillStyle = `rgba(108, 120, 116, ${.18 * (1 - t) * (1 - i / 14)})`;
      ctx.beginPath();
      ctx.ellipse(x + drift, y - rise - i * 5, puff, puff * .72, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawProtectionRing(ctx: CanvasRenderingContext2D, here: { center: number }) {
    if (this.phase === 'over') return;
    if (this.invuln > 0) {
      const x = screenX(this.x, here.center, 0);
      ctx.save();
      ctx.strokeStyle = `rgba(120, 226, 255, ${.25 + .25 * Math.sin(this.invuln * 18)})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(x, PLAYER_Y + 3.9, 29.9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (this.shield <= 0) return;
    const x = screenX(this.x, here.center, 0);
    const fade = this.shield < 1 ? .35 + .65 * this.shield : 1;
    const pulse = .5 + .5 * Math.sin(this.runTime * 7);
    ctx.save();
    ctx.strokeStyle = `rgba(96, 196, 255, ${(.55 + .25 * pulse) * fade})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(x, PLAYER_Y + 3.9, 33, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(180, 232, 255, ${(.3 + .2 * pulse) * fade})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, PLAYER_Y + 3.9, 39, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(96, 196, 255, ${.08 * fade})`;
    ctx.beginPath();
    ctx.arc(x, PLAYER_Y + 3.9, 33, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** A barrel like the fuel drum, but blue and wearing a shield, waiting to be driven into. */
  private drawShieldBarrel(ctx: CanvasRenderingContext2D, x: number, y: number, s: number,
    time: number, wobble: number) {
    const bob = Math.sin(time * 2.2 + wobble) * 1.4 * s;
    // it blinks so the eye finds it against the water from the top of the screen
    const blink = .45 + .55 * Math.abs(Math.sin(time * 3.4 + wobble));
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(8, 26, 30, 0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 9, 15, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(120, 214, 255, ${.16 + .5 * blink})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 15 + 8 * blink, 17 + 8 * blink, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(196, 240, 255, ${.35 + .55 * blink})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 16 + 7 * blink, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#3fb0e6';
    ctx.fillRect(-11, -13, 22, 26);
    ctx.fillStyle = '#1c6f9e';
    ctx.fillRect(-8, -9, 16, 18);
    // a shield, drawn as a shield and not as a letter
    ctx.fillStyle = '#dff4ff';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(6, -3.5);
    ctx.lineTo(6, 2);
    ctx.quadraticCurveTo(6, 6, 0, 8);
    ctx.quadraticCurveTo(-6, 6, -6, 2);
    ctx.lineTo(-6, -3.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#3fb0e6';
    ctx.beginPath();
    ctx.moveTo(0, -3.5);
    ctx.lineTo(3.4, -2);
    ctx.lineTo(3.4, 1.6);
    ctx.quadraticCurveTo(3.4, 4, 0, 5.2);
    ctx.quadraticCurveTo(-3.4, 4, -3.4, 1.6);
    ctx.lineTo(-3.4, -2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /** A moored mine: dark, spiked, with a red lamp that shows it against the water. */
  private drawMine(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, time: number, wobble: number) {
    const bob = Math.sin(time * 2.4 + wobble) * 1.8 * s;
    const radius = 11 * s;
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.fillStyle = 'rgba(8, 26, 30, 0.32)';
    ctx.beginPath();
    ctx.ellipse(0, radius * .95, radius * 1.05, radius * .5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2f3f3b';
    ctx.lineWidth = Math.max(1, 1.5 * s);
    ctx.lineCap = 'round';
    for (let i = 0; i < 8; i += 1) {
      const angle = i * Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * radius * .75, Math.sin(angle) * radius * .75);
      ctx.lineTo(Math.cos(angle) * radius * 1.42, Math.sin(angle) * radius * 1.42);
      ctx.stroke();
    }
    ctx.fillStyle = '#4c5f58';
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#32423e';
    ctx.beginPath();
    ctx.arc(0, 0, radius * .72, 0, Math.PI * 2);
    ctx.fill();
    const blink = .45 + .55 * Math.abs(Math.sin(time * 4.2 + wobble));
    ctx.fillStyle = `rgba(255, 96, 74, ${blink})`;
    ctx.beginPath();
    ctx.arc(0, 0, radius * .32, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawTank(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(255, 209, 102, 0.35)';
    ctx.fillRect(-15, -17, 30, 34);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(-11, -13, 22, 26);
    ctx.fillStyle = '#8a5a12';
    ctx.fillRect(-8, -9, 16, 18);
    ctx.fillStyle = '#ffe9a3';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('F', 0, 4);
    ctx.restore();
  }

  private drawBridge(ctx: CanvasRenderingContext2D, e: Entity, x: number, y: number, s: number, d: number,
    sprite: { canvas: HTMLCanvasElement; aspect: number; scorched?: HTMLCanvasElement[] } | null) {
    const row = riverAt(e.z);
    const half = row.half * scaleAt(d);
    ctx.save();
    ctx.translate(x, y);

    // the deck spans a little wider than the water, so the ends sit on the banks
    const width = half * 2 * 1.32;
    const height = width * .34;

    if (sprite) {
      ctx.drawImage(sprite.canvas, -width / 2, -height * .72, width, height);
      // a soft shadow under the span
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = .28;
      ctx.drawImage(sprite.canvas, -width / 2, -height * .72 + height * .12, width, height);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      // damage is soot worked into the span itself, never a box over it
      if (e.hp < 10 && sprite.scorched) {
        const step = Math.floor((10 - e.hp) / 2);
        const damaged = sprite.scorched[Math.min(sprite.scorched.length - 1, step)];
        if (damaged) ctx.drawImage(damaged, -width / 2, -height * .72, width, height);
      }
    } else {
      ctx.fillStyle = e.hp > 1 ? '#b9c2cc' : '#7d6a52';
      ctx.fillRect(-half, -7 * s, half * 2, 8 * s);
      ctx.fillStyle = '#3c4753';
      ctx.fillRect(-half, 1 * s, half * 2, 4 * s);
    }

    ctx.restore();
  }

  private drawHeli(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, wobble: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = '#c74a4a';
    ctx.beginPath();
    ctx.ellipse(0, 0, 16, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f1d7d0';
    ctx.fillRect(-2, -12, 4, 24);
    ctx.save();
    ctx.rotate(wobble * 12);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(-20, -1.5, 40, 3);
    ctx.restore();
    ctx.restore();
  }

  private drawCannon(ctx: CanvasRenderingContext2D, e: Entity, sprites: CannonSprites | null | undefined,
    center: number, x: number, depth: number, shadow?: VehicleSprite | null) {
    const gun = this.cannonGun(e);
    const y = screenY(depth, gun.height);
    const muzzleDepth = depthOf(gun.z, this.z);
    const mx = screenX(gun.x, center, muzzleDepth);
    const my = screenY(muzzleDepth, gun.height);
    const angle = Math.atan2(my - y, mx - x);
    const reach = Math.hypot(mx - x, my - y);
    const scale = scaleAt(depth);

    ctx.save();
    if (shadow) {
      const size = 168 * scale;
      ctx.save();
      ctx.globalAlpha = .42;
      ctx.translate(x + 8 * scale, screenY(depth) + 8 * scale);
      ctx.rotate(angle);
      ctx.scale(-(e.side ?? 1), 1);
      ctx.drawImage(shadow.canvas, -size / 2, -size / 2, size, size);
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(8, 14, 16, .45)';
      ctx.beginPath();
      ctx.ellipse(x, screenY(depth) + 4 * scale, 43 * scale, 11 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    if (sprites) {
      const { carriage, barrel } = sprites;
      const baseSize = 171 * scale;
      ctx.translate(x, y);
      ctx.scale(-(e.side ?? 1), 1);
      ctx.drawImage(carriage.canvas, -carriage.pivotX * baseSize, -carriage.pivotY * baseSize, baseSize, baseSize);
      ctx.restore();

      const barrelWidth = reach / (barrel.muzzleX - barrel.pivotX);
      const barrelHeight = 142 * scale;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.scale(1, mx < x ? -1 : 1);
      ctx.drawImage(barrel.canvas, -barrel.pivotX * barrelWidth, -barrel.pivotY * barrelHeight, barrelWidth, barrelHeight);
    } else {
      ctx.fillStyle = '#545a36';
      ctx.beginPath();
      ctx.roundRect(x - 26 * scale, y, 52 * scale, 21 * scale, 5 * scale);
      ctx.fill();
      ctx.strokeStyle = '#555956';
      ctx.lineWidth = 6 * scale;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(mx, my);
      ctx.stroke();
    }
    ctx.restore();

    const smoke = e.smoke ?? 0;
    if (smoke > 0) {
      ctx.save();
      ctx.globalAlpha = smoke * .5;
      for (let i = 0; i < 4; i += 1) {
        const t = (1 - smoke) * 1.6 + i * .18;
        ctx.fillStyle = '#9aa3a6';
        ctx.beginPath();
        ctx.arc(mx + Math.cos(angle) * t * 26, my + Math.sin(angle) * t * 26 - t * 18, 4 + t * 8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    const flash = e.flash ?? 0;
    if (flash > 0) {
      const heat = Math.min(1, flash * 6);
      ctx.save();
      paintGlow(ctx, mx, my, 34, 'flash', heat);
      ctx.strokeStyle = `rgba(255, 238, 190, ${.85 * Math.min(1, flash * 8)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(angle) * 26, my + Math.sin(angle) * 26);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawVehicle(ctx: CanvasRenderingContext2D, sprite: VehicleSprite, enemy: Entity, x: number, y: number, scale: number) {
    const size = BOAT_SPRITE_SIZE * scale;
    const left = x - size / 2;
    const top = y - size / 2;
    ctx.drawImage(sprite.canvas, left, top, size, size);
    if (!enemy.flash) return;
    const muzzleX = left + sprite.muzzleX * size;
    const muzzleY = top + sprite.muzzleY * size;
    paintGlow(ctx, muzzleX, muzzleY, 8 * scale, 'flash');
  }

  private drawBoat(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = '#8fb0a3';
    ctx.beginPath();
    ctx.moveTo(-14, -8);
    ctx.lineTo(14, -8);
    ctx.lineTo(9, 10);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2c3b39';
    ctx.fillRect(-5, -12, 10, 6);
    ctx.restore();
  }

  private drawBursts(ctx: CanvasRenderingContext2D, here: { center: number }) {
    for (const burst of this.bursts) {
      if (burst.age > 0.9) continue;
      const d = depthOf(burst.z, this.z);
      const x = screenX(burst.x, here.center, Math.max(0, d));
      const y = screenY(Math.max(-.16, d));
      const r = burst.size * (0.3 + burst.age * 1.6);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - burst.age / 0.9);
      ctx.strokeStyle = '#ffb347';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawGauges(ctx: CanvasRenderingContext2D) {
    // score
    ctx.save();
    ctx.font = 'bold 30px ui-monospace, monospace';
    ctx.fillStyle = '#eef6f4';
    ctx.textAlign = 'left';
    ctx.fillText(String(Math.round(this.score)).padStart(5, '0'), 62, 186);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#9fd8c9';
    ctx.font = 'bold 16px ui-monospace, monospace';
    ctx.fillText(`${this.bridges} BRIDGES`, W - 62, 184);

    // lives
    for (let i = 0; i < this.lives; i += 1) {
      ctx.fillStyle = '#e8f6ff';
      ctx.beginPath();
      ctx.moveTo(68 + i * 26, 206);
      ctx.lineTo(78 + i * 26, 218);
      ctx.lineTo(58 + i * 26, 218);
      ctx.closePath();
      ctx.fill();
    }

    // the magazine, a vertical column under the lives, filling from the top
    const full = Math.floor(this.ammo);
    const part = this.ammo - full;
    const columnTop = 238;
    for (let i = 0; i < AMMO_SIZE; i += 1) {
      const y = columnTop + i * 9;
      ctx.fillStyle = 'rgba(6,12,14,0.6)';
      ctx.fillRect(40, y, 24, 7);
      const lit = i < full ? 1 : i === full ? part : 0;
      if (lit > 0) {
        ctx.fillStyle = '#f2c46b';
        ctx.fillRect(40, y, 24 * lit, 7);
      }
    }

    // Mirror the magazine on the right, matching its top, bottom,
    // exact width and length. Fuel drains downward, with empty space above it.
    const fuelHeight = (AMMO_SIZE - 1) * 9 + 7;
    const fuelX = W - 64;
    const fuelTop = columnTop;
    const fuelLevel = Math.min(1, Math.max(0, this.fuel / 100)) * fuelHeight;
    const danger = this.fuel < 25;
    ctx.fillStyle = 'rgba(6,12,14,0.75)';
    ctx.fillRect(fuelX - 2, fuelTop - 2, 28, fuelHeight + 4);
    const fuelColor = ctx.createLinearGradient(fuelX, 0, fuelX + 24, 0);
    fuelColor.addColorStop(0, danger ? '#b53328' : '#3b9866');
    fuelColor.addColorStop(.45, danger ? '#ff9a70' : '#a3efac');
    fuelColor.addColorStop(1, danger ? '#df513c' : '#56b986');
    ctx.fillStyle = fuelColor;
    ctx.fillRect(fuelX, fuelTop + fuelHeight - fuelLevel, 24, fuelLevel);
    ctx.strokeStyle = 'rgba(6,12,14,0.5)';
    ctx.lineWidth = 1;
    for (let i = 1; i < AMMO_SIZE; i++) {
      const y = fuelTop + i * 9 - 1;
      ctx.beginPath();
      ctx.moveTo(fuelX, y);
      ctx.lineTo(fuelX + 24, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(210,240,230,0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(fuelX - 1.5, fuelTop - 1.5, 27, fuelHeight + 3);
    ctx.fillStyle = 'rgba(210,240,230,0.8)';
    ctx.font = 'bold 12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('FUEL', fuelX + 12, fuelTop - 10);
    ctx.restore();
  }
}
