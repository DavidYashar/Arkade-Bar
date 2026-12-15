import { useMemo } from 'react';

import { BOARD } from './ChessBoard';
import { ROWS } from '@/games/pawn-blackjack/chess';

/**
 * The scoreboard panel for one side of the board.
 *
 * A slim brass-edged rail lying on the chess half, one at each edge: the dealer's along
 * the far edge, the player's along the near edge. Eight digital lights in two groups of
 * four, a little apart:
 *
 *   left group   how many pieces have reached the far end  — they light one by one in gold
 *   right group  how many captures have been made          — they light one by one in red
 */

const PANEL = {
  length: 0.60, // along z
  depth: 0.115, // along x
  height: 0.012,
  /** Size of one light. */
  led: 0.060,
  /** How far a light sits from the panel's centre line, in two groups. */
  /** Distance from the middle to the centre of each group of four. */
  gap: 0.16,
  spacing: 0.062,
} as const;

/** Eight positions along the panel: four on the left, four on the right, split by a gap. */
function lightPositions(): number[] {
  // each group is centred a fixed distance either side of the middle, so the two groups
  // can never reach into one another however the spacing is tuned
  const left = [0, 1, 2, 3].map((i) => -PANEL.gap - PANEL.spacing * 1.5 + i * PANEL.spacing);
  const right = [0, 1, 2, 3].map((i) => PANEL.gap - PANEL.spacing * 1.5 + i * PANEL.spacing);
  return [...left, ...right];
}

export function ChessHud({
  home,
  kills,
  x,
}: {
  /** Pieces home, 0..4. */
  home: number;
  /** Captures made, 0..4 (five wins, but only four lights). */
  kills: number;
  /** Where the panel lies along x: positive towards the far edge, negative towards the near. */
  x: number;
}) {
  const positions = useMemo(lightPositions, []);
  const homeOn = Math.max(0, Math.min(4, home));
  const killOn = Math.max(0, Math.min(4, kills));

  return (
    <group position={[x, BOARD.lift, 0]}>
      {/* the rail itself */}
      <mesh castShadow receiveShadow position={[0, PANEL.height / 2, 0]}>
        <boxGeometry args={[PANEL.depth, PANEL.height, PANEL.length]} />
        <meshStandardMaterial color="#120f0b" roughness={0.42} metalness={0.35} />
      </mesh>
      {/* a brass lip at each end, so it reads as fitted to the board */}
      {[-1, 1].map((end) => (
        <mesh key={end} position={[0, PANEL.height / 2, end * (PANEL.length / 2 + 0.006)]}>
          <boxGeometry args={[PANEL.depth + 0.008, PANEL.height + 0.002, 0.01]} />
          <meshStandardMaterial color="#caa24a" roughness={0.34} metalness={0.92} />
        </mesh>
      ))}

      {positions.map((z, i) => {
        const isHome = i < 4;
        const on = isHome ? i < homeOn : i - 4 < killOn;
        const lit = isHome ? '#ffd66b' : '#ff5a3c';
        const dark = isHome ? '#2a2416' : '#2a1512';
        return (
          <mesh key={i} position={[0, PANEL.height + 0.001, z]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[PANEL.led, PANEL.led]} />
            <meshBasicMaterial
              color={on ? lit : dark}
              toneMapped={false}
              transparent
              opacity={on ? 1 : 0.55}
            />
          </mesh>
        );
      })}
    </group>
  );
}

/** Both panels, in the chess half's own coordinates. */
export function ChessHuds({
  whiteHome,
  blackHome,
  whiteKills,
  blackKills,
}: {
  whiteHome: number;
  blackHome: number;
  whiteKills: number;
  blackKills: number;
}) {
  const edge = (ROWS * BOARD.square) / 2 + 0.24;
  return (
    <group>
      {/* the dealer's panel along the far edge, the player's along the near edge */}
      <ChessHud home={whiteHome} kills={whiteKills} x={edge} />
      <ChessHud home={blackHome} kills={blackKills} x={-edge} />
    </group>
  );
}
