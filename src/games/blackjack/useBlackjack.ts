import { useCallback, useEffect, useRef, useState } from 'react';

import {
  dealerShouldHit,
  isBust,
  makeShoe,
  seededRandom,
  settle,
  totalOf,
  type Card,
  type Outcome,
} from './shoe';

/**
 * One hand of the new blackjack, as a small state machine.
 *
 * Both sides start with one card, face up. On a hit the player takes a card, and then the
 * dealer decides for itself whether it wants one — its own mind, not a script. The hand
 * ends when both have stood, or when one of them busts.
 *
 * The outside API is unchanged so the table and the pawn race keep working: `state`,
 * `answer`, `advance`, `stopClock`, `burnt`, `start` and `leave`.
 */

export type Phase = 'idle' | 'deciding' | 'verdict';

export type Outcome2 = Outcome;

export type BlackjackState = {
  phase: Phase;
  /** How many hands have been played in this game. */
  index: number;
  player: Card[];
  dealer: Card[];
  /** Seconds left in the minute that covers the decision and the pawn move. */
  remaining: number;
  outcome: Outcome | null;
  /** Kept for the table's layout: there is no hole card any more. */
  holeHidden: boolean;
  /** The dealer's own last decision, for the table to narrate. */
  dealerActed: boolean;
  /** The dealer's newest card starts half a second after the player's. */
  waitDealer: boolean;
};

const SECONDS = 30;
/** How long a card spends in the air, so its landing sound lands with it. */
const DEAL_FLIGHT_MS = 320;
/** The pause before a result is written on the felt, the same for win, lose and draw. */
/** Result text, pawn move and next hand each wait this long after the last event. */
const BEAT_MS = 500;
/** How long after the last card lands the result is written on the felt. */
const RESULT_AFTER_LAND_MS = 160;

const empty: BlackjackState = {
  phase: 'idle',
  index: 0,
  player: [],
  dealer: [],
  remaining: SECONDS,
  outcome: null,
  holeHidden: false,
  dealerActed: false,
  waitDealer: false,
};

