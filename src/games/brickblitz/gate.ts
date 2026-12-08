// The rising plate's timing, kept out of the table so it can be tested without a canvas.
// Every ten seconds the hatch parts and the plate holds for five of those seconds.

export const GATE_CYCLE_MS = 10000;
export const GATE_RISE_MS = 400;
export const GATE_UP_MS = 5000;

/** The three places the plate can come up: left, middle, right. */
export const GATE_SLOTS = [-0.45, 0, 0.45];

/** How far the plate is out of the bed: 0 closed, 1 fully up. */
export function gateLift(elapsed: number): number {
  if (!(elapsed > 0)) return 0;
  if (elapsed < GATE_RISE_MS) return elapsed / GATE_RISE_MS;
  if (elapsed < GATE_RISE_MS + GATE_UP_MS) return 1;
  const fall = elapsed - GATE_RISE_MS - GATE_UP_MS;
  if (fall < GATE_RISE_MS) return 1 - fall / GATE_RISE_MS;
  return 0;
}

/** A slot for the next plate, never the one already used. */
export function nextSlot(previous: number, random: () => number): number {
  const others = GATE_SLOTS.filter((slot) => slot !== previous);
  const pick = Math.floor(random() * others.length);
  return others[Math.min(others.length - 1, Math.max(0, pick))]!;
}
