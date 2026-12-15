import { describe, expect, it, beforeEach, vi } from "vitest";

import { deg, jitter, resetThrower, throwBall } from "./shoot";

/** Angle of a direction, in radians. */
const angleOf = (d: { x: number; z: number }) => Math.atan2(d.z, d.x);

/** Shortest signed difference between two angles. */
const between = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

describe("jitter", () => {
  it("keeps the direction a unit vector", () => {
    for (let i = 0; i < 50; i += 1) {
      const out = jitter({ x: 1, z: 0 }, deg(20));
      expect(Math.hypot(out.x, out.z)).toBeCloseTo(1, 6);
    }
  });

  it("never wanders further than the spread", () => {
    const spread = deg(20);
    for (let i = 0; i < 200; i += 1) {
      expect(Math.abs(between(angleOf(jitter({ x: 1, z: 0 }, spread)), 0))).toBeLessThanOrEqual(spread + 1e-9);
    }
  });

  it("actually moves the aim", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const out = jitter({ x: 1, z: 0 }, deg(20));
      seen.add(out.x.toFixed(4));
    }
    expect(seen.size).toBeGreaterThan(20);
  });

  it("leaves the direction alone with no spread", () => {
    expect(jitter({ x: 0.6, z: -0.8 }, 0)).toEqual({ x: 0.6, z: -0.8 });
  });
});

describe("throwBall", () => {
  beforeEach(() => {
    resetThrower();
    vi.useRealTimers();
  });

  it("uses the normal spread for a body that has not thrown recently", () => {
    const spread = deg(7);
    for (let i = 0; i < 30; i += 1) {
      resetThrower();
      const out = throwBall("plate", { x: 1, z: 0 }, spread);
      expect(Math.abs(between(angleOf(out), 0))).toBeLessThanOrEqual(spread + 1e-9);
    }
  });

  it("widens the aim when the same body throws twice in a row", () => {
    const spread = deg(7);
    throwBall("sling-1", { x: 1, z: 0 }, spread);
    let widest = 0;
    for (let i = 0; i < 60; i += 1) {
      resetThrower();
      throwBall("sling-1", { x: 1, z: 0 }, spread);
      const second = throwBall("sling-1", { x: 1, z: 0 }, spread);
      widest = Math.max(widest, Math.abs(between(angleOf(second), 0)));
    }
    // The escape spread is 60 degrees, so at least one repeat must clearly break the line.
    expect(widest).toBeGreaterThan(spread * 2);
  });

  it("does not widen for a different body", () => {
    const spread = deg(7);
    for (let i = 0; i < 30; i += 1) {
      resetThrower();
      throwBall("bell-0", { x: 1, z: 0 }, spread);
      const out = throwBall("bell-1", { x: 1, z: 0 }, spread);
      expect(Math.abs(between(angleOf(out), 0))).toBeLessThanOrEqual(spread + 1e-9);
    }
  });
});
