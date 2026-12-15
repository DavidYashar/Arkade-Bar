import { useCallback, useMemo, useState } from 'react';

import {
  TO_WIN,
  applyMove,
  dealerMove,
  homeCount,
  legalMoves,
  startBoard,
  winnerOf,
  type Cell,
  type Move,
  type Side,
} from './chess';
import type { Outcome } from '@/games/blackjack/shoe';
import { playPawn } from '@/lib/sfx';

/**
 * The pawn race, driven by the blackjack results.
 *
 * A won hand moves a pawn once, a lost hand hands the dealer its own
 * move, and a push moves nobody. The first side with four pawns home takes the game.
 */

export type ChessTurn = { side: 'B' | 'W'; left: number };

/** Captures a side must have made, and pieces it must have home, to win. */
export const CAPTURES_TO_WIN = 4;

/**
 * A side wins with either: four of the other side taken, OR four of its own pieces on the
 * far rank. The first to do one of them takes the match.
 */
function judge(board: Cell[], captures: { B: number; W: number }): Side | null {
  if (captures.B >= CAPTURES_TO_WIN || homeCount(board, 'B') >= TO_WIN) return 'B';
  if (captures.W >= CAPTURES_TO_WIN || homeCount(board, 'W') >= TO_WIN) return 'W';
  return null;
}

export function useChess() {
  const [board, setBoard] = useState<Cell[]>(() => startBoard());
  const [turn, setTurn] = useState<ChessTurn | null>(null);
  const [captures, setCaptures] = useState({ B: 0, W: 0 });
  const [log, setLog] = useState<string[]>([]);

  const blackHome = useMemo(() => homeCount(board, 'B'), [board]);
  const whiteHome = useMemo(() => homeCount(board, 'W'), [board]);
  // Derived from the board rather than set at move time: the match is over exactly when
  // the board says so, whichever move — or which side's move — got it there.
  const winner = useMemo(() => judge(board, captures), [board, captures]);

  /** Turn a settled hand into moves. */
  const award = useCallback((result: Outcome | null) => {
    if (winner) return;
    if (result === 'win') setTurn({ side: 'B', left: 1 });
    else if (result === 'lose') setTurn({ side: 'W', left: 1 });
    else setTurn(null);
  }, [winner]);

  /** The player's move, from the board. */
  const play = useCallback((move: Move) => {
    if (winner || turn?.side !== 'B') return;
    const next = applyMove(board, move);
    setBoard(next);
    playPawn(move.capture ? 0.85 : 0.6);
    const taken = move.capture ? { ...captures, B: captures.B + 1 } : captures;
    if (move.capture) setCaptures(taken);
    const won = judge(next, taken);
    if (won) {
      setTurn(null);
      return;
    }
    const left = turn.left - 1;
    setTurn(left > 0 ? { side: 'B', left } : null);
  }, [board, captures, turn, winner]);

  /** One move for the dealer, then the turn closes when its moves run out. */
  const dealerStep = useCallback(() => {
    if (winner || turn?.side !== 'W') return;
    const move = dealerMove(board);
    const next = move ? applyMove(board, move) : board;
    const taken = move?.capture ? { ...captures, W: captures.W + 1 } : captures;
    if (move) {
      setBoard(next);
      playPawn(move.capture ? 0.85 : 0.6);
      if (move.capture) setCaptures(taken);
      setLog((l) => [describe(board, move), ...l].slice(0, 5));
    }
    const won = judge(next, taken);
    if (won) {
      setTurn(null);
      return;
    }
    const left = turn.left - 1;
    setTurn(left > 0 ? { side: 'W', left } : null);
  }, [board, captures, turn, winner]);

  /** The player's legal moves right now, for highlighting. */
  const options = useMemo(
    () => (!winner && turn?.side === 'B' ? legalMoves(board, 'B') : []),
    [board, turn, winner],
  );

  /** Drop the turn without playing it: the minute ran out. */
  const discardTurn = useCallback(() => setTurn(null), []);

  const reset = useCallback(() => {
    setBoard(startBoard());
    setTurn(null);
    setCaptures({ B: 0, W: 0 });
    setLog([]);
  }, []);

  return {
    board,
    turn,
    winner,
    captures,
    capturesToWin: CAPTURES_TO_WIN,
    blackHome,
    whiteHome,
    toWin: TO_WIN,
    options,
    log,
    award,
    play,
    dealerStep,
    discardTurn,
    reset,
    /** True while somebody still owes the board a move. */
    pending: turn !== null,
  };
}

/** A short description of a move, for the little log under the board. */
function describe(board: Cell[], move: Move): string {
  const piece = board[move.from];
  const side = piece?.side === 'W' ? 'white' : 'black';
  return `${side} ${move.capture ? 'takes' : 'steps'}`;
}
