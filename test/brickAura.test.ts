import { describe, expect, it } from "vitest";

import { AURA_GRACE_MS, AURA_MS, isAuraLive, noAura, takeAura, wallSpendsAura } from "@/games/brickblitz/aura";

describe("brick blitz aura timing", () => {
  it("runs for twelve seconds from the moment it is taken", () => {
    const aura = takeAura(1000);
    expect(aura.until).toBe(1000 + AURA_MS);
    expect(isAuraLive(aura, 1000)).toBe(true);
    expect(isAuraLive(aura, 1000 + AURA_MS - 1)).toBe(true);
    expect(isAuraLive(aura, 1000 + AURA_MS)).toBe(false);
  });

  it("survives a wall it meets inside the grace window", () => {
    const aura = takeAura(1000);
    expect(wallSpendsAura(aura, 1000)).toBe(false);
    expect(wallSpendsAura(aura, 1000 + AURA_GRACE_MS - 1)).toBe(false);
  });

  it("is spent by the first wall after the grace window", () => {
    const aura = takeAura(1000);
    expect(wallSpendsAura(aura, 1000 + AURA_GRACE_MS)).toBe(true);
  });

  it("is not spent when there is nothing to spend", () => {
    expect(wallSpendsAura(noAura, 5000)).toBe(false);
    expect(isAuraLive(noAura, 0)).toBe(false);
  });

  it("a wall long after the aura ran out changes nothing", () => {
    const aura = takeAura(1000);
    expect(wallSpendsAura(aura, 1000 + AURA_MS + 1)).toBe(false);
  });
});
