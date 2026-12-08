import { describe, expect, it } from "vitest";

import {
  GATE_CYCLE_MS,
  GATE_RISE_MS,
  GATE_SLOTS,
  GATE_UP_MS,
  gateLift,
  nextSlot,
} from "@/games/brickblitz/gate";

describe("brick blitz rising plate", () => {
  it("is shut until the cycle starts", () => {
    expect(gateLift(0)).toBe(0);
    expect(gateLift(-5)).toBe(0);
  });

  it("rises, holds for five seconds, then sinks", () => {
    expect(gateLift(GATE_RISE_MS / 2)).toBeCloseTo(0.5, 5);
    expect(gateLift(GATE_RISE_MS)).toBe(1);
    expect(gateLift(GATE_RISE_MS + GATE_UP_MS / 2)).toBe(1);
    expect(gateLift(GATE_RISE_MS + GATE_UP_MS)).toBe(1);
    expect(gateLift(GATE_RISE_MS + GATE_UP_MS + GATE_RISE_MS / 2)).toBeCloseTo(0.5, 5);
    expect(gateLift(GATE_RISE_MS + GATE_UP_MS + GATE_RISE_MS)).toBe(0);
  });

  it("stays shut for the rest of the twenty seconds", () => {
    const downAt = GATE_RISE_MS * 2 + GATE_UP_MS;
    expect(gateLift(downAt + 1)).toBe(0);
    expect(gateLift(GATE_CYCLE_MS - 1)).toBe(0);
  });

  it("never comes up in the same place twice", () => {
    expect(GATE_SLOTS).toHaveLength(3);
    for (const slot of GATE_SLOTS) {
      for (let i = 0; i < 20; i += 1) {
        expect(nextSlot(slot, Math.random)).not.toBe(slot);
      }
    }
  });

  it("can reach all three places over a few turns", () => {
    const seen = new Set<number>();
    let slot = GATE_SLOTS[1]!;
    for (let i = 0; i < 12; i += 1) {
      slot = nextSlot(slot, Math.random);
      seen.add(slot);
    }
    expect(seen).toEqual(new Set(GATE_SLOTS));
  });
});
