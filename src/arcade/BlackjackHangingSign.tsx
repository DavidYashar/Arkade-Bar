import { useMemo } from 'react';

import { BLACKJACK_TABLE_XZ } from '@/games/blackjack/Blackjack3D';
import { BlackjackNeon } from './ArcadeNeon';

/**
 * The blackjack neon, mounted flat on the wall above the table.
 *
 * It used to hang from the ceiling on chains inside a wooden board with a frame.
 * The tube art is the sign now: no board, no frame, no chain, just the light on
 * the brick above the table it advertises.
 */

/** The inner face of the right-hand wall, so the tubes sit proud of the brick. */
const WALL_X = 6.86;
const SIGN_Y = 2.28;
const WIDTH = 1.5;

export function BlackjackWallNeon() {
  const group = useMemo(
    () => ({ position: [WALL_X, SIGN_Y, BLACKJACK_TABLE_XZ[1]] as [number, number, number] }),
    [],
  );
  return (
    <group name="Blackjack wall neon" position={group.position} rotation={[0, -Math.PI / 2, 0]}>
      {/* offset keeps the two faces apart: the neon draws one plane per side */}
      <BlackjackNeon width={WIDTH} offset={0.012} />
    </group>
  );
}
