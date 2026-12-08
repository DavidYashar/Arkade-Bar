/**
 * The aura: how long it burns, and when a wall is allowed to spend it.
 *
 * Kept out of the table so the timing can be tested without a canvas. The grace window
 * exists because a fast ball can break the aura brick and reach a cushion inside the
 * same frame, which used to hand the charge out and cancel it again before a single
 * brick had been ghosted.
 */

export const AURA_MS = 12000;
export const AURA_GRACE_MS = 220;

export interface Aura {
  /** When the aura runs out. */
  until: number;
  /** When it was taken. */
  since: number;
}

export const noAura: Aura = { until: 0, since: 0 };

/** Taking an aura brick lights the ball for AURA_MS. */
export function takeAura(now: number): Aura {
  return { until: now + AURA_MS, since: now };
}

export function isAuraLive(aura: Aura, now: number): boolean {
  return now < aura.until;
}

/** A cushion spends the aura, but never inside the grace window. */
export function wallSpendsAura(aura: Aura, now: number): boolean {
  return isAuraLive(aura, now) && now - aura.since >= AURA_GRACE_MS;
}
