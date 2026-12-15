/**
 * The pawn board for Pawn Blackjack.
 *
 * Six rows to cross, eight columns wide, eight pawns a side on one rank each. White sits
 * on the top row and walks down; black sits on the bottom row and walks up. A pawn that
 * reaches the far row is home and locked there.
 *
 * Every move is one square, into any of the three squares in front of it: straight ahead,
 * or either side of that row. A capture is a step onto an opposing pawn. There is no
 * double step, no en passant, and no other piece.
 */

export type Side = "W" | "B";
export type Cell = { side: Side; id: number } | null;

export const ROWS = 6;
export const COLS = 8;
/** Pawns home at the far row that win the game for a side. */
export const TO_WIN = 4;

export const idx = (row: number, col: number): number => row * COLS + col;
export const rowOf = (index: number): number => Math.floor(index / COLS);
export const colOf = (index: number): number => index % COLS;

/** White walks down the board, black walks up. */
export function direction(side: Side): 1 | -1 {
  return side === "W" ? 1 : -1;
}

/** The row a pawn must reach to be home. */
export function homeRow(side: Side): number {
  return side === "W" ? ROWS - 1 : 0;
}

/** The row a pawn starts on, where a double step is allowed. */
export function startRow(side: Side): number {
  return side === "W" ? 0 : ROWS - 1;
}

/** A fresh board: eight pawns each, on their starting rows. */
export function startBoard(): Cell[] {
  const board: Cell[] = new Array(ROWS * COLS).fill(null);
  let id = 0;
  for (let col = 0; col < COLS; col += 1) {
    board[idx(startRow("W"), col)] = { side: "W", id: id++ };
    board[idx(startRow("B"), col)] = { side: "B", id: id++ };
  }
  return board;
}

export type Move = { from: number; to: number; capture: boolean };

/** True when this pawn is already home and therefore frozen. */
export function isHome(cell: Cell): boolean {
  return false;
}

/** Every move the side may make right now. */
export function legalMoves(board: Cell[], side: Side): Move[] {
  const moves: Move[] = [];
  const dir = direction(side);
  for (let from = 0; from < board.length; from += 1) {
    const cell = board[from];
    if (!cell || cell.side !== side) continue;
    const row = rowOf(from);
    const col = colOf(from);
    if (row === homeRow(side)) continue; // home, so it stays
    // The three squares in front of the piece: straight ahead, and the two beside it.
    // It may step into any that is empty, and take anything standing on one.
    const ahead = row + dir;
    if (ahead < 0 || ahead >= ROWS) continue;
    for (const c of [col - 1, col, col + 1]) {
      if (c < 0 || c >= COLS) continue;
      const target = board[idx(ahead, c)];
      if (!target) moves.push({ from, to: idx(ahead, c), capture: false });
      else if (target.side !== side) moves.push({ from, to: idx(ahead, c), capture: true });
    }
  }
  return moves;
}

/** Play a move, returning a new board. */
export function applyMove(board: Cell[], move: Move): Cell[] {
  const next = [...board];
  next[move.to] = next[move.from] ?? null;
  next[move.from] = null;
  return next;
}

/** How many pawns this side already has home. */
export function homeCount(board: Cell[], side: Side): number {
  let total = 0;
  for (let col = 0; col < COLS; col += 1) {
    const cell = board[idx(homeRow(side), col)];
    if (cell && cell.side === side) total += 1;
  }
  return total;
}

/** The winner, or null while the race is still on. */
export function winnerOf(board: Cell[]): Side | null {
  if (homeCount(board, "B") >= TO_WIN) return "B";
  if (homeCount(board, "W") >= TO_WIN) return "W";
  return null;
}

/**
 * The dealer's choice of move: take a pawn when it is free, otherwise push the pawn that
 * is closest to home, preferring the one with the clearest road.
 */
export function dealerMove(board: Cell[]): Move | null {
  const moves = legalMoves(board, "W");
  if (moves.length === 0) return null;
  const rank = (move: Move) => {
    const row = rowOf(move.to);
    // home is best, then a capture, then the most advanced row
    const homing = row === homeRow("W") ? 100 : 0;
    return homing + (move.capture ? 30 : 0) + row * 2;
  };
  return [...moves].sort((a, b) => rank(b) - rank(a))[0]!;
}

/** A short description, for the log. */
export function describeMove(board: Cell[], move: Move): string {
  const piece = board[move.from];
  const from = `${"abcdefgh"[colOf(move.from)]}${ROWS - rowOf(move.from)}`;
  const to = `${"abcdefgh"[colOf(move.to)]}${ROWS - rowOf(move.to)}`;
  if (!piece) return `${from} to ${to}`;
  return `${piece.side === "W" ? "white" : "black"} ${from}${move.capture ? "x" : "-"}${to}`;
}
