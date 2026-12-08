/**
 * The keg rule, kept apart from the table so it can be tested without a canvas.
 *
 * A keg that breaks takes the bricks around it with it, and a keg caught in the blast
 * goes up in turn. Without a cap a wall of kegs would come down in one frame, which is
 * both a frame spike and a way to skip the game.
 */

export type BrickKind = "clay" | "stone" | "keg" | "gold" | "glass" | "iron" | "oil";

export interface Brick {
  id: number;
  kind: BrickKind;
  row: number;
  col: number;
  hp: number;
  /** The one brick in five that carries the ball's aura. */
  aura?: boolean;
}

/** A keg takes up to this many bricks with it, however long the chain runs. */
export const BLAST_CAP = 14;

export function blastFrom(bricks: Brick[], first: Brick): Brick[] {
  const doomed = new Map<number, Brick>();
  const queue: Brick[] = [first];

  while (queue.length > 0 && doomed.size < BLAST_CAP) {
    const brick = queue.pop()!;
    if (doomed.has(brick.id)) continue;
    doomed.set(brick.id, brick);
    if (brick.kind !== "keg") continue;

    for (const other of bricks) {
      if (doomed.has(other.id)) continue;
      if (Math.abs(other.row - brick.row) > 1) continue;
      if (Math.abs(other.col - brick.col) > 1) continue;
      queue.push(other);
    }
  }

  return [...doomed.values()];
}
