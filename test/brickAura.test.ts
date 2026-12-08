import { describe, expect, it } from "vitest";

import { AURA_MS, hitDestroys, isAuraLive, noAura, takeAura } from "@/games/brickblitz/aura";

describe("brick blitz aura timing", () => {
  it("is five seconds sharp", () => {
    expect(AURA_MS).toBe(5000);
  });

  it("runs from the moment it is taken until five seconds later", () => {
    const aura = takeAura(1000);
    expect(aura.until).toBe(6000);
    expect(isAuraLive(aura, 1000)).toBe(true);
    expect(isAuraLive(aura, 5999)).toBe(true);
    expect(isAuraLive(aura, 6000)).toBe(false);
  });

  it("is not live before it is taken", () => {
    expect(isAuraLive(noAura, 0)).toBe(false);
    expect(isAuraLive(noAura, 99999)).toBe(false);
  });

  it("chips a wall brick but smashes it while the aura burns", () => {
    const plain = noAura;
    const lit = takeAura(1000);
    expect(hitDestroys(plain, 0, 1)).toBe(true);
    expect(hitDestroys(plain, 0, 2)).toBe(false);
    expect(hitDestroys(plain, 0, 3)).toBe(false);
    expect(hitDestroys(lit, 1000, 2)).toBe(true);
    expect(hitDestroys(lit, 1000, 3)).toBe(true);
    expect(hitDestroys(lit, 6000, 3)).toBe(false);
  });
});
