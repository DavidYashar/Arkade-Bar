/**
 * Random aim for the upgraded deck's shooters.
 *
 * Every body that throws the ball used to aim along a line worked out by geometry: a
 * sling mirrored the incoming velocity exactly, a bell kicked radially, the cover aimed
 * dead at the head target. Two bodies facing each other therefore sent the ball back
 * along the identical line for ever, gaining speed each pass.
 *
 * A small jitter is enough to break that: the second bounce leaves on a different line,
 * so the ball walks off the stable axis instead of circling it.
 */

/** Degrees to radians, for the spreads written at the call sites. */
export const deg = (d: number) => (d * Math.PI) / 180;

/** Rotate a direction by a random angle within ±spread radians. */
export function jitter(dir: { x: number; z: number }, spread: number) {
  if (spread <= 0) return { x: dir.x, z: dir.z };
  const a = (Math.random() * 2 - 1) * spread;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: dir.x * c - dir.z * s, z: dir.x * s + dir.z * c };
}

/**
 * Who threw the ball last, and when. A body that throws twice inside a second and a
 * quarter is not bouncing any more, it is orbiting, so its second throw gets a much
 * wider spread than the first.
 */
let lastThrower: string | null = null;
let lastThrowAt = 0;

/** The spread a repeat thrower is forced to use: wide enough to leave any orbit. */
const ESCAPE_SPREAD = deg(60);

/** How soon a throw by the same body counts as a repeat. */
const REPEAT_MS = 1200;

/**
 * Aim a shot from a named body. `spread` is the normal jitter; a body throwing again
 * too soon is widened to `ESCAPE_SPREAD` so two bodies cannot pinball for ever.
 */
export function throwBall(name: string, dir: { x: number; z: number }, spread: number) {
  const now = performance.now();
  const repeat = lastThrower === name && now - lastThrowAt < REPEAT_MS;
  lastThrower = name;
  lastThrowAt = now;
  return jitter(dir, repeat ? Math.max(spread, ESCAPE_SPREAD) : spread);
}

/** Clears the record, so a fresh ball starts with no history. */
export function resetThrower() {
  lastThrower = null;
  lastThrowAt = 0;
}
