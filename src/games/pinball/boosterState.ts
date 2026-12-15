/**
 * Arch booster state: the physics loop stamps a hit, the artwork pulses off it. A plain
 * object because it changes every frame.
 */
export const boosterState = {
  /** Arch index -> when it last boosted a ball. */
  hit: { 0: 0, 1: 0 } as Record<number, number>,
};
