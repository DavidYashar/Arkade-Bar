import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import { BOARD } from './ChessBoard';
import { COLS, ROWS, colOf, rowOf, type Cell, type Move, type Side } from '@/games/pawn-blackjack/chess';

/** A low checker with a rounded rim and two concentric raised rings. */
const PROFILE: [number, number][] = [
  [0, 0],
  [.054, 0],
  [.057, .0015],
  [.059, .0045],
  [.059, .014],
  [.058, .017],
  [.056, .019],
  [.051, .019],
  [.050, .017],
  [.046, .017],
  [.045, .0195],
  [.043, .021],
  [.040, .021],
  [.038, .0195],
  [.037, .017],
  [.032, .017],
  [.031, .019],
  [.029, .0205],
  [.026, .0205],
  [.024, .019],
  [.023, .017],
  [0, .017],
];

export const PAWN_HEIGHT = .021;

const LIGHT = '#f4f2ed';
const DARK = '#68452d';

/** A square, in board space, measured from the board's centre. */
export function squareCentre(row: number, col: number): { x: number; z: number } {
  const halfRows = (ROWS * BOARD.square) / 2;
  const halfCols = (COLS * BOARD.square) / 2;
  return {
    // row 0 is the far rail, so it sits at +x: the seat looks down with +x at the top
    x: halfRows - BOARD.square / 2 - row * BOARD.square,
    z: -halfCols + BOARD.square / 2 + col * BOARD.square,
  };
}

const usePawnGeometry = () => useMemo(() => {
  const points = PROFILE.map(([radius, height]) => new THREE.Vector2(radius, height));
  return new THREE.LatheGeometry(points, 48);
}, []);

export function Pawn({ side, x, z, lift = 0 }: { side: Side; x: number; z: number; lift?: number }) {
  const geometry = usePawnGeometry();
  const dark = side === 'B';
  const piece = useRef<THREE.Group>(null);
  const initial = useRef<[number, number, number]>([x, BOARD.lift + lift, z]);
  const lastSquare = useRef({ x, z });
  const slide = useRef<{ fromX: number; fromZ: number; elapsed: number } | null>(null);

  useLayoutEffect(() => {
    const node = piece.current;
    const previous = lastSquare.current;
    if (!node) return;
    lastSquare.current = { x, z };
    if (!node) return;

    const forward = side === 'B' ? BOARD.square : -BOARD.square;
    const oneStep = Math.abs(x - previous.x - forward) < .00001
      && Math.abs(z - previous.z) <= BOARD.square + .00001;
    // A new game resets pieces directly to their starting squares.
    slide.current = oneStep ? { fromX: node.position.x, fromZ: node.position.z, elapsed: 0 } : null;
    node.position.y = BOARD.lift + lift;
    if (!oneStep) {
      node.position.x = x;
      node.position.z = z;
    }
  }, [x, z, lift, side]);

  useFrame((_, delta) => {
    const node = piece.current;
    const motion = slide.current;
    if (!node || !motion) return;

    motion.elapsed += delta;
    const t = Math.min(1, motion.elapsed / .38);
    const eased = t * t * (3 - 2 * t);
    node.position.x = THREE.MathUtils.lerp(motion.fromX, x, eased);
    node.position.z = THREE.MathUtils.lerp(motion.fromZ, z, eased);
    if (t === 1) slide.current = null;
  });

  return (
    <group ref={piece}>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial
          color={dark ? DARK : LIGHT}
          roughness={0.27}
          metalness={0.08}
        />
      </mesh>

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0006, 0]}>
        <circleGeometry args={[0.061, 32]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.42} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * The board's pieces, plus the invisible squares that make them playable: click a pawn,
 * then a highlighted square.
 */
export function PawnBoard({ board, options, onPlay, showHints }: {
  board: Cell[];
  options: Move[];
  onPlay: (move: Move) => void;
  showHints: boolean;
}) {
  const [picked, setPicked] = useState<number | null>(null);

  const movable = useMemo(() => new Set(options.map((m) => m.from)), [options]);
  const targets = useMemo(
    () => options.filter((m) => m.from === picked),
    [options, picked],
  );
  const capturedRows = (['W', 'B'] as const).map((side) => ({
    side,
    count: COLS - board.filter((cell) => cell?.side === side).length,
    x: (side === 'W' ? -1 : 1) * (ROWS * BOARD.square / 2 + .075),
  }));

  return (
    <group>
      {board.map((cell, index) => {
        if (!cell) return null;
        const { x, z } = squareCentre(rowOf(index), colOf(index));
        return <Pawn key={cell.id} side={cell.side} x={x} z={z} />;
      })}

      {capturedRows.flatMap(({ side, count, x }) =>
        Array.from({ length: count }, (_, slot) => (
          <Pawn key={`captured-${side}-${slot}`} side={side} x={x} z={squareCentre(0, COLS - 1 - slot).z} />
        )),
      )}

      {showHints && Array.from({ length: ROWS * COLS }, (_, index) => {
        const { x, z } = squareCentre(rowOf(index), colOf(index));
        const target = targets.find((m) => m.to === index);
        const canPick = movable.has(index);
        const pickedHere = picked === index;
        return (
          <group key={`hit${index}`} position={[x, BOARD.lift + 0.0004, z]}>
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              onClick={(event) => {
                event.stopPropagation();
                if (target) {
                  onPlay(target);
                  setPicked(null);
                  return;
                }
                setPicked(canPick ? index : null);
              }}
            >
              <planeGeometry args={[BOARD.square, BOARD.square]} />
              <meshBasicMaterial visible={false} />
            </mesh>
            {(pickedHere || target) && (
              <mesh position={[0, .001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[(BOARD.square - .014) / Math.SQRT2, (BOARD.square - .004) / Math.SQRT2, 4, 1, Math.PI / 4]} />
                <meshBasicMaterial color={pickedHere ? '#b87137' : '#f0bc85'} toneMapped={false} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}
