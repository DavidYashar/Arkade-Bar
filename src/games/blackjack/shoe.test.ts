import { describe, expect, it } from 'vitest';

import { dealerShouldHit, makeShoe, seededRandom, settle, totalOf, type Card } from './shoe';
import type { Rank } from './strategy';

const c = (rank: string, suit: Card['suit'] = 'S'): Card => ({ rank: rank as Rank, suit });
const shoe = makeShoe(seededRandom(7));

describe("the dealer's decisions", () => {
  it("hits a 17 when the player stands on 19, because standing loses for certain", () => {
    expect(dealerShouldHit([c('10'), c('7')], [c('10'), c('9')], shoe)).toBe(true);
  });

  it("stands on 19 when it already beats the player's 18", () => {
    expect(dealerShouldHit([c('10'), c('9')], [c('10'), c('8')], shoe)).toBe(false);
  });

  it("stands on 15 against a standing 12: it already wins", () => {
    expect(dealerShouldHit([c('9'), c('6')], [c('10'), c('2')], shoe)).toBe(false);
  });

  it("hits a five against anything", () => {
    expect(dealerShouldHit([c('5')], [c('10'), c('7')], shoe)).toBe(true);
  });

  it("stands when a push is better than the risk", () => {
    // 15 against 15: a push is already on the table, and most cards bust or lose
    expect(dealerShouldHit([c('9'), c('6')], [c('10'), c('5')], shoe)).toBe(false);
  });
});

describe("the result", () => {
  it("is one of three, and compares the totals", () => {
    expect(settle([c('10'), c('9')], [c('10'), c('8')])).toBe('win');
    expect(settle([c('10'), c('7')], [c('10'), c('9')])).toBe('lose');
    expect(settle([c('10'), c('9')], [c('10'), c('9')])).toBe('push');
    expect(settle([c('10'), c('9'), c('5')], [c('10'), c('2')])).toBe('lose');
    expect(settle([c('10'), c('8')], [c('10'), c('6'), c('9')])).toBe('win');
  });

  it("counts an ace as eleven while it fits", () => {
    expect(totalOf([c('A'), c('9')])).toBe(20);
    expect(totalOf([c('A'), c('9'), c('5')])).toBe(15);
  });
});
