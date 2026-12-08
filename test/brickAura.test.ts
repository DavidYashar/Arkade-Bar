import { describe, expect, it } from "vitest";

import { AURA_GRACE_MS, AURA_MS, hitDestroys, isAuraLive, noAura, takeAura, wallSpendsAura } from "@/games/brickblitz/aura";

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

  it("runs for three seconds, not twelve", () => {
    expect(AURA_MS).toBe(3000);
  });

  it("chips a wall brick but smashes it while the aura burns", () => {
    const plain = noAura;
    const lit = takeAura(1000);
    // clay and glass fall to one touch either way
    expect(hitDestroys(plain, 0, 1)).toBe(true);
    // stone and iron need three touches unless the ball is a wrecking ball
    expect(hitDestroys(plain, 0, 2)).toBe(false);
    expect(hitDestroys(plain, 0, 3)).toBe(false);
    expect(hitDestroys(lit, 1000, 2)).toBe(true);
    expect(hitDestroys(lit, 1000, 3)).toBe(true);
    // and once the aura runs out the ball chips again
    expect(hitDestroys(lit, 1000 + AURA_MS, 3)).toBe(false);
  });
});
