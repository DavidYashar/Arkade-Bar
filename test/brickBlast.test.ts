import { describe, expect, it } from "vitest";

import { BLAST_CAP, blastFrom } from "@/games/brickblitz/blast";
import type { Brick } from "@/games/brickblitz/blast";

let nextId = 1;

/** A wall from a picture: one string per row, one character per column. */
function wall(picture: string[]): Brick[] {
  const out: Brick[] = [];
  picture.forEach((line, row) => {
    [...line].forEach((mark, col) => {
      if (mark === ".") return;
      const kind = mark === "k" ? "keg" : mark === "i" ? "iron" : "clay";
      out.push({ id: nextId++, kind, row, col, hp: kind === "iron" ? 3 : 1 });
    });
  });
  return out;
}

const ids = (bricks: Brick[]) => bricks.map((b) => b.id).sort((a, b) => a - b);

describe("brick blitz keg blast", () => {
  it("takes the eight bricks around the keg, and the keg itself", () => {
    const bricks = wall([
      "ccc",
      "ckc",
      "ccc",
    ]);
    const keg = bricks.find((b) => b.kind === "keg")!;
    expect(blastFrom(bricks, keg)).toHaveLength(9);
  });

  it("carries on through an adjacent keg, and stops beyond it", () => {
    // Four kegs in a line, then clay. Each keg reaches the next, so the blast runs the
    // length of the powder and one column past the last barrel, and no further.
    const bricks = wall(["kkkkcc"]);
    const first = bricks[0]!;
    const cleared = ids(blastFrom(bricks, first));
    expect(cleared).toEqual(ids(bricks.slice(0, 5)));
  });

  it("removes iron outright, however many hit points it had", () => {
    const bricks = wall(["iii", "iki", "iii"]);
    const keg = bricks.find((b) => b.kind === "keg")!;
    const cleared = blastFrom(bricks, keg);
    expect(cleared).toHaveLength(9);
    expect(cleared.every((b) => b.kind !== "clay")).toBe(true);
  });

  it("stops at the cap, so one powder store cannot take the whole wall", () => {
    // A dense block of kegs: without a cap the cascade would run for the wall.
    const bricks = wall([
      "kkkkkkkk",
      "kkkkkkkk",
      "kkkkkkkk",
      "kkkkkkkk",
    ]);
    const cleared = blastFrom(bricks, bricks[0]!);
    expect(cleared.length).toBe(BLAST_CAP);
  });

  it("leaves bricks two columns away", () => {
    const bricks = wall(["ckcck"]);
    const keg = bricks.find((b) => b.kind === "keg")!;
    const cleared = ids(blastFrom(bricks, keg));
    expect(cleared).toEqual(ids(bricks.slice(0, 3)));
  });
});
