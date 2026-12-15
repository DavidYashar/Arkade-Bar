import { describe, expect, it } from "vitest";

import {
  COLS,
  ROWS,
  TO_WIN,
  applyMove,
  colOf,
  dealerMove,
  direction,
  homeCount,
  homeRow,
  idx,
  legalMoves,
  rowOf,
  startBoard,
  startRow,
  winnerOf,
  type Cell,
  type Side,
} from "./chess";

const at = (board: Cell[], row: number, col: number) => board[idx(row, col)];

describe("the board", () => {
  it("is six rows by eight columns with eight pawns a side", () => {
    const board = startBoard();
    expect(board).toHaveLength(ROWS * COLS);
    const white = board.filter((c) => c?.side === "W").length;
    const black = board.filter((c) => c?.side === "B").length;
    expect(white).toBe(8);
    expect(black).toBe(8);
  });

  it("puts white on top and black on the bottom", () => {
    const board = startBoard();
    for (let col = 0; col < COLS; col += 1) {
      expect(at(board, 0, col)?.side).toBe("W");
      expect(at(board, ROWS - 1, col)?.side).toBe("B");
    }
  });

  it("marches the sides towards each other", () => {
    expect(direction("W")).toBe(1);
    expect(direction("B")).toBe(-1);
    expect(homeRow("W")).toBe(ROWS - 1);
    expect(homeRow("B")).toBe(0);
    expect(startRow("W")).toBe(0);
    expect(startRow("B")).toBe(ROWS - 1);
  });
});

describe("pawn moves", () => {
  it("offers each opening pawn the squares in front of it, never a double step", () => {
    const board = startBoard();
    // eight pawns, each reaching every square in front of it — more than one apiece
    expect(legalMoves(board, "W").length).toBeGreaterThanOrEqual(8);
    expect(legalMoves(board, "B")).toHaveLength(legalMoves(board, "W").length);
    for (const move of legalMoves(board, "W")) {
      expect(rowOf(move.to) - rowOf(move.from)).toBe(1);
      expect(Math.abs(colOf(move.to) - colOf(move.from))).toBeLessThanOrEqual(1);
    }
    for (const move of legalMoves(board, "B")) {
      expect(rowOf(move.from) - rowOf(move.to)).toBe(1);
      expect(Math.abs(colOf(move.to) - colOf(move.from))).toBeLessThanOrEqual(1);
    }
  });

  it("walks into the three squares in front of it, one step at a time", () => {
    const board = startBoard();
    const moved = applyMove(board, { from: idx(0, 0), to: idx(1, 0), capture: false });
    const moves = legalMoves(moved, "W").filter((m) => m.from === idx(1, 0));
    // straight ahead and beside it on the next row, never the row it stands on
    expect(moves.map((m) => m.to).sort((a, b) => a - b)).toEqual([idx(2, 0), idx(2, 1)].sort((a, b) => a - b));
    for (const move of moves) {
      expect(rowOf(move.to) - rowOf(move.from)).toBe(1);
      expect(Math.abs(colOf(move.to) - colOf(move.from))).toBeLessThanOrEqual(1);
    }
  });

  it("takes anything standing in front of it, nothing beside or behind", () => {
    const board: Cell[] = new Array(ROWS * COLS).fill(null);
    board[idx(2, 3)] = { side: "B", id: 1 };
    board[idx(1, 2)] = { side: "W", id: 2 };
    board[idx(1, 3)] = { side: "W", id: 3 };
    board[idx(1, 4)] = { side: "W", id: 4 };
    board[idx(2, 2)] = { side: "W", id: 5 };
    board[idx(3, 3)] = { side: "W", id: 6 };
    const captures = legalMoves(board, "B").filter((m) => m.capture).map((m) => m.to).sort((a, b) => a - b);
    expect(captures).toEqual([idx(1, 2), idx(1, 3), idx(1, 4)].sort((a, b) => a - b));
    expect(captures).not.toContain(idx(2, 2));
    expect(captures).not.toContain(idx(3, 3));
  });

  it("cannot take its own pawn", () => {
    const board: Cell[] = new Array(ROWS * COLS).fill(null);
    board[idx(3, 3)] = { side: "B", id: 1 };
    board[idx(2, 2)] = { side: "B", id: 2 };
    expect(legalMoves(board, "B").filter((m) => m.capture)).toHaveLength(0);
  });

  it("locks a pawn that is home", () => {
    const board: Cell[] = new Array(ROWS * COLS).fill(null);
    board[idx(0, 2)] = { side: "B", id: 1 };
    expect(legalMoves(board, "B")).toHaveLength(0);
  });
});

describe("winning", () => {
  const withHome = (side: Side, count: number): Cell[] => {
    const board: Cell[] = new Array(ROWS * COLS).fill(null);
    for (let i = 0; i < count; i += 1) board[idx(homeRow(side), i)] = { side, id: i };
    return board;
  };

  it("needs four home and not three", () => {
    expect(homeCount(withHome("B", 3), "B")).toBe(3);
    expect(winnerOf(withHome("B", 3))).toBeNull();
    expect(homeCount(withHome("B", 4), "B")).toBe(4);
    expect(winnerOf(withHome("B", 4))).toBe("B");
    expect(winnerOf(withHome("W", TO_WIN))).toBe("W");
  });

  it("counts only pawns on the far row", () => {
    const board: Cell[] = new Array(ROWS * COLS).fill(null);
    board[idx(1, 0)] = { side: "B", id: 1 };
    expect(homeCount(board, "B")).toBe(0);
    const home = applyMove(board, { from: idx(1, 0), to: idx(0, 0), capture: false });
    expect(homeCount(home, "B")).toBe(1);
  });
});

describe("the dealer", () => {
  it("takes a free pawn in preference to pushing", () => {
    const board: Cell[] = new Array(ROWS * COLS).fill(null);
    board[idx(2, 3)] = { side: "W", id: 1 };
    board[idx(3, 3)] = { side: "B", id: 2 };
    const move = dealerMove(board);
    expect(move?.capture).toBe(true);
    expect(move?.to).toBe(idx(3, 3));
  });

  it("pushes its most advanced pawn when nothing can be taken", () => {
    const board: Cell[] = new Array(ROWS * COLS).fill(null);
    board[idx(2, 1)] = { side: "W", id: 1 };
    board[idx(0, 4)] = { side: "W", id: 2 };
    const move = dealerMove(board);
    expect(rowOf(move!.to)).toBe(3);
    expect(Math.abs(colOf(move!.to) - 1)).toBeLessThanOrEqual(1);
  });

  it("has nothing to do with no pawns left", () => {
    const board: Cell[] = new Array(ROWS * COLS).fill(null);
    expect(dealerMove(board)).toBeNull();
  });
});