export function useBlackjack(paused = false, holdAfterVerdict = false) {
  const [state, setState] = useState<BlackjackState>(empty);
  const shoe = useRef<Card[]>([]);
  const random = useRef(Math.random);
  const hold = useRef(holdAfterVerdict);
  hold.current = holdAfterVerdict;
  const waiting = useRef(false);
  const advanceRequested = useRef(false);
  const burnt = useRef(false);
  const [burntHand, setBurntHand] = useState(false);
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = state.phase;
  const handStarted = useRef<{ index: number; at: number } | null>(null);
  const timers = useRef<number[]>([]);
  /** When the last card lands, so the result waits for the picture, not for a fixed beat. */
  const lastLandAt = useRef(0);
  /** The player has stood: the dealer plays out from here. */
  const stood = useRef(false);

  const clearTimers = useCallback(() => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  }, []);
  useEffect(() => () => clearTimers(), [clearTimers]);

  const draw = useCallback((): Card => {
    if (shoe.current.length === 0) shoe.current = makeShoe(random.current);
    return shoe.current.pop()!;
  }, []);

  /** Deal one card each, face up, and open the minute. */
  const deal = useCallback((index: number): BlackjackState => {
    if (shoe.current.length < 20) shoe.current = makeShoe(random.current);
    stood.current = false;
    burnt.current = false;
    setBurntHand(false);
    // the opening pair: the player's card at once, the dealer's half a second behind
    lastLandAt.current = performance.now() + 500 + 320;
    return {
      ...empty,
      phase: 'deciding',
      index,
      player: [draw()],
      dealer: [draw()],
      // the opening pair: the player's card at once, the dealer's half a second behind
      waitDealer: true,
      remaining: SECONDS,
    };
  }, [draw]);

  const finish = useCallback((player: Card[], dealer: Card[]) => {
    const outcome = settle(player, dealer);
    // the words appear just after the last card lands, so the result follows the picture
    const wait = Math.max(60, lastLandAt.current + RESULT_AFTER_LAND_MS - performance.now());
    const id = window.setTimeout(() => {
      setState((s) => ({ ...s, phase: 'verdict', player, dealer, outcome, dealerActed: false }));
    }, wait);
    timers.current.push(id);
  }, []);

  /**
   * The dealer playing alone, after the player has stood: one card every half second,
   * the first one at once. The question "do I want another?" is asked again before each
   * card, so it can stop as soon as its mind changes.
   */
  const letDealerPlay = useCallback((player: Card[], dealer: Card[]) => {
    const step = (hand: Card[], drawn: number) => {
      if (drawn >= 10 || !dealerShouldHit(hand, player, shoe.current)) {
        finish(player, hand);
        return;
      }
      const next = [...hand, draw()];
      lastLandAt.current = performance.now() + 320;
      // the dealer is playing alone: each card starts as it is drawn
      setState((s) => ({ ...s, dealer: next, waitDealer: false }));
      const id = window.setTimeout(() => step(next, drawn + 1), 500);
      timers.current.push(id);
    };
    step(dealer, 0);
  }, [draw, finish]);
  const answer = useCallback((action: 'hit' | 'stand' | 'double') => {
    if (state.phase !== 'deciding') return;
    if (action === 'hit') {
      const player = [...state.player, draw()];
      // the dealer decides for itself, on the same turn
      let dealer = [...state.dealer];
      if (dealerShouldHit(dealer, player, shoe.current)) {
        dealer = [...dealer, draw()];
        // the dealer's card starts half a second behind yours, then flies
        lastLandAt.current = performance.now() + 500 + 320;
      } else {
        lastLandAt.current = performance.now() + 320;
      }
      setState((s) => ({
        ...s,
        player,
        dealer,
        dealerActed: dealer.length > state.dealer.length,
        // a card drawn on the hit comes half a second after the player's
        waitDealer: dealer.length > state.dealer.length,
      }));

      if (isBust(player)) {
        const id = window.setTimeout(() => finish(player, dealer), 520);
        timers.current.push(id);
        return;
      }
      if (isBust(dealer)) {
        const id = window.setTimeout(() => finish(player, dealer), 520);
        timers.current.push(id);
      }
      return;
    }

    // stand: the dealer finishes its own hand from here
    stood.current = true;
    const id = window.setTimeout(() => letDealerPlay(state.player, state.dealer), 380);
    timers.current.push(id);
  }, [draw, finish, letDealerPlay, state.dealer, state.phase, state.player]);

  const start = useCallback(() => {
    clearTimers();
    waiting.current = false;
    advanceRequested.current = false;
    burnt.current = false;
    setBurntHand(false);
    handStarted.current = null;
    random.current = seededRandom(Date.now());
    shoe.current = makeShoe(random.current);
    setState(deal(0));
  }, [clearTimers, deal]);

  const leave = useCallback(() => {
    clearTimers();
    setState(empty);
  }, [clearTimers]);

  /** Called once the board has taken its move: deal the next hand. */
  const advance = useCallback(() => {
    if (!waiting.current) {
      advanceRequested.current = true;
      return;
    }
    waiting.current = false;
    setState((s) => deal(s.index + 1));
  }, [deal]);

  /** Called when the board is finished, so the clock settles at zero for the hand. */
  const stopClock = useCallback(() => {
    setState((s) => ({ ...s, remaining: 0 }));
  }, []);

  /** The minute covers the decision and the pawn move it earns. */
  useEffect(() => {
    if (paused) return;
    if (!handStarted.current || handStarted.current.index !== state.index) {
      handStarted.current = { index: state.index, at: performance.now() };
    }
    const startedAt = handStarted.current.at;
    const id = window.setInterval(() => {
      const left = Math.max(0, SECONDS - (performance.now() - startedAt) / 1000);
      setState((s) => ({ ...s, remaining: left }));
      if (left > 0) return;
      window.clearInterval(id);
      burnt.current = true;
      setBurntHand(true);
      if (phaseRef.current === 'deciding') answer('stand');
    }, 100);
    return () => window.clearInterval(id);
  }, [paused, state.index, answer]);

  // the hand is held open until the table has taken its move, then the next one deals
  useEffect(() => {
    if (state.phase !== 'verdict') return;
    if (waiting.current) return;
    if (!hold.current && !advanceRequested.current) return;
    if (hold.current && !advanceRequested.current) {
      waiting.current = true;
      return;
    }
    if (advanceRequested.current) {
      advanceRequested.current = false;
      waiting.current = false;
      setState((s) => deal(s.index + 1));
    }
  }, [deal, state.phase]);

  return {
    state,
    start,
    leave,
    answer,
    advance,
    stopClock,
    burnt: burntHand,
    isNaturalHole: false,
  };
}
