import { cardValue, readHand, type Rank } from './strategy';

/**
 * The shared shoe, the dealer's own mind, and the three results.
 *
 * One card each, both face up. Every card comes out of one shuffled shoe, so the dealer's
 * hand and the player's are drawn from the same deck in the order they are asked for.
 *
 * There is no blackjack: a hand is won, lost, or drawn. Nothing in between.
 */

export type Suit = 'S' | 'H' | 'D' | 'C';
export type Card = { rank: Rank; suit: Suit };
export type Outcome = 'win' | 'lose' | 'push';

const RANKS: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS: Suit[] = ['S', 'H', 'D', 'C'];

/** Six decks, shuffled once per game. A shoe, as at a real table. */
export const DECKS = 6;

export function makeShoe(random: () => number): Card[] {
  const shoe: Card[] = [];
  for (let deck = 0; deck < DECKS; deck += 1) {
    for (const suit of SUITS) for (const rank of RANKS) shoe.push({ rank, suit });
  }
  for (let i = shoe.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j]!, shoe[i]!];
  }
  return shoe;
}

/** The ranks only, which is all the hand arithmetic needs. */
export const ranksOf = (cards: readonly Card[]): Rank[] => cards.map((card) => card.rank);

export const totalOf = (cards: readonly Card[]): number => readHand(ranksOf(cards)).total;

export const isBust = (cards: readonly Card[]): boolean => totalOf(cards) > 21;

export const isSoft = (cards: readonly Card[]): boolean => readHand(ranksOf(cards)).soft;

/* ------------------------------------------------------------------ the dealer's mind */

function valueOf(rank: Rank): number {
  if (rank === 'A') return 11;
  if (rank === 'K' || rank === 'Q' || rank === 'J' || rank === '10') return 10;
  return Number(rank);
}

/** How many of each value remain in the shoe: index 1..11, eleven being the ace. */
function remainingValues(shoe: readonly Card[]): number[] {
  const counts = new Array<number>(12).fill(0);
  for (const card of shoe) {
    const value = valueOf(card.rank);
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}

type Hand = { total: number; soft: boolean };

function handOf(cards: readonly Card[]): Hand {
  const read = readHand(ranksOf(cards));
  return { total: read.total, soft: read.soft };
}

/** Add one card to a hand, keeping the best total. */
function add(hand: Hand, value: number): Hand {
  let total = hand.total + value;
  let soft = hand.soft || value === 11;
  if (total > 21 && soft) {
    // an ace drops from eleven to one; the hand is then no longer soft
    total -= 10;
    soft = false;
  }
  return { total, soft };
}

const LOSE = -1;
const PUSH = 0;
const WIN = 1;

/**
 * Is one more card worth it?
 *
 * The dealer does not follow "stand on seventeen". It works out, from the cards still in
 * the shoe and the total the player is standing on, what another card is worth — a win, a
 * push, or a bust — and takes it only when hitting beats standing. So against a player
 * standing on 19 it hits its 17, because standing loses for certain; against a player
 * standing on 12 it stands on 15, because that already wins.
 */
export function dealerShouldHit(
  dealer: readonly Card[],
  player: readonly Card[],
  shoe: readonly Card[],
): boolean {
  const standing = handOf(dealer);
  if (standing.total > 21) return false;

  const target = totalOf(player);
  const counts = remainingValues(shoe);
  const cards = counts.reduce((sum, n) => sum + n, 0);
  const standValue = (total: number) => (total > 21 ? LOSE : total > target ? WIN : total === target ? PUSH : LOSE);
  if (cards === 0) return standing.total < target;

  const memo = new Map<string, number>();
  const bestFrom = (hand: Hand): number => {
    const key = `${hand.total}:${hand.soft ? 1 : 0}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    const stand = standValue(hand.total);
    let hit = 0;
    for (let value = 1; value <= 11; value += 1) {
      const count = counts[value]!;
      if (count === 0) continue;
      const next = add(hand, value);
      const worth = next.total > 21 ? LOSE : Math.max(standValue(next.total), bestFrom(next));
      hit += (count / cards) * worth;
    }
    const best = Math.max(stand, hit);
    memo.set(key, best);
    return best;
  };

  // what standing is worth now, against what drawing one more card is worth
  const standNow = standValue(standing.total);
  let hitNow = 0;
  for (let value = 1; value <= 11; value += 1) {
    const count = counts[value]!;
    if (count === 0) continue;
    const next = add(standing, value);
    const worth = next.total > 21 ? LOSE : Math.max(standValue(next.total), bestFrom(next));
    hitNow += (count / cards) * worth;
  }
  return hitNow > standNow;
}

/* ------------------------------------------------------------------ the result */

/** Who won the hand, comparing two finished totals. */
export function settle(player: readonly Card[], dealer: readonly Card[]): Outcome {
  const playerTotal = totalOf(player);
  const dealerTotal = totalOf(dealer);
  if (playerTotal > 21) return 'lose';
  if (dealerTotal > 21) return 'win';
  if (playerTotal > dealerTotal) return 'win';
  if (playerTotal < dealerTotal) return 'lose';
  return 'push';
}

/** A flat seeded generator, so a game can be replayed. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const handValue = cardValue;
