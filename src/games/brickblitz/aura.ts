/**
 * The aura: how long it burns, and what a hit does while it does.
 *
 * Kept out of the table so the timing can be tested without a canvas.
 */

export const AURA_MS = 5000;

export interface Aura {
  /** When the aura runs out. */
  until: number;
}

export const noAura: Aura = { until: 0 };

/** Taking an aura brick lights the ball for exactly AURA_MS, whatever it touches. */
export function takeAura(now: number): Aura {
  return { until: now + AURA_MS };
}

export function isAuraLive(aura: Aura, now: number): boolean {
  return now < aura.until;
}

/**
 * Whether one contact destroys the brick or only chips it. An aura hit goes straight
 * through: iron would otherwise survive a single contact and read as though the ball had
 * passed through it.
 */
export function hitDestroys(aura: Aura, now: number, hp: number): boolean {
  return hp <= 1 || isAuraLive(aura, now);
}
