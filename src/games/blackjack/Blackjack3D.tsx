import { useMemo, useRef } from 'react';
import { RoundedBox, useGLTF, useTexture } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { DoubleSide } from 'three';
import type { Group } from 'three';
import type { Rank } from './strategy';
import { cardArt, BACK_ART, SUITS } from './deck';
import { playSlide } from '@/lib/sfx';
import { ranksOf } from './shoe';
import { readHand } from './strategy';
import type { BlackjackState } from './useBlackjack';
import { BLACKJACK_AT } from '@/arcade/colliders';
import { BJ_ZONE_Z } from '@/arcade/ParlourTable';

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
for (const rank of RANKS) {
  for (const suit of SUITS) useTexture.preload(`/cards/${rank}${suit}.webp`);
}
useTexture.preload('/cards/back.webp');

export const CARD_W = 0.188;
export const CARD_H = 0.263;
/** The table's floor position, owned by the bar layout so the scene and the seat agree. */
export const BLACKJACK_TABLE_XZ = BLACKJACK_AT;
const TABLE_Y = 0.862;

/**
 * Where a card comes from, and how long it takes to land. The shoe has to sit inside
 * the seated camera's frame, or a card spends its flight off screen and simply appears
 * on the felt. Straight down from 2.15 with a 90 degree lens, the felt is visible from
 * z 0.8 to 3.2 at card height, so the shoe sits just inside that edge.
 */
const SHOE: [number, number, number] = [-.62, 0.95, -.62];
/**
 * A portrait phone sees about half a metre either side of the felt at card height,
 * so the shoe moves in. Otherwise a card spends its whole flight off screen and
 * simply appears on the table.
 */
const SHOE_NARROW: [number, number, number] = [-.5, 0.95, -.46];
export const DEAL_S = 0.32;

/** When the player's n-th card leaves the shoe, in seconds. The opening pair is
 * spaced so the deal reads player, dealer, player, dealer; a hit card flies at once. */



type CardProps = {
  rank: Rank;
  suit: 'S' | 'H' | 'D' | 'C';
  down?: boolean;
  target: [number, number, number];
  delay: number;
  shoe: [number, number, number];
  tilt?: number;
};

/** Flies a card in from the shoe, with an arc and a settling twist. */
function useDeal(root: React.RefObject<Group | null>, target: [number, number, number], delay: number, shoe: [number, number, number], tilt = 0) {
  const startedAt = useRef<number | null>(null);
  const sounded = useRef(false);
  useFrame((state) => {
    const node = root.current;
    if (!node) return;
    if (startedAt.current === null) startedAt.current = state.clock.elapsedTime + delay;
    const elapsed = state.clock.elapsedTime - startedAt.current;
    // A card that has not been dealt yet must not sit at the shoe waiting: hide it
    // until its turn, then let it fly.
    node.visible = elapsed >= 0;
    if (elapsed < 0) return;
    if (!sounded.current) {
      sounded.current = true;
      // the sound of a card set down on the table, once per card, as it leaves the shoe
      playSlide(0.7);
    }
    const t = Math.min(1, Math.max(0, elapsed / DEAL_S));
    const eased = 1 - (1 - t) ** 4;
    node.position.set(
      shoe[0] + (target[0] - shoe[0]) * eased,
      shoe[1] + (target[1] - shoe[1]) * eased + Math.sin(Math.PI * t) * 0.12,
      shoe[2] + (target[2] - shoe[2]) * eased,
    );
    node.rotation.set(-Math.PI / 2, 0, tilt + (1 - eased) * 0.6);
  });
}

function Card({ rank, suit, down, target, delay, shoe, tilt = 0 }: CardProps) {
  const url = down ? BACK_ART : (cardArt({ rank, suit }) ?? BACK_ART);
  const texture = useTexture(url);
  const root = useRef<Group>(null);
  useDeal(root, target, delay, shoe, tilt);

  return (
    <group ref={root}>
      <mesh castShadow>
        <planeGeometry args={[CARD_W, CARD_H]} />
        <meshStandardMaterial map={texture} roughness={0.94} metalness={0} shadowSide={DoubleSide} />
      </mesh>
    </group>
  );
}

/** The hole card: flies in face down, then turns over on the felt when revealed. */
function HoleCard({ rank, suit, down, target, delay, shoe, tilt = 0 }: CardProps) {
  const face = useTexture(cardArt({ rank, suit }) ?? BACK_ART);
  const back = useTexture(BACK_ART);
  const root = useRef<Group>(null);
  const flip = useRef<Group>(null);
  const landed = useRef<number | null>(null);
  useDeal(root, target, delay, shoe, tilt);

  useFrame((state) => {
    const node = flip.current;
    if (!node) return;
    if (down) {
      node.rotation.x = 0;
      landed.current = null;
      return;
    }
    if (landed.current === null) landed.current = state.clock.elapsedTime;
    // a beat, then a clean half turn
    const t = Math.min(1, Math.max(0, (state.clock.elapsedTime - landed.current - 0.12) / 0.26));
    node.rotation.x = Math.PI * (1 - (1 - t) ** 3);
  });

  return (
    <group ref={root}>
      <group ref={flip}>
        <mesh castShadow>
          <planeGeometry args={[CARD_W, CARD_H]} />
          <meshStandardMaterial map={back} roughness={0.94} metalness={0} shadowSide={DoubleSide} />
        </mesh>
        <mesh rotation={[Math.PI, 0, 0]}>
          <planeGeometry args={[CARD_W, CARD_H]} />
          <meshStandardMaterial map={face} roughness={0.94} metalness={0} />
        </mesh>
      </group>
    </group>
  );
}

