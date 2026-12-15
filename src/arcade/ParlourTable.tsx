import { useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import { ClampToEdgeWrapping, DoubleSide, RepeatWrapping } from 'three';

import { BLACKJACK_AT } from './colliders';
import { ChessBoard } from './ChessBoard';
import type { Cell, Move } from '@/games/pawn-blackjack/chess';

/**
 * The parlour table.
 *
 * A wide rectangle in place of the old round card table: blackjack on the left half and
 * the pawn board on the right, with a brass line between them. Walnut top, padded
 * leather rail, tapered legs with brass feet.
 *
 * The long side runs along X, across the room, because the seat looks straight down with
 * +X to the right of the screen: that is what makes one game left and the other right.
 * Everything hangs off BLACKJACK_AT, so the seat camera, the neon and the collision box
 * all keep their place.
 */

export const PARLOUR = {
  /** The long side, running along the wall: left to right in the seat's view. */
  length: 2.9,
  /** The short side, out from the wall towards the room. */
  depth: 1.9,
  /** The playing surface. Card code depends on this height. */
  top: 0.862,
  topThickness: 0.058,
  railWidth: 0.115,
  railHeight: 0.046,
  /** Each half sits one of these either side of the middle, along the long side. */
  zoneOffset: 0.675,
  /** One half's width: 8 × 165 mm squares exactly. */
  zoneLength: 1.32,
  zoneDepth: 1.67,
} as const;

/** Where the blackjack half sits: left of the seat's view, along the wall. */
export const BJ_ZONE_Z = -PARLOUR.zoneOffset;
/** Where the pawn board half sits: right of the seat's view, along the wall. */
export const CHESS_ZONE_Z = PARLOUR.zoneOffset;

const WALNUT = '#b98a5c';
const WALNUT_DARK = '#5d4029';
const LEATHER = '#2b2219';
/** The sheet is already the colour it should be, so the material barely tints it. */
const FELT = '#e9f0ea';
const BRASS = '#caa24a';

function Brass() {
  return <meshStandardMaterial color={BRASS} metalness={0.92} roughness={0.34} />;
}

/** A leg: tapered square shaft, brass collar under the apron and a brass foot. */
function Leg({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh castShadow position={[0, 0.36, 0]}>
        <cylinderGeometry args={[0.052, 0.034, 0.72, 4, 1]} />
        <meshStandardMaterial color={WALNUT_DARK} roughness={0.52} metalness={0} />
      </mesh>
      <mesh castShadow position={[0, 0.7, 0]}>
        <cylinderGeometry args={[0.058, 0.058, 0.05, 4, 1]} />
        <Brass />
      </mesh>
      <mesh castShadow position={[0, 0.028, 0]}>
        <cylinderGeometry args={[0.056, 0.062, 0.056, 4, 1]} />
        <Brass />
      </mesh>
    </group>
  );
}

export function ParlourTable({ receiveShadow = false, chess }: {
  receiveShadow?: boolean;
  chess?: {
    board: Cell[];
    options: Move[];
    onPlay: (move: Move) => void;
    showHints: boolean;
    whiteHome?: number;
    blackHome?: number;
    whiteKills?: number;
    blackKills?: number;
  };
}) {
  const felt = useTexture('/textures/felt-green.jpg');
  const walnut = useTexture('/textures/floor-walnut.webp');
  const oak = useTexture('/textures/board-oak.jpg');

  useMemo(() => {
    // The felt sheet is one continuous photograph of cloth: stretched once across the
    // half it has no seam. Tiling it was what drew a darker band down the middle.
    felt.wrapS = ClampToEdgeWrapping;
    felt.wrapT = ClampToEdgeWrapping;
    felt.repeat.set(1, 1);
    felt.anisotropy = 8;
    walnut.wrapS = RepeatWrapping;
    walnut.wrapT = RepeatWrapping;
    walnut.repeat.set(1.6, 1.2);
    walnut.anisotropy = 4;
    // the right half is one sheet of oak, stretched across it with no seam
    oak.wrapS = ClampToEdgeWrapping;
    oak.wrapT = ClampToEdgeWrapping;
    oak.repeat.set(1, 1);
    oak.anisotropy = 8;
  }, [felt, walnut, oak]);

  const halfL = PARLOUR.length / 2;
  const halfD = PARLOUR.depth / 2;
  const topY = PARLOUR.top - PARLOUR.topThickness / 2;
  const railY = PARLOUR.top + PARLOUR.railHeight / 2 - 0.004;
  const innerL = PARLOUR.length - PARLOUR.railWidth * 2;
  const innerD = PARLOUR.depth - PARLOUR.railWidth * 2;

  return (
    <group position={[BLACKJACK_AT[0], 0, BLACKJACK_AT[1]]}>
      {/* the top: one slab, walnut */}
      <mesh castShadow receiveShadow={receiveShadow} position={[0, topY, 0]}>
        <boxGeometry args={[PARLOUR.depth, PARLOUR.topThickness, PARLOUR.length]} />
        <meshStandardMaterial map={walnut} color={WALNUT} roughness={0.44} metalness={0.03} emissive="#1a0f06" emissiveIntensity={0.25} />
      </mesh>

      {/* a bevelled edge under the top, so the slab does not end in a razor */}
      <mesh position={[0, topY - PARLOUR.topThickness / 2 - 0.014, 0]}>
        <boxGeometry args={[PARLOUR.depth - 0.03, 0.032, PARLOUR.length - 0.03]} />
        <meshStandardMaterial color={WALNUT_DARK} roughness={0.5} />
      </mesh>

      {/* the two playing surfaces, dropped into the slab */}
      {[
        { z: BJ_ZONE_Z, isFelt: true },
        { z: CHESS_ZONE_Z, isFelt: false },
      ].map(({ z, isFelt }) => (
        <group key={z} position={[0, PARLOUR.top + 0.001, z]}>
          <mesh receiveShadow={receiveShadow} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[PARLOUR.zoneDepth, PARLOUR.zoneLength]} />
            <meshStandardMaterial
              map={isFelt ? felt : oak}
              color={isFelt ? FELT : '#e8d3af'}
              roughness={isFelt ? 0.98 : 0.42}
              metalness={isFelt ? 0 : 0.03}
              emissive={isFelt ? '#0a1a12' : '#1a1008'}
              emissiveIntensity={isFelt ? 0.55 : 0.3}
              side={DoubleSide}
            />
          </mesh>
          {/* the pawn board sits in the right-hand half, flush to the divider and the rail */}
          {!isFelt && chess && <ChessBoard {...chess} />}
        </group>
      ))}

      {/* the brass divider between the games */}
      <mesh position={[0, PARLOUR.top + 0.002, 0]}>
        <boxGeometry args={[innerD, 0.004, 0.03]} />
        <Brass />
      </mesh>

      {/* the padded rail, four bars, mitred at the corners */}
      {[
        { args: [PARLOUR.depth, PARLOUR.railHeight, PARLOUR.railWidth] as const, pos: [0, railY, halfL - PARLOUR.railWidth / 2] as const },
        { args: [PARLOUR.depth, PARLOUR.railHeight, PARLOUR.railWidth] as const, pos: [0, railY, -halfL + PARLOUR.railWidth / 2] as const },
        { args: [PARLOUR.railWidth, PARLOUR.railHeight, innerL] as const, pos: [halfD - PARLOUR.railWidth / 2, railY, 0] as const },
        { args: [PARLOUR.railWidth, PARLOUR.railHeight, innerL] as const, pos: [-halfD + PARLOUR.railWidth / 2, railY, 0] as const },
      ].map(({ args, pos }, i) => (
        <mesh key={i} castShadow receiveShadow={receiveShadow} position={pos as unknown as [number, number, number]}>
          <boxGeometry args={args as unknown as [number, number, number]} />
          <meshStandardMaterial color={LEATHER} roughness={0.52} metalness={0.04} />
        </mesh>
      ))}

      {/* the apron under the top */}
      <mesh castShadow receiveShadow={receiveShadow} position={[0, PARLOUR.top - PARLOUR.topThickness - 0.1, 0]}>
        <boxGeometry args={[PARLOUR.depth - 0.16, 0.18, PARLOUR.length - 0.16]} />
        <meshStandardMaterial map={walnut} color={WALNUT_DARK} roughness={0.5} metalness={0.02} />
      </mesh>
      <mesh position={[0, PARLOUR.top - PARLOUR.topThickness - 0.2, 0]}>
        <boxGeometry args={[PARLOUR.depth - 0.14, 0.014, PARLOUR.length - 0.14]} />
        <Brass />
      </mesh>

      {/* four legs, set in from the corners */}
      <Leg x={-halfD + 0.3} z={-halfL + 0.32} />
      <Leg x={halfD - 0.3} z={-halfL + 0.32} />
      <Leg x={-halfD + 0.3} z={halfL - 0.32} />
      <Leg x={halfD - 0.3} z={halfL - 0.32} />
    </group>
  );
}
