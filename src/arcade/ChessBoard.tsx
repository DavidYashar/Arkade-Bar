import { useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import { RepeatWrapping } from 'three';
import { PawnBoard } from './Pawns';
import { ChessHuds } from './ChessHud';
import { COLS, ROWS } from '@/games/pawn-blackjack/chess';
import type { Cell, Move } from '@/games/pawn-blackjack/chess';

/**
 * The pawn board.
 *
 * Only the dark squares are laid down. The light ones are the oak table itself, so the
 * checker is inlay rather than a printed sheet: nothing sits on the right half except
 * these sixty-four… thirty-two squares.
 */

export const BOARD = {
  rows: ROWS,
  cols: COLS,
  /** Square size in metres: 8 × 165 mm = 1.32 m, filling the half edge to edge. */
  square: 0.165,
  /** How far a square stands proud of the table's surface. */
  lift: 0.0016,
} as const;

const DARK = '#432a15';

export function ChessBoard({ board, options, onPlay, showHints = false, whiteHome = 0, blackHome = 0, whiteKills = 0, blackKills = 0 }: {
  board: Cell[];
  options: Move[];
  onPlay: (move: Move) => void;
  showHints?: boolean;
  whiteHome?: number;
  blackHome?: number;
  whiteKills?: number;
  blackKills?: number;
}) {
  const oak = useTexture('/textures/board-oak.jpg');

  useMemo(() => {
    oak.wrapS = RepeatWrapping;
    oak.wrapT = RepeatWrapping;
    oak.anisotropy = 8;
    oak.repeat.set(0.5, 0.5);
  }, [oak]);

  const halfRows = (ROWS * BOARD.square) / 2;
  const halfCols = (COLS * BOARD.square) / 2;
  const cells = useMemo(() => {
    const out: { x: number; z: number }[] = [];
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        // the light squares are the table showing through, so they are not drawn
        if ((row + col) % 2 === 0) continue;
        out.push({
          x: halfRows - BOARD.square / 2 - row * BOARD.square,
          z: -halfCols + BOARD.square / 2 + col * BOARD.square,
        });
      }
    }
    return out;
  }, [halfRows, halfCols]);

  return (
    <group>
      {/* a slight dark line along the top and bottom edges only */}
      {[halfRows - 0.004, -halfRows + 0.004].map((x) => (
        <mesh key={`edge-${x}`} rotation={[-Math.PI / 2, 0, 0]} position={[x, BOARD.lift + 0.0008, 0]}>
          <planeGeometry args={[0.008, halfCols * 2]} />
          <meshStandardMaterial color="#0a0705" roughness={0.6} metalness={0} />
        </mesh>
      ))}

      <ChessHuds whiteHome={whiteHome} blackHome={blackHome} whiteKills={whiteKills} blackKills={blackKills} />
      <PawnBoard board={board} options={options} onPlay={onPlay} showHints={showHints} />

      {cells.map(({ x, z }) => (
        <mesh key={`${x}:${z}`} rotation={[-Math.PI / 2, 0, 0]} position={[x, BOARD.lift, z]}>
          <planeGeometry args={[BOARD.square * 0.998, BOARD.square * 0.998]} />
          <meshStandardMaterial
            map={oak}
            color={DARK}
            roughness={0.38}
            metalness={0.03}
            emissive="#120b04"
            emissiveIntensity={0.3}
          />
        </mesh>
      ))}
    </group>
  );
}