/** Three to a row for each side, so a nine card hand stacks three deep, never four. */
const PER_ROW = 3;
const SPACING = 0.194;
const ROW_OVERLAP = 0.12;

/**
 * Cards sit three to a row, anchored so the second card is always at the centre:
 * the first sits half a step to its left, and adding a third never shifts the pair.
 * A fourth card starts a new row further down the table, overlapping the first.
 */
function slot(index: number, baseZ: number): [number, number, number] {
  const row = Math.floor(index / PER_ROW);
  const col = index % PER_ROW;
  const x = (col - 1) * SPACING;
  const z = baseZ + row * ROW_OVERLAP;
  return [x, TABLE_Y + 0.004 + index * 0.0006, z];
}

const DIGIT_SEGMENTS = [
  'abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg',
  'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg',
] as const;

const SEGMENTS = [
  ['a', 0, .018, true],
  ['b', .011, .009, false],
  ['c', .011, -.009, false],
  ['d', 0, -.018, true],
  ['e', -.011, -.009, false],
  ['f', -.011, .009, false],
  ['g', 0, 0, true],
] as const;

/** A compact tabletop enclosure with a recessed seven-segment display. */
function DigitalDisplay({ value }: { value: number | string }) {
  const digits = String(value).split('');
  const width = Math.max(.094, digits.length * .032 + .022);

  return (
    <group>
      <RoundedBox args={[width, .014, .065]} radius={.004} smoothness={3} position={[0, .007, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#30241b" metalness={.55} roughness={.35} />
      </RoundedBox>
      <RoundedBox args={[width - .010, .003, .055]} radius={.0014} smoothness={2} position={[0, .014, 0]}>
        <meshStandardMaterial color="#ae884b" metalness={.65} roughness={.34} />
      </RoundedBox>
      <RoundedBox args={[width - .017, .002, .049]} radius={.0009} smoothness={2} position={[0, .0154, 0]}>
        <meshBasicMaterial color="#0e1110" />
      </RoundedBox>
      <group position={[0, .0166, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        {digits.map((digit, index) => (
          <group key={index} position={[(index - (digits.length - 1) / 2) * .032, 0, 0]}>
            {digit === ':' ? [-.006, .006].map((y) => (
              <mesh key={y} position={[0, y, 0]}>
                <planeGeometry args={[.004, .004]} />
                <meshBasicMaterial color="#ffc86c" toneMapped={false} />
              </mesh>
            )) : SEGMENTS.map(([name, x, y, horizontal]) => (
              <mesh key={name} position={[x, y, 0]}>
                <planeGeometry args={horizontal ? [.017, .0031] : [.0031, .0135]} />
                <meshBasicMaterial color={DIGIT_SEGMENTS[Number(digit)]?.includes(name) ? '#ffc86c' : '#30251a'} toneMapped={false} />
              </mesh>
            ))}
          </group>
        ))}
      </group>
    </group>
  );
}
export function BlackjackCards({ state }: { state: BlackjackState }) {
  const size = useThree(({ size: viewport }) => viewport);



  if (state.phase === 'idle') return null;

  const seconds = Math.max(0, Math.ceil(state.remaining));
  const countdown = String(seconds).padStart(2, '0');

  const narrow = size.width / Math.max(1, size.height) < 0.9;
  const shoe = narrow ? SHOE_NARROW : SHOE;
  const total = (cards: typeof state.player) => cards.reduce(
    (sum, card) => sum + Math.min(10, card.rank === 'A' ? 11 : card.rank === 'K' || card.rank === 'Q' || card.rank === 'J' ? 10 : Number(card.rank)),
    0,
  );

  return (
    <group position={[BLACKJACK_TABLE_XZ[0], 0, BLACKJACK_TABLE_XZ[1] + BJ_ZONE_Z]} rotation={[0, -Math.PI / 2, 0]}>
      <group position={[-BJ_ZONE_Z, TABLE_Y + .004, -.735]} scale={1.65}>
        <DigitalDisplay value={countdown} />
      </group>
      {state.dealer.map((card, i) => (
        <Card
          key={`${state.index}-d-${i}-${card.rank}${card.suit}`}
          rank={card.rank}
          suit={card.suit}
          target={slot(i, -0.42)}
          delay={state.waitDealer && i === state.dealer.length - 1 ? 0.5 : 0}
          shoe={shoe}
          tilt={(i % 2 === 0 ? -1 : 1) * 0.03}
        />
      ))}

      {/* each hand's total, centred above its own row */}
      <group position={[0.595, TABLE_Y + 0.004, -0.48]} scale={1.2}>
        <DigitalDisplay value={readHand(ranksOf(state.dealer)).total} />
      </group>
      <group position={[0.595, TABLE_Y + 0.004, 0.48]} scale={1.2}>
        <DigitalDisplay value={readHand(ranksOf(state.player)).total} />
      </group>

      {state.player.map((card, i) => (
        <Card
          key={`${state.index}-p-${i}-${card.rank}${card.suit}`}
          rank={card.rank}
          suit={card.suit}
          target={slot(i, 0.44)}
          delay={0}
          shoe={shoe}
          tilt={(i % 2 === 0 ? -1 : 1) * 0.03}
        />
      ))}
    </group>
  );
}
