import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";


import { brickAudio } from './audio';
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import type { Mesh } from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { prepareRapier } from "@/lib/rapier";
import { BlurredBarFloor } from "@/arcade/BlurredBarFloor";
import { ReadySignal } from "@/arcade/ReadySignal";
import { MuteButton } from "@/arcade/MuteButton";
import { drawLcdBacklight, drawLcdDigits, lcdInk } from "@/arcade/lcd";

import { makeBallTexture, makeGlowTexture, makeOilTexture, makeShadowTexture } from './ball-skin';
import { makeBrickTextures } from './brick-skins';
import { makeWoodTextures } from './wood';
import { EndWall } from './EndWall';
import { BrickIntro } from './BrickIntro';

/**
 * Brick Blitz on a billiard table.
 *
 * The ball is a rigid body; the wall is a grid of bricks that crack, then burst, and a
 * fresh row arrives every ten seconds and pushes the wall toward the player. Clearing
 * the wall wins. Letting it cross the halfway line loses.
 */

const BED = { w: 2.24, d: 1.58, y: 0.78 };
const RAIL = 0.1;
const RAIL_H = 0.085;
const CUSHION = 0.045;

const FELT = "#1f6b45";
const FELT_DARK = "#175236";
const CLOTH_ROUGHNESS = 0.95;

const BRICK = { w: 0.16, h: 0.075, d: 0.075 };
const BRICK_COLS = 8;
const ROW_STEP = BRICK.d + 0.02;
const SPAWN_X = -0.98;
const START_ROWS = 5;
/** A new row every six seconds to begin with, and sooner as the wall is cleared. */
const ROW_SECONDS = 6;
const ROW_FLOOR = 2;
const ROW_STEP_BRICKS = 10;
const ROW_STEP_SECONDS = 2;
const rowIntervalFor = (destroyed: number) =>
  Math.max(ROW_FLOOR, ROW_SECONDS - ROW_STEP_SECONDS * Math.floor(destroyed / ROW_STEP_BRICKS));

import { hitDestroys, isAuraLive, takeAura, type Aura } from './aura';
import { GATE_CYCLE_MS, GATE_SLOTS, gateLift, nextSlot } from './gate';
import { BLAST_CAP, blastFrom, type Brick, type BrickKind } from './blast';

export { blastFrom };

/** A row is either the weighted mix or one of the fortress' own courses. */
type RowPlan = "noise" | "gate" | "battlement" | "portcullis" | "powder";

/** Structures arrive in this order, one every third row. */
const STRUCTURE_ORDER: RowPlan[] = ["gate", "battlement", "portcullis", "powder"];

/** Which course the row that arrives after serial rows will be. */
const planFor = (serial: number): RowPlan => {
  if (serial <= 0 || serial % 3 !== 0) return "noise";
  return STRUCTURE_ORDER[(serial / 3 - 1) % STRUCTURE_ORDER.length]!;
};


/** And shoves the ball along, which is the reward for standing near one. */
const KEG_BALL_BOOST = 1.28;

const BRICK_WEIGHTS: { kind: BrickKind; weight: number }[] = [
  { kind: "clay", weight: 52 },
  { kind: "stone", weight: 20 },
  { kind: "glass", weight: 10 },
  { kind: "keg", weight: 8 },
  { kind: "gold", weight: 6 },
  { kind: "iron", weight: 4 },
  { kind: "oil", weight: 9 },
];

const BRICK_HP: Record<BrickKind, number> = {
  clay: 1,
  glass: 1,
  keg: 1,
  gold: 1,
  stone: 2,
  iron: 3,
  oil: 1,
};

const BRICK_POINTS: Record<BrickKind, number> = {
  clay: 10,
  glass: 15,
  stone: 25,
  keg: 40,
  gold: 50,
  iron: 60,
  oil: 20,
};

interface BrickLook {
  roughness: number;
  metalness: number;
  bumpScale: number;
  opacity?: number;
  emissive?: string;
  emissiveIntensity?: number;
  envMapIntensity?: number;
}

const BRICK_LOOK: Record<BrickKind, BrickLook> = {
  clay: { roughness: 0.92, metalness: 0.02, bumpScale: 0.025 },
  stone: { roughness: 0.96, metalness: 0.03, bumpScale: 0.03 },
  keg: { roughness: 0.72, metalness: 0.35, bumpScale: 0.02 },
  gold: { roughness: 0.2, metalness: 1, bumpScale: 0.006, envMapIntensity: 1.4 },
  glass: {
    roughness: 0.06,
    metalness: 0,
    bumpScale: 0.012,
    opacity: 0.62,
    emissive: "#0d3540",
    emissiveIntensity: 0.35,
    envMapIntensity: 1.2,
  },
  iron: { roughness: 0.42, metalness: 0.95, bumpScale: 0.012, envMapIntensity: 1.1 },
  oil: { roughness: 0.07, metalness: 0.55, bumpScale: 0.008, envMapIntensity: 1.9 },
};

/** How each material comes apart. Colour, count, speed and life of its burst. */
const BURST: Record<
  BrickKind,
  { colors: string[]; count: number; speed: number; size: number; life: number; gravity: number }
> = {
  clay: {
    colors: ["#b0533a", "#8a3a2c", "#6d3524", "#c06343"],
    count: 14,
    speed: 1.5,
    size: 0.016,
    life: 0.62,
    gravity: 3.4,
  },
  stone: {
    colors: ["#7c7e82", "#5f6266", "#9a9da1"],
    count: 12,
    speed: 1.3,
    size: 0.018,
    life: 0.7,
    gravity: 4,
  },
  glass: {
    colors: ["#c9f2fb", "#8fdff0", "#63c6e0", "#ffffff"],
    count: 20,
    speed: 2.6,
    size: 0.011,
    life: 0.72,
    gravity: 2.2,
  },
  keg: {
    colors: ["#ff8a3d", "#ffd166", "#ff4d2e", "#3a2a22"],
    count: 18,
    speed: 2.2,
    size: 0.016,
    life: 0.55,
    gravity: 2.8,
  },
  gold: {
    colors: ["#ffe9a8", "#d8a53c", "#fff6d8", "#a97c1f"],
    count: 14,
    speed: 1.9,
    size: 0.013,
    life: 0.6,
    gravity: 3,
  },
  iron: {
    colors: ["#ffffff", "#ffd9a0", "#c8ccd2", "#8a8f96"],
    count: 16,
    speed: 2.4,
    size: 0.012,
    life: 0.8,
    gravity: 4.6,
  },
  oil: {
    colors: ["#0d0f12", "#1d232b", "#39424e", "#050607"],
    count: 12,
    speed: 1.0,
    size: 0.019,
    life: 0.85,
    gravity: 3.2,
  },
};

/** The aura brick's own burst: violet and white, so the prize reads as it breaks. */
const AURA_BURST = {
  colors: ["#f0e6ff", "#c39bff", "#8b5cf6", "#ffffff"],
  count: 22,
  speed: 2.3,
  size: 0.013,
  life: 0.78,
  gravity: 2.4,
};

const BOUNCE_BOOST: Record<BrickKind, number> = {
  clay: 1.12,
  stone: 1.15,
  keg: 1.15,
  gold: 1.18,
  glass: 1.24,
  iron: 1.3,
  oil: 1.04,
};

const BRICK_BOUNCE: Record<BrickKind, { restitution: number; friction: number }> = {
  clay: { restitution: 0.3, friction: 0.7 },
  stone: { restitution: 0.45, friction: 0.75 },
  glass: { restitution: 0.96, friction: 0.12 },
  keg: { restitution: 0.4, friction: 0.5 },
  gold: { restitution: 0.62, friction: 0.28 },
  iron: { restitution: 0.94, friction: 0.18 },
  oil: { restitution: 0.16, friction: 0.9 },
};

const HANDLER_BOOST = 1.2;
/**
 * Walls are registered in the boost table with this mark so the code can recognise a
 * cushion. It is deliberately falsy: a wall no longer adds speed, because a long rally
 * used to accelerate on every rail until the ball was rattling at the ceiling.
 */
const WALL_MARK = 0;

const BALL_R = 0.042;
/** The ball rides on the cloth: one height, for the whole game. */
const BALL_Y = BED.y + 0.02 + BALL_R;
/** Past this the ball has left the felt: the player missed it and the run is over. */
const DRAIN_X = BED.w / 2;
const FELT_TOP = BED.y + 0.02;
const BALL_SPEED = 3.8;
const MIN_SPEED = 3;
const MAX_SPEED = 7;

const HANDLER_X = 0.86;
/**
 * A side cushion never sends the ball back with less than this share of its speed along
 * the table, which is 37 degrees off the cushion. At 0.35 the angle was 20 degrees, so a
 * crossing advanced the ball only 0.59 m on a 2.24 m table and a shallow shot rattled
 * side to side four times before it went anywhere.
 */
const SIDE_MIN_X = 0.6;
const HANDLER_Y = FELT_TOP + 0.032;
const HANDLER_HALF = 0.23;

/** The comet: how many sparks trail the orb, and how far apart they sit. */
const TRAIL_POINTS = 26;
const TRAIL_LIFE = 0.26;

/** One brick in every five rows carries the aura, and taking it lights the ball. */
const AURA_ROW_EVERY = 5;

/** Oil on the ball: it runs at two thirds of its speed until this runs out. */
const OIL_MS = 5000;
const OIL_SLOW = 2 / 3;

/** The opening seconds of a run: the ball moves at a third of its pace. */
const WARM_MS = 3000;
/** Balls a run is given: one is spent every time the handler misses. */
const ROUNDS = 5;
const WARM_SLOW = 1 / 3;

/** The rising plate: the handler's length, half its thickness, two bricks tall. */
const GATE_LEN = HANDLER_HALF * 2;
const GATE_THICK = 0.035;
const GATE_H = BRICK.h * 2;



function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rowX = (row: number) => SPAWN_X + row * ROW_STEP;
const colZ = (col: number) => -((BRICK_COLS - 1) * (BRICK.w + 0.02)) / 2 + col * (BRICK.w + 0.02);

function weightedKind(random: () => number): BrickKind {
  const total = BRICK_WEIGHTS.reduce((sum, b) => sum + b.weight, 0);
  let r = random() * total;
  for (const b of BRICK_WEIGHTS) {
    r -= b.weight;
    if (r <= 0) return b.kind;
  }
  return "clay";
}

let nextId = 1;

/** A row of bricks at a given row index, with a weighted mix of materials. */
function buildRow(row: number, random: () => number, plan: RowPlan = "noise"): Brick[] {
  const out: Brick[] = [];
  const add = (col: number, kind: BrickKind, hp = BRICK_HP[kind]) => {
    out.push({ id: nextId++, kind, row, col, hp });
  };

  if (plan === "gate") {
    // A wrought gate: iron either side of one opening. The gap is the way through, and
    // the bars are only two hits deep because there are seven of them.
    const gap = 1 + Math.floor(random() * (BRICK_COLS - 2));
    for (let col = 0; col < BRICK_COLS; col += 1) {
      if (col === gap) continue;
      add(col, "iron", 2);
    }
    return out;
  }

  if (plan === "battlement") {
    // Stone merlons standing on clay, so the row is broken up rather than solid.
    for (let col = 0; col < BRICK_COLS; col += 1) {
      add(col, col % 2 === 0 ? "stone" : "clay", col % 2 === 0 ? 2 : 1);
    }
    return out;
  }

  if (plan === "portcullis") {
    // Iron bars with the gaps between them left open.
    for (let col = 1; col < BRICK_COLS; col += 2) add(col, "iron", 1);
    return out;
  }

  if (plan === "powder") {
    // A powder store, with clay around the barrels so the blast has something to eat.
    for (let col = 0; col < BRICK_COLS; col += 1) {
      add(col, col >= 2 && col <= 5 ? "keg" : "clay");
    }
    return out;
  }

  for (let col = 0; col < BRICK_COLS; col += 1) {
    add(col, weightedKind(random));
  }
  return out;
}

/** A blast shoves the ball along, capped like every other bounce. */
function boostBallOnBlast() {
  const ball = shared.ballBody;
  if (!ball) return;
  const v = ball.linvel();
  const speed = Math.hypot(v.x, v.z);
  if (speed < 0.05) return;
  const target = Math.min(MAX_SPEED, speed * KEG_BALL_BOOST);
  const k = target / speed;
  ball.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
}

/**
 * A row, with the aura brick marked if this is its row. The aura brick is always one hit,
 * so the prize is reachable whatever course it lands in.
 */
function makeRow(row: number, random: () => number, plan: RowPlan = "noise", aura = false): Brick[] {
  const out = buildRow(row, random, plan);
  if (aura && out.length > 0) {
    const pick = Math.floor(random() * out.length);
    out[pick] = { ...out[pick]!, aura: true, hp: 1 };
  }
  return out;
}

function makeWall(): Brick[] {
  const random = seeded(0x5b21c);
  const out: Brick[] = [];
  for (let row = 0; row < START_ROWS; row += 1) out.push(...makeRow(row, random));

  // The opening wall is generated from a fixed seed, and that seed happened to produce
  // no glass at all. Every material should be represented, so the opening row is dealt
  // one of each before the weighted mix fills the rest.
  const deal: BrickKind[] = ["clay", "stone", "glass", "keg", "gold", "iron", "oil"];
  deal.forEach((kind, i) => {
    if (i < out.length) out[i] = { ...out[i]!, kind, hp: BRICK_HP[kind] };
  });

  // The opening wall is five rows, so it owes the player one aura brick.
  const crown = Math.floor(random() * out.length);
  out[crown] = { ...out[crown]!, aura: true, hp: 1 };
  return out;
}

let brickMaterials: Record<BrickKind, THREE.MeshStandardMaterial> | null = null;

function getBrickMaterials(): Record<BrickKind, THREE.MeshStandardMaterial> {
  if (brickMaterials) return brickMaterials;
  const built = {} as Record<BrickKind, THREE.MeshStandardMaterial>;
  (Object.keys(BRICK_LOOK) as BrickKind[]).forEach((kind) => {
    const look = BRICK_LOOK[kind];
    const textures = makeBrickTextures(kind);
    built[kind] = new THREE.MeshStandardMaterial({
      map: textures.map,
      roughnessMap: textures.roughnessMap,
      bumpMap: textures.bumpMap,
      bumpScale: look.bumpScale,
      roughness: look.roughness,
      metalness: look.metalness,
      transparent: look.opacity !== undefined,
      opacity: look.opacity ?? 1,
      emissive: look.emissive ?? "#000000",
      emissiveIntensity: look.emissiveIntensity ?? 0,
      envMapIntensity: look.envMapIntensity ?? 0.7,
    });
  });
  brickMaterials = built;
  return built;
}

const shared = {
  handlerZ: 0,
  handlerBody: null as RAPIER.RigidBody | null,
  ballBody: null as RAPIER.RigidBody | null,
  /** The ball's aura: zero until an aura brick is taken. */
  aura: { until: 0 } as Aura,
  /** Where the plate last came up, and when it started to rise. */
  gate: { slot: GATE_SLOTS[1]!, startedAt: 0 },
  /** When the oil on the ball dries off. */
  oiledUntil: 0,
  /** When the run began, so the opening seconds can be played in slow motion. */
  startedAt: 0,
  /** The countdown label on the felt this frame. */
};

// ------------------------------------------------------------------ small pieces

function KegBands() {
  return (
    <>
      {[-0.045, 0.045].map((z) => (
        <mesh key={z} position={[BRICK.d / 2 - 0.001, 0, z]}>
          <boxGeometry args={[0.004, BRICK.h * 0.98, 0.014]} />
          <meshStandardMaterial color="#241713" roughness={0.55} metalness={0.55} />
        </mesh>
      ))}
    </>
  );
}

function Rivets() {
  return (
    <>
      {[
        [-0.045, -0.026],
        [0.045, -0.026],
        [-0.045, 0.026],
        [0.045, 0.026],
      ].map(([z, y]) => (
        <mesh key={`${z}${y}`} position={[BRICK.d / 2 - 0.001, y!, z!]}>
          <sphereGeometry args={[0.005, 10, 8]} />
          <meshStandardMaterial color="#9aa1a9" roughness={0.3} metalness={0.95} />
        </mesh>
      ))}
    </>
  );
}

/** Cracks appear as a brick takes damage. */
function Cracks({ level }: { level: number }) {
  const lines = [
    { y: 0.012, z: -0.03, len: 0.05, rot: 0.5 },
    { y: -0.014, z: 0.02, len: 0.045, rot: -0.7 },
    { y: 0.002, z: 0.05, len: 0.03, rot: 0.2 },
  ].slice(0, Math.min(level, 3));

  return (
    <>
      {lines.map((line, i) => (
        <mesh
          key={i}
          position={[BRICK.d / 2 + 0.001, line.y, line.z]}
          rotation={[0, 0, line.rot]}
        >
          <boxGeometry args={[0.002, 0.0025, line.len]} />
          <meshStandardMaterial color="#1b1310" roughness={0.9} />
        </mesh>
      ))}
    </>
  );
}

/** The aura brick's own material: violet stone, lit from inside. */
let auraMaterial: THREE.MeshStandardMaterial | null = null;

function getAuraMaterial(): THREE.MeshStandardMaterial {
  if (!auraMaterial) {
    auraMaterial = new THREE.MeshStandardMaterial({
      color: "#241539",
      emissive: "#a06bff",
      emissiveIntensity: 1.6,
      roughness: 0.34,
      metalness: 0.5,
    });
  }
  return auraMaterial;
}

/** A shell of light around the aura brick, breathing so it reads across a full wall. */
function AuraShell() {
  const shell = useRef<THREE.MeshBasicMaterial>(null);
  const crown = useRef<THREE.Mesh>(null);

  useFrame(() => {
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 1000 * 2.4);
    if (shell.current) shell.current.opacity = 0.14 + pulse * 0.22;
    if (crown.current) crown.current.scale.setScalar(0.96 + pulse * 0.12);
  });

  return (
    <mesh ref={crown}>
      <boxGeometry args={[BRICK.d * 1.16, BRICK.h * 1.3, BRICK.w * 1.14]} />
      <meshBasicMaterial
        ref={shell}
        color="#c39bff"
        transparent
        opacity={0.2}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </mesh>
  );
}

function BrickMesh({ brick }: { brick: Brick }) {
  const materials = useMemo(() => getBrickMaterials(), []);
  const maxHp = BRICK_HP[brick.kind];
  const damage = maxHp - brick.hp;

  return (
    <RoundedBox
      args={[BRICK.d, BRICK.h, BRICK.w]}
      radius={0.008}
      smoothness={2}
      position={[rowX(brick.row), BED.y + BRICK.h / 2, colZ(brick.col)]}
      castShadow
      receiveShadow
    >
      <primitive object={brick.aura ? getAuraMaterial() : materials[brick.kind]} attach="material" />
      {brick.aura ? <AuraShell /> : null}
      {!brick.aura && brick.kind === "keg" ? <KegBands /> : null}
      {!brick.aura && brick.kind === "iron" ? <Rivets /> : null}
      {!brick.aura && damage > 0 ? <Cracks level={damage} /> : null}
    </RoundedBox>
  );
}

/** A material-specific burst. Purely visual: it never damages neighbours. */
function Burst({ kind, x, z, aura = false }: { kind: BrickKind; x: number; z: number; aura?: boolean }) {
  const style = aura ? AURA_BURST : BURST[kind];
  const meshes = useRef<THREE.Mesh[]>([]);
  const elapsed = useRef(0);

  const parts = useMemo(() => {
    const random = seeded(Math.round((x + 5) * 1000) + Math.round((z + 5) * 977));
    return Array.from({ length: style.count }, () => ({
      dir: new THREE.Vector3(random() - 0.5, random() * 0.9 + 0.25, random() - 0.5).normalize(),
      speed: style.speed * (0.55 + random() * 0.9),
      size: style.size * (0.5 + random() * 0.9),
      color: style.colors[Math.floor(random() * style.colors.length)],
      spin: (random() - 0.5) * 14,
    }));
  }, [style, x, z]);

  useFrame((_, delta) => {
    elapsed.current += delta;
    const t = elapsed.current;
    parts.forEach((part, i) => {
      const mesh = meshes.current[i];
      if (!mesh) return;
      const damp = 1 - Math.min(1, t / style.life);
      mesh.position.set(
        x + part.dir.x * part.speed * t,
        BED.y + BRICK.h / 2 + part.dir.y * part.speed * t - style.gravity * t * t * 0.5,
        z + part.dir.z * part.speed * t,
      );
      mesh.rotation.x += part.spin * 0.02;
      mesh.rotation.z += part.spin * 0.015;
      mesh.scale.setScalar(Math.max(0.01, damp));
      (mesh.material as THREE.MeshStandardMaterial).opacity = Math.min(1, damp * 1.6);
    });
  });

  return (
    <group>
      {parts.map((part, i) => (
        <mesh
          key={i}
          ref={(m) => {
            if (m) meshes.current[i] = m;
          }}
          position={[x, BED.y + BRICK.h / 2, z]}
        >
          <boxGeometry args={[part.size, part.size, part.size]} />
          <meshStandardMaterial
            color={part.color}
            emissive={part.color}
            emissiveIntensity={kind === "keg" || kind === "iron" ? 1.2 : 0.35}
            roughness={0.5}
            metalness={kind === "gold" || kind === "iron" ? 0.9 : 0.1}
            transparent
          />
        </mesh>
      ))}
    </group>
  );
}


/** The hatch in the felt and the plate that rises out of it, on the same clock as its collider. */
function IronGate() {
  const plate = useRef<THREE.Mesh>(null);
  const front = useRef<THREE.Mesh>(null);
  const back = useRef<THREE.Mesh>(null);
  const iron = useMemo(() => getBrickMaterials().iron, []);

  useFrame(() => {
    const lift = gateLift(performance.now() - shared.gate.startedAt);
    const node = plate.current;
    if (node) {
      node.position.set(0, FELT_TOP - GATE_H / 2 + GATE_H * lift, shared.gate.slot);
      node.visible = lift > 0.002;
    }
    // The leaves slide apart as the plate comes up, and close behind it.
    if (front.current) front.current.position.x = -0.017 - lift * 0.07;
    if (back.current) back.current.position.x = 0.017 + lift * 0.07;
  });

  return (
    <group>
      {/* the slot it comes out of */}
      <mesh position={[0, FELT_TOP - 0.006, 0]} receiveShadow>
        <boxGeometry args={[0.082, 0.012, GATE_LEN + 0.9]} />
        <meshStandardMaterial color="#0e100d" roughness={0.9} metalness={0.35} />
      </mesh>
      {/* two steel leaves over it */}
      <mesh ref={front} position={[-0.017, FELT_TOP - 0.001, 0]} castShadow>
        <boxGeometry args={[0.034, 0.008, GATE_LEN + 0.9]} />
        <meshStandardMaterial color="#3b4148" roughness={0.4} metalness={0.85} />
      </mesh>
      <mesh ref={back} position={[0.017, FELT_TOP - 0.001, 0]} castShadow>
        <boxGeometry args={[0.034, 0.008, GATE_LEN + 0.9]} />
        <meshStandardMaterial color="#454b53" roughness={0.4} metalness={0.85} />
      </mesh>
      {/* the plate itself */}
      <mesh ref={plate} position={[0, FELT_TOP - GATE_H / 2, 0]} castShadow receiveShadow visible={false}>
        <boxGeometry args={[GATE_THICK, GATE_H, GATE_LEN]} />
        <primitive object={iron} attach="material" />
      </mesh>
    </group>
  );
}

/** A neutral room probe, so metal bricks have something to reflect. */
function EnvSetup() {
  const { gl, scene } = useThree();

  useEffect(() => {
    let disposed: THREE.Texture | null = null;
    void (async () => {
      const { RoomEnvironment } = await import(
        "three/examples/jsm/environments/RoomEnvironment.js"
      );
      const pmrem = new THREE.PMREMGenerator(gl);
      const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = env;
      scene.environmentIntensity = 0.2;
      disposed = env;
      pmrem.dispose();
    })();
    return () => {
      scene.environment = null;
      disposed?.dispose();
    };
  }, [gl, scene]);

  return null;
}

/** A phone looks straight down the bed, the far wall at the top. */
function BedCamera({ mobile }: { mobile: boolean }) {
  const camera = useThree(({ camera }) => camera);
  const { width, height } = useThree(({ size }) => size);
  useLayoutEffect(() => {
    if (!mobile || !width || !height) return;
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = width / height;
    const fov = (cam.fov * Math.PI) / 180;
    const visible = Math.max(2.6, 1.5 / aspect);
    const distance = visible / (2 * Math.tan(fov / 2));
    cam.position.set(0, BED.y + distance, 0);
    cam.up.set(-1, 0, 0);
    cam.lookAt(0, BED.y, 0);
    cam.updateProjectionMatrix();
  }, [mobile, camera, width, height]);
  return null;
}

/** The handler: the gilt bar the player moves near their end of the table. */
function Handler() {
  const { camera, gl } = useThree();
  const group = useRef<THREE.Group>(null);
  const gold = useMemo(() => getBrickMaterials().gold, []);

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -FELT_TOP), []);
  const pointer = useMemo(() => new THREE.Vector2(), []);
  const hit = useMemo(() => new THREE.Vector3(), []);

  const aim = (event: PointerEvent): boolean => {
    const rect = gl.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    return raycaster.ray.intersectPlane(plane, hit) !== null;
  };

  useEffect(() => {
    const element = gl.domElement;

    const onMove = (event: PointerEvent) => {
      if (!aim(event)) return;
      const limit = BED.d / 2 - HANDLER_HALF - 0.02;
      shared.handlerZ = THREE.MathUtils.clamp(hit.z, -limit, limit);
    };

    const onDown = () => {
      // The room's audio needs a gesture from the player. There is nothing else
      // on the click: the ball is put in play by the table itself, and the
      // handler only ever bounces it back.
      void brickAudio.unlock();
      if (import.meta.env.DEV) {
        const w = window as unknown as {
          __brick?: () => unknown;
          __brickAnalyser?: () => unknown;
          __brickPlay?: (kind: string) => void;
        };
        w.__brick = () => brickAudio.report;
        w.__brickAnalyser = () => brickAudio.analyse();
        w.__brickPlay = (kind) => brickAudio.brick(kind as never, false);
      }
    };

    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerdown", onDown);
    return () => {
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerdown", onDown);
    };
  }, [camera, gl, raycaster, plane, pointer, hit]);

  useFrame(() => {
    if (group.current) group.current.position.z = shared.handlerZ;
  });

  return (
    <group ref={group} position={[HANDLER_X, HANDLER_Y, 0]}>
      <RoundedBox
        args={[0.07, 0.055, HANDLER_HALF * 2]}
        radius={0.014}
        smoothness={2}
        castShadow
        receiveShadow
      >
        <primitive object={gold} attach="material" />
      </RoundedBox>
      <mesh position={[0, 0.03, 0]}>
        <boxGeometry args={[0.074, 0.008, HANDLER_HALF * 2 + 0.002]} />
        <meshStandardMaterial
          color="#ffe9ab"
          emissive="#6a4c12"
          emissiveIntensity={0.9}
          metalness={1}
          roughness={0.12}
        />
      </mesh>
    </group>
  );
}

/**
 * Physics: table, ball, handler, and a collider per live brick.
 *
 * Brick colliders are diffed against the rendered wall, so a destroyed brick leaves a
 * real gap and a spawned row gets solid immediately.
 */
function Physics({
  bricks,
  onHit,
  onReady,
  onDrained,
  frozen,
}: {
  bricks: Brick[];
  onHit: (id: number) => void;
  onReady: () => void;
  /** The ball has left the felt past the handler. */
  onDrained: () => void;
  frozen: boolean;
}) {
  const { camera, gl } = useThree();
  const mesh = useRef<Mesh>(null);
  const shadow = useRef<Mesh>(null);
  const halo = useRef<THREE.Mesh>(null);
  const stain = useRef<THREE.Mesh>(null);
  const orbLight = useRef<THREE.PointLight>(null);
  const trail = useRef<THREE.Points>(null);
  const trailSoup = useRef<{ x: number; y: number; z: number; age: number }[]>([]);
  const world = useRef<RAPIER.World | null>(null);
  const body = useRef<RAPIER.RigidBody | null>(null);
  const lastVelocity = useRef({ x: 0, z: 0 });
  /** Ball position last frame, for the swept brick test. */
  const lastPosition = useRef({ x: 0, z: 0 });
  /** Bricks the ball is currently touching: one contact must be one hit, however many
   *  frames it lasts. */
  const engaged = useRef(new Set<number>());
  const ballCollider = useRef(0);
  const byHandle = useRef(new Map<number, number>());
  const colliderForBrick = useRef(new Map<number, RAPIER.Collider>());
  const brickForCollider = useRef(new Map<number, number>());
  const boostByHandle = useRef(new Map<number, number>());
  const incoming = useRef(0);
  /** The two long cushions, which get the minimum-angle rule on the rebound. */
  const sideWalls = useRef(new Set<number>());
  const acc = useRef(0);
  const events = useRef<RAPIER.EventQueue | null>(null);
  const hitRef = useRef(onHit);
  const drainRef = useRef(onDrained);
  /** True while the aura is eating the wall: bricks stop being solid. */
  const ghostRef = useRef(false);
  /** The rising plate's collider: solid only while it is out of the bed. */
  const gateCollider = useRef<RAPIER.Collider | null>(null);
  /** The speed factor in force last frame, so a drop can be applied at once. */
  const speedRef = useRef(1);
  const frozenRef = useRef(frozen);
  const [ready, setReady] = useState(false);
  const skin = useMemo(() => makeBallTexture(), []);
  const shadowTex = useMemo(() => makeShadowTexture(), []);
  const glow = useMemo(() => makeGlowTexture(), []);
  const slick = useMemo(() => makeOilTexture(), []);
  const trailPositions = useMemo(() => new Float32Array(TRAIL_POINTS * 3), []);
  const trailColours = useMemo(() => new Float32Array(TRAIL_POINTS * 3), []);

  hitRef.current = onHit;
  frozenRef.current = frozen;
  drainRef.current = onDrained;

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      await prepareRapier();
      if (cancelled) return;

      // A rebuilt world must not inherit colliders from a freed one: a stale handle only
      // fails when the diff below next touches it, which is a crash far from the cause.
      colliderForBrick.current.clear();
      brickForCollider.current.clear();
      byHandle.current.clear();
      boostByHandle.current.clear();
      engaged.current.clear();
      ghostRef.current = false;

      const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      w.timestep = 1 / 120;
      w.integrationParameters.normalizedPredictionDistance = 0.0005;

      w.createCollider(
        RAPIER.ColliderDesc.cuboid(BED.w / 2, 0.02, BED.d / 2)
          .setTranslation(0, BED.y, 0)
          .setFriction(0.35)
          .setRestitution(0.55),
      );

      const wall = (hx: number, hy: number, hz: number, x: number, y: number, z: number) => {
        const collider = w.createCollider(
          RAPIER.ColliderDesc.cuboid(hx, hy, hz)
            .setTranslation(x, y, z)
            .setFriction(0.2)
            .setRestitution(0.92),
        );
        boostByHandle.current.set(collider.handle, WALL_MARK);
        return collider.handle;
      };

      // The two long cushions: these are the ones that can trap a ball rolling
      // along them, so they are the ones that get the angle rule.
      sideWalls.current.add(wall(BED.w / 2, 0.05, 0.02, 0, BED.y + 0.05, BED.d / 2 + 0.02));
      sideWalls.current.add(wall(BED.w / 2, 0.05, 0.02, 0, BED.y + 0.05, -(BED.d / 2 + 0.02)));
      // The player's end has no cushion: a ball that gets past the handler rolls off the
      // felt and drops into the apron, which is the way a run is lost.
      wall(0.02, 0.05, BED.d / 2, -(BED.w / 2 + 0.02), BED.y + 0.05, 0);

      // The rising plate is not a brick: it is never broken, it only turns the ball away.
      gateCollider.current = w.createCollider(
        RAPIER.ColliderDesc.cuboid(GATE_THICK / 2, GATE_H / 2, GATE_LEN / 2)
          .setTranslation(0, FELT_TOP - GATE_H / 2, shared.gate.slot)
          .setFriction(0.2)
          .setRestitution(0.9),
      );
      gateCollider.current.setEnabled(false);

      const handlerBody = w.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
          HANDLER_X,
          HANDLER_Y,
          shared.handlerZ,
        ),
      );
      const handlerCollider = w.createCollider(
        RAPIER.ColliderDesc.cuboid(0.035, 0.055, HANDLER_HALF)
          .setFriction(0.25)
          .setRestitution(0.9),
        handlerBody,
      );
      boostByHandle.current.set(handlerCollider.handle, HANDLER_BOOST);
      shared.handlerBody = handlerBody;

      const ballBody = w.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(0.42, FELT_TOP + BALL_R, 0.3)
          .setLinearDamping(0.06)
          .setAngularDamping(0.15)
          .setCcdEnabled(true),
      );
      const ball = w.createCollider(
        RAPIER.ColliderDesc.ball(BALL_R)
          .setDensity(1.6)
          .setFriction(0.15)
          .setRestitution(0.88)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        ballBody,
      );
      ballCollider.current = ball.handle;
      if (import.meta.env.DEV) {
        (window as unknown as { __brickBall?: unknown }).__brickBall = ballBody;
        (window as unknown as { __brickTrail?: () => unknown }).__brickTrail = () => ({
          sparks: trailSoup.current.length,
          auraMsLeft: Math.max(0, Math.round(shared.aura.until - performance.now())),
          oilMsLeft: Math.max(0, Math.round(shared.oiledUntil - performance.now())),
          warmMsLeft: Math.max(0, Math.round(WARM_MS - (performance.now() - shared.startedAt))),
          stain: stain.current
            ? +((stain.current.material as THREE.MeshPhysicalMaterial).opacity).toFixed(2)
            : null,
        });
      }

      ballBody.setLinvel({ x: -BALL_SPEED, y: 0, z: -0.4 }, true);

      if (cancelled) {
        w.free();
        return;
      }

      world.current = w;
      body.current = ballBody;
      events.current = new RAPIER.EventQueue(true);
      shared.ballBody = ballBody;
      setReady(true);
      onReady();
    })();

    return () => {
      cancelled = true;
      colliderForBrick.current.clear();
      brickForCollider.current.clear();
      byHandle.current.clear();
      boostByHandle.current.clear();
      engaged.current.clear();
      shared.ballBody = null;
      shared.handlerBody = null;
      gateCollider.current = null;
      world.current?.free();
      world.current = null;
      body.current = null;
      setReady(false);
    };
  }, [onReady]);

  // Diff the wall against the physics world.
  useEffect(() => {
    const w = world.current;
    if (!ready || !w) return;

    const alive = new Set(bricks.map((b) => b.id));

    for (const [id, collider] of colliderForColliderEntries()) {
      if (alive.has(id)) continue;
      byHandle.current.delete(collider.handle);
      brickForCollider.current.delete(collider.handle);
      boostByHandle.current.delete(collider.handle);
      w.removeCollider(collider, false);
      colliderForBrick.current.delete(id);
    }

    for (const brick of bricks) {
      const existing = colliderForBrick.current.get(brick.id);
      const x = rowX(brick.row);
      if (existing && Math.abs(existing.translation().x - x) < 1e-6) continue;
      if (existing) {
        byHandle.current.delete(existing.handle);
        brickForCollider.current.delete(existing.handle);
        boostByHandle.current.delete(existing.handle);
        w.removeCollider(existing, false);
        colliderForBrick.current.delete(brick.id);
      }

      const bounce = BRICK_BOUNCE[brick.kind];
      const collider = w.createCollider(
        RAPIER.ColliderDesc.cuboid(BRICK.d / 2, BRICK.h / 2, BRICK.w / 2)
          .setTranslation(x, BED.y + BRICK.h / 2, colZ(brick.col))
          .setFriction(bounce.friction)
          .setRestitution(bounce.restitution),
      );
      colliderForBrick.current.set(brick.id, collider);
      brickForCollider.current.set(collider.handle, brick.id);
      boostByHandle.current.set(collider.handle, BOUNCE_BOOST[brick.kind]);
      if (ghostRef.current) collider.setEnabled(false);
    }

    function colliderForColliderEntries(): [number, RAPIER.Collider][] {
      return [...colliderForBrick.current.entries()];
    }
  }, [bricks, ready]);

  useFrame((_, delta) => {
    const w = world.current;
    const b = body.current;
    if (!w || !b) return;

    // How fast the ball is allowed to run: a third for the first three seconds of a run,
    // two thirds while oil is on it. When the factor drops, the ball's speed drops with
    // it at once; when it comes back, the normal floor picks the pace up again.
    const now = performance.now();
    const speedFactor = Math.min(
      now - shared.startedAt < WARM_MS ? WARM_SLOW : 1,
      now < shared.oiledUntil ? OIL_SLOW : 1,
    );
    if (speedFactor !== speedRef.current) {
      if (speedFactor < speedRef.current) {
        const k = speedFactor / speedRef.current;
        const v = b.linvel();
        b.setLinvel({ x: v.x * k, y: 0, z: v.z * k }, true);
      }
      speedRef.current = speedFactor;
    }

    {
      const at = b.translation();
      if (at.x > DRAIN_X) drainRef.current();
    }

    // The collider tracks the same lift the artwork reads.
    {
      const gate = gateCollider.current;
      if (gate) {
        const lift = gateLift(performance.now() - shared.gate.startedAt);
        gate.setEnabled(lift > 0.02);
        gate.setTranslation({ x: 0, y: FELT_TOP - GATE_H / 2 + GATE_H * lift, z: shared.gate.slot });
      }
    }

    // While the aura burns, the ball is a wrecking ball: the bricks stop being solid, so
    // it ploughs the wall instead of bouncing off the first one it meets. The cushions
    // stay solid, and the first of those the ball touches ends the aura.
    {
      const ghost = isAuraLive(shared.aura, performance.now());
      if (ghost !== ghostRef.current) {
        ghostRef.current = ghost;
        for (const collider of colliderForBrick.current.values()) collider.setEnabled(!ghost);
      }
    }

    shared.handlerBody?.setNextKinematicTranslation({
      x: HANDLER_X,
      y: HANDLER_Y,
      z: shared.handlerZ,
    });

    const minSpeed = MIN_SPEED * speedFactor;
    const maxSpeed = MAX_SPEED * speedFactor;

    if (!frozenRef.current) {
      const approach = b.linvel();
      incoming.current = Math.hypot(approach.x, approach.z);

      acc.current += Math.min(delta, 0.1);
      let steps = 0;
      while (acc.current >= w.timestep && steps < 8) {
        w.step(events.current ?? undefined);
        acc.current -= w.timestep;
        steps += 1;
      }

      const queue = events.current;
      if (queue) {
        const ballHandle = ballCollider.current;
        queue.drainCollisionEvents((h1, h2, started) => {
          if (!started) return;
          if (h1 !== ballHandle && h2 !== ballHandle) return;
          const other = h1 === ballHandle ? h2 : h1;

          const boost = boostByHandle.current.get(other);
          if (boost) {
            const v = b.linvel();
            const speed = Math.hypot(v.x, v.z);
            if (speed > 0.02) {
              const target = Math.min(maxSpeed, Math.max(minSpeed, incoming.current * boost));
              const k = target / speed;
              b.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
            }
          }

          // A long cushion always sends the ball back across the table. However
          // flat it arrived, the rebound keeps at least SIDE_MIN_X of the speed
          // along x, so a ball cannot shuttle left and right and never come down.
          if (sideWalls.current.has(other)) {
            const v = b.linvel();
            const speed = Math.hypot(v.x, v.z);
            if (speed > 0.02) {
              const wantX = speed * SIDE_MIN_X;
              if (Math.abs(v.x) < wantX) {
                const xSign = Math.abs(v.x) > 0.02 ? Math.sign(v.x) : 1;
                const zSign = Math.sign(v.z) || 1;
                const z = zSign * Math.sqrt(Math.max(0, speed * speed - wantX * wantX));
                b.setLinvel({ x: xSign * wantX, y: 0, z }, true);
              }
            }
          }

          // Brick hits are detected by proximity below, not by these events: a ball
          // clipping a side or a corner often separates before an event is delivered.
        });
      }

      const v = b.linvel();
      const speed = Math.hypot(v.x, v.z);
      if (speed > 0.05 && speed < minSpeed) {
        const k = minSpeed / speed;
        b.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
      } else if (speed <= 0.05) {
        b.setTranslation(
          { x: HANDLER_X - 0.14, y: FELT_TOP + BALL_R, z: shared.handlerZ },
          true,
        );
        b.setLinvel({ x: -BALL_SPEED * speedFactor, y: 0, z: 0 }, true);
      }
    }

    // The ball is held on the cloth. A brick's edge or a hard impact can give it a
    // vertical kick, and a ball in the air leaves the table over the rail: nothing about
    // the game wants a ball off the felt, so any hop is taken out the frame it happens.
    if (!frozenRef.current) {
      const at = b.translation();
      if (Math.abs(at.y - BALL_Y) > 1e-4) {
        b.setTranslation({ x: at.x, y: BALL_Y, z: at.z }, true);
      }
      const v = b.linvel();
      if (v.y !== 0) b.setLinvel({ x: v.x, y: 0, z: v.z }, true);
    }

    // Brick contact by swept proximity.
    //
    // Rapier's contact events are reliable for a square hit but unreliable for a graze,
    // and at 7 m/s the ball moves ~120 mm per frame, so a single position test can step
    // straight past a brick. Walking the segment between frames fixes both: a side or
    // corner contact counts, and nothing is skipped at speed.
    //
    // A contact counts ONCE. The brick stays "engaged" until the ball is clear of it, so
    // a slow roll along a face cannot chew through iron's three hit points.
    {
      const pos = b.translation();
      const prev = lastPosition.current;
      const steps = Math.max(
        1,
        Math.ceil(Math.hypot(pos.x - prev.x, pos.z - prev.z) / 0.015),
      );
      const reach = BALL_R + 0.007;

      for (const brick of bricks) {
        const collider = colliderForBrick.current.get(brick.id);
        if (!collider) continue;

        const at = collider.translation();
        let closest = Infinity;
        for (let s = 1; s <= steps; s += 1) {
          const f = s / steps;
          const px = prev.x + (pos.x - prev.x) * f;
          const pz = prev.z + (pos.z - prev.z) * f;
          const dx = Math.max(0, Math.abs(px - at.x) - BRICK.d / 2);
          const dz = Math.max(0, Math.abs(pz - at.z) - BRICK.w / 2);
          closest = Math.min(closest, Math.hypot(dx, dz));
        }

        if (closest <= reach) {
          if (!engaged.current.has(brick.id)) {
            engaged.current.add(brick.id);
            hitRef.current(brick.id);
          }
        } else if (closest > reach + 0.012) {
          engaged.current.delete(brick.id);
        }
      }

      lastPosition.current = { x: pos.x, z: pos.z };
    }

    // The ball is audible as it rolls, and thumps when it is knocked off course: that
    // covers the cushions, the brick faces and the handler without collider handles.
    const vel = b.linvel();
    brickAudio.roll(Math.hypot(vel.x, vel.z));
    {
      const prev = lastVelocity.current;
      const dv = Math.hypot(vel.x - prev.x, vel.z - prev.z);
      lastVelocity.current = { x: vel.x, z: vel.z };
      if (dv > 1.1) brickAudio.cushion(Math.min(1, dv / 6));
    }

    const t = b.translation();
    const r = b.rotation();
    if (mesh.current) {
      mesh.current.position.set(t.x, t.y, t.z);
      mesh.current.quaternion.set(r.x, r.y, r.z, r.w);
    }

    // The ball is a plain marble until the aura brick is taken: the light, the halo and
    // the tail are the reward, not the resting state.
    const lit = isAuraLive(shared.aura, now);
    const warm = Math.min(1, Math.max(0, (shared.aura.until - now) / 900));
    if (mesh.current) {
      const material = mesh.current.material as THREE.MeshPhysicalMaterial;
      material.emissiveIntensity = lit ? 0.5 + warm * 0.5 : 0;
    }
    if (orbLight.current) {
      orbLight.current.position.set(t.x, t.y, t.z);
      orbLight.current.intensity = lit ? 0.7 : 0;
    }
    if (stain.current) {
      const oilLeft = shared.oiledUntil - now;
      const wet = oilLeft > 0 ? Math.min(1, oilLeft / 400) : 0;
      stain.current.position.set(t.x, t.y, t.z);
      stain.current.visible = wet > 0.01;
      (stain.current.material as THREE.MeshPhysicalMaterial).opacity = wet;
    }
    if (halo.current) {
      halo.current.position.set(t.x, t.y, t.z);
      halo.current.quaternion.copy(camera.quaternion);
      halo.current.visible = lit;
      (halo.current.material as THREE.MeshBasicMaterial).opacity = 0.35 + warm * 0.3;
    }

    const soup = trailSoup.current;
    const last = soup[soup.length - 1];
    if (!last || Math.hypot(t.x - last.x, t.z - last.z) > 0.5) soup.length = 0;
    soup.push({ x: t.x, y: t.y, z: t.z, age: 0 });
    for (const spark of soup) spark.age += delta;
    while (soup.length > 0 && soup[0]!.age > TRAIL_LIFE) soup.shift();
    while (soup.length > TRAIL_POINTS) soup.shift();


    const node = trail.current;
    if (node) {
      const position = node.geometry.getAttribute("position") as THREE.BufferAttribute;
      const colour = node.geometry.getAttribute("color") as THREE.BufferAttribute;
      // A faster ball leaves a brighter, longer tail, and only an aura leaves one at all.
      const strength = lit ? Math.min(1, Math.hypot(vel.x, vel.z) / 5.5) : 0;
      for (let i = 0; i < TRAIL_POINTS; i += 1) {
        const spark = soup[i];
        const fade = spark ? Math.max(0, 1 - spark.age / TRAIL_LIFE) : 0;
        position.setXYZ(i, spark?.x ?? t.x, spark?.y ?? t.y, spark?.z ?? t.z);
        const glow = fade * fade * strength;
        colour.setXYZ(i, glow * 0.55, glow * 0.85, glow * 1.1);
      }
      position.needsUpdate = true;
      colour.needsUpdate = true;
    }
    if (shadow.current) {
      const lift = Math.max(0, t.y - (FELT_TOP + BALL_R));
      const spread = 1 + lift * 0.5;
      shadow.current.position.set(t.x + BALL_R * 0.55, FELT_TOP + 0.002, t.z);
      shadow.current.scale.set(spread, 1, spread);
    }
  });

  return (
    <>
      <mesh ref={mesh} position={[0.42, FELT_TOP + BALL_R, 0.3]} castShadow receiveShadow>
        <sphereGeometry args={[BALL_R, 96, 64]} />
        <meshPhysicalMaterial
          map={skin}
          color="#9ec9ff"
          emissive="#2f7fd8"
          emissiveIntensity={0.7}
          roughness={0.18}
          metalness={0.15}
          clearcoat={1}
          clearcoatRoughness={0.08}
          envMapIntensity={1.2}
        />
      </mesh>
      <mesh ref={stain} position={[0.42, FELT_TOP + BALL_R, 0.3]} visible={false}>
        <sphereGeometry args={[BALL_R * 1.004, 64, 48]} />
        <meshPhysicalMaterial
          map={slick}
          transparent
          opacity={0}
          depthWrite={false}
          color="#14171b"
          roughness={0.06}
          metalness={0.4}
          clearcoat={1}
          clearcoatRoughness={0.04}
          envMapIntensity={1.6}
        />
      </mesh>
      <mesh ref={halo} position={[0.42, FELT_TOP + BALL_R, 0.3]}>
        <planeGeometry args={[0.34, 0.34]} />
        <meshBasicMaterial
          map={glow}
          transparent
          opacity={0.55}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
      <pointLight
        ref={orbLight}
        position={[0.42, FELT_TOP + BALL_R, 0.3]}
        color="#8fd4ff"
        intensity={0.7}
        distance={0.5}
        decay={2}
      />
      <points ref={trail} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[trailPositions, 3]} />
          <bufferAttribute attach="attributes-color" args={[trailColours, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={glow}
          size={0.09}
          sizeAttenuation
          vertexColors
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </points>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]} position={[0.42, FELT_TOP + 0.002, 0.3]}>
        <planeGeometry args={[BALL_R * 2.4, BALL_R * 2.4]} />
        <meshBasicMaterial
          map={shadowTex}
          transparent
          opacity={0.85}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </>
  );
}

interface BrickBlitzReadout {
  brickCount: number;
  score: number;
  /** Balls still unspent this run. */
  rounds: number;
}

/** What the readout calls each course. The plain weighted row gets no name. */
const PLAN_LABEL: Record<RowPlan, string> = {
  noise: "",
  gate: "GATE",
  battlement: "BATTLEMENT",
  portcullis: "PORTCULLIS",
  powder: "POWDER",
};

const LCD_W = 960;
const LCD_H = 320;

/** What the cabinet face reads out, at the motherboard's own resolution. */
function paintBrickLcd(
  ctx: CanvasRenderingContext2D,
  brickCount: number,
  score: number,
  rounds: number,
) {
  drawLcdBacklight(ctx, LCD_W, LCD_H);
  ctx.fillStyle = "rgba(43, 31, 11, 0.43)";
  ctx.fillRect(50, 116, 860, 2);
  ctx.fillRect(50, 203, 860, 2);

  ctx.fillStyle = lcdInk;
  ctx.font = "bold 43px monospace";
  ctx.fillText("BRICKS", 64, 90);
  ctx.fillText("SCORE", 64, 177);
  ctx.fillText("LIVES", 64, 264);
  drawLcdDigits(ctx, brickCount, 40, 2, 66);
  drawLcdDigits(ctx, score, 127, 6, 66);
  drawLcdDigits(ctx, Math.max(0, rounds), 214, 2, 66);
}

/** The flat version, at the top of a phone. */
function BrickBackglass({ brickCount, score, rounds }: BrickBlitzReadout) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(canvas.width / LCD_W, canvas.height / LCD_H);
    paintBrickLcd(ctx, brickCount, score, rounds);
  }, [brickCount, score, rounds]);
  return <canvas ref={ref} width={LCD_W} height={LCD_H} className="block h-full w-full" aria-hidden="true" />;
}

function BrickBlitzLcd({ brickCount, score, rounds }: BrickBlitzReadout) {
  const { ctx, texture } = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = LCD_W;
    canvas.height = LCD_H;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return { ctx: canvas.getContext("2d"), texture };
  }, []);

  useLayoutEffect(() => {
    if (!ctx) return;
    paintBrickLcd(ctx, brickCount, score, rounds);
    texture.needsUpdate = true;
  }, [ctx, texture, brickCount, score, rounds]);
  useEffect(() => () => texture.dispose(), [texture]);

  const width = BED.d + RAIL * 2 - 0.14;
  const height = width / 3;
  return (
    <group position={[0.085, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
      <RoundedBox args={[width + 0.05, height + 0.045, 0.03]} radius={0.01} smoothness={3}>
        <meshStandardMaterial color="#282520" metalness={0.55} roughness={0.35} />
      </RoundedBox>
      <mesh position={[0, 0, 0.0152]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Table({ mobile = false, ...readout }: BrickBlitzReadout & { mobile?: boolean }) {
  const { w, d, y } = BED;
  const outerW = w + RAIL * 2;
  const outerD = d + RAIL * 2;

  const textures = useMemo(() => makeWoodTextures(), []);
  const wood = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.map,
        roughnessMap: textures.roughnessMap,
        color: "#6b4a2f",
        roughness: 0.55,
        metalness: 0.05,
      }),
    [textures],
  );

  return (
    <group>
      {!mobile && (
        <group position={[-outerW / 2 - 0.08, y + RAIL_H + 0.26, 0]} rotation={[0, 0, 0.32]}>
          <RoundedBox args={[0.16, 0.62, outerD]} radius={0.025} smoothness={3} receiveShadow>
            <primitive object={wood} attach="material" />
          </RoundedBox>
          <BrickBlitzLcd {...readout} />
        </group>
      )}

      <mesh position={[0, y, 0]} receiveShadow>
        <boxGeometry args={[w, 0.04, d]} />
        <meshStandardMaterial color={FELT} roughness={CLOTH_ROUGHNESS} metalness={0} />
      </mesh>

      <mesh position={[0, y - 0.005, 0]} receiveShadow>
        <boxGeometry args={[w + 0.02, 0.045, d + 0.02]} />
        <meshStandardMaterial color={FELT_DARK} roughness={CLOTH_ROUGHNESS} />
      </mesh>

      {!mobile && [
        { pos: [0, y + RAIL_H / 2, (d + RAIL) / 2], size: [outerW, RAIL_H, RAIL] },
        { pos: [0, y + RAIL_H / 2, -(d + RAIL) / 2], size: [outerW, RAIL_H, RAIL] },
        { pos: [-(w + RAIL) / 2, y + RAIL_H / 2, 0], size: [RAIL, RAIL_H, d] },
      ].map((r, i) => (
        <RoundedBox
          key={i}
          args={r.size as [number, number, number]}
          radius={0.012}
          smoothness={2}
          position={r.pos as [number, number, number]}
          castShadow
          receiveShadow
        >
          <primitive object={wood} attach="material" />
        </RoundedBox>
      ))}

      {[
        { pos: [0, y + RAIL_H / 2 - 0.01, d / 2 + CUSHION / 2], size: [w + RAIL, 0.05, CUSHION] },
        { pos: [0, y + RAIL_H / 2 - 0.01, -(d / 2 + CUSHION / 2)], size: [w + RAIL, 0.05, CUSHION] },
        { pos: [-(w / 2 + CUSHION / 2), y + RAIL_H / 2 - 0.01, 0], size: [CUSHION, 0.05, d] },
      ].map((r, i) => (
        <mesh key={`c${i}`} position={r.pos as [number, number, number]} castShadow receiveShadow>
          <boxGeometry args={r.size as [number, number, number]} />
          <meshStandardMaterial color={FELT} roughness={CLOTH_ROUGHNESS} />
        </mesh>
      ))}

      <mesh position={[0, y - 0.11, 0]} castShadow receiveShadow>
        <boxGeometry args={[outerW + 0.02, 0.16, outerD + 0.02]} />
        <meshStandardMaterial color="#1a120c" roughness={0.7} />
      </mesh>
      {[
        [-outerW / 2 + 0.14, -outerD / 2 + 0.14],
        [outerW / 2 - 0.14, -outerD / 2 + 0.14],
        [-outerW / 2 + 0.14, outerD / 2 - 0.14],
        [outerW / 2 - 0.14, outerD / 2 - 0.14],
      ].map(([lx, lz], i) => (
        <mesh key={`leg${i}`} position={[lx!, (y - 0.19) / 2, lz!]} castShadow receiveShadow>
          <boxGeometry args={[0.14, y - 0.19, 0.14]} />
          <primitive object={wood} attach="material" />
        </mesh>
      ))}
    </group>
  );
}

interface Boom {
  id: number;
  kind: BrickKind;
  x: number;
  z: number;
  until: number;
  aura?: boolean;
}

type Status = "playing" | "won" | "lost";

export function BrickBlitz({ onExit, onReady, loading = false, active = true }: {
  onExit: () => void;
  onReady?: () => void;
  loading?: boolean;
  active?: boolean;
}) {
  // the click that opened the table is the gesture: resume the context now, so the
  // first serve and the roll are already live when the player takes the shot
  useEffect(() => {
    void brickAudio.unlock().catch(() => {});
  }, []);



  // standing up stops the roll and the context, so the room goes quiet
  useEffect(() => {
    if (!active) brickAudio.silence();
    return () => {
      brickAudio.silence();
    };
  }, [active]);  const activeRef = useRef(active);
  activeRef.current = active;
  const [bricks, setBricks] = useState<Brick[]>(() => makeWall());
  const bricksRef = useRef(bricks);

  // Diagnostic: how many bricks of each material are on the table.
  useEffect(() => {
    (window as unknown as { __wall?: () => unknown }).__wall = () => {
      const counts: Record<string, number> = {};
      let hp = 0;
      for (const b of bricksRef.current) {
        counts[b.kind] = (counts[b.kind] ?? 0) + 1;
        hp += b.hp;
      }
      const rows: Record<number, string> = {};
      for (const b of bricksRef.current) {
        rows[b.row] = `${rows[b.row] ?? ""}${b.col}.${b.kind[0]}${b.hp}${b.aura ? "*" : ""} `;
      }
      return { counts, hp, rows };
    };
    if (import.meta.env.DEV) {
      // Read the plate, or bring it up now instead of waiting twenty seconds.
      (window as unknown as { __gate?: () => unknown }).__gate = () => ({
        slot: shared.gate.slot,
        lift: +gateLift(performance.now() - shared.gate.startedAt).toFixed(2),
        since: Math.round(performance.now() - shared.gate.startedAt),
      });
      // Runs the opening countdown again, for looking at it without reloading.
      (window as unknown as { __warm?: () => void }).__warm = () => {
        shared.startedAt = performance.now();
      };
      (window as unknown as { __gateFire?: (slot?: number) => void }).__gateFire = (slot) => {
        if (typeof slot === "number") shared.gate.slot = slot;
        shared.gate.startedAt = performance.now();
      };
      // Jump straight to the end panel instead of waiting out a whole wall.
      (window as unknown as { __brickEnd?: (won: boolean) => void }).__brickEnd = (won) =>
        setStatus(won ? 'won' : 'lost');
    }
  }, []);
  const [score, setScore] = useState(0);
  const [status, setStatus] = useState<Status>("playing");
  const [booms, setBooms] = useState<Boom[]>([]);
  const [ready, setReady] = useState(false);

  const [nextRowIn, setNextRowIn] = useState(ROW_SECONDS);
  /** Three, two, one, go while the ball eases in. */
  const [count, setCount] = useState("");
  const [runKey, setRunKey] = useState(0);
  /** Balls left in the run. */
  const [rounds, setRounds] = useState(ROUNDS);
  /** The rules card shows every time the player sits down, and the table waits for its X. */
  const [introOpen, setIntroOpen] = useState(true);
  useEffect(() => {
    if (active) setIntroOpen(true);
  }, [active]);
  const roundsRef = useRef(ROUNDS);
  /** The ball re-serve that follows a miss. */
  const serveTimer = useRef<number | null>(null);
  /** True from the moment a ball drains until it is served again: one miss is one life. */
  const waitingServe = useRef(false);
  /** The course of the row that will arrive next, so the readout can warn. */
  const [nextPlan, setNextPlan] = useState<RowPlan>(() => planFor(1));
  const rowSerial = useRef(0);
  /** Rows since the last aura brick: the wall keeps exactly one in every five. */
  const rowsSinceAura = useRef(0);
  /** A phone gets the bare bed and a flat readout instead of the cabinet. */
  const [coarse] = useState(() => typeof window !== "undefined"
    && window.matchMedia("(pointer: coarse)").matches);
  /** Bricks taken off the wall this run; it sets the pace of the next row. */
  const destroyed = useRef(0);
  const deadline = useRef(Date.now() + ROW_SECONDS * 1000);
  const statusRef = useRef(status);
  statusRef.current = status;

  const commit = useCallback((next: Brick[]) => {
    bricksRef.current = next;
    setBricks(next);
  }, []);

  const hit = useCallback(
    (id: number) => {
      if (statusRef.current !== "playing") return;
      const current = bricksRef.current;
      const brick = current.find((b) => b.id === id);
      if (!brick) return;
      // Oil leaves its mark: the ball runs heavy for five seconds whatever happens next.
      if (brick.kind === "oil") shared.oiledUntil = performance.now() + OIL_MS;

      const w = window as unknown as { __hits?: Record<string, number> };
      w.__hits = w.__hits ?? {};
      w.__hits[brick.kind] = (w.__hits[brick.kind] ?? 0) + 1;

      // A ghosting ball does not chip: it goes through, whatever the brick's hit points.
      if (!hitDestroys(shared.aura, performance.now(), brick.hp)) {
        brickAudio.brick(brick.kind, false);
        commit(current.map((b) => (b.id === id ? { ...b, hp: b.hp - 1 } : b)));
        return;
      }

      brickAudio.brick(brick.kind, true);

      // A keg does not just fall: it clears the eight around it, and a keg caught in the
      // blast goes up in turn, so a powder store can come down in one go.
      const doomed = blastFrom(current, brick);
      for (const gone of doomed) {
        if (gone.id !== brick.id && gone.kind === "keg") brickAudio.brick("keg", true);
      }
      if (doomed.some((b) => b.kind === "keg")) boostBallOnBlast();

      const now = Date.now();
      setBooms((list) => [
        ...list,
        ...doomed.map((b) => ({
          id: b.id,
          kind: b.kind,
          x: rowX(b.row),
          z: colZ(b.col),
          until: now + 1200,
          aura: b.aura,
        })),
      ]);
      setScore((s) => s + doomed.reduce((sum, b) => sum + BRICK_POINTS[b.kind], 0));
      destroyed.current += doomed.length;
      // Crossing a step shortens the row already on its way, not just the next one.
      const pace = rowIntervalFor(destroyed.current) * 1000;
      if (deadline.current - Date.now() > pace) deadline.current = Date.now() + pace;

      if (doomed.some((b) => b.aura)) shared.aura = takeAura(performance.now());

      const cleared = new Set(doomed.map((b) => b.id));
      const left = current.filter((b) => !cleared.has(b.id));
      commit(left);
      if (left.length === 0) {
        brickAudio.win();
        setStatus("won");
      }
    },
    [commit],
  );

  // Fires the aura brick's hit without needing to reach it, so the reward can be
  // checked from the console.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __brickHitAura?: () => unknown }).__brickHitAura = () => {
      const aura = bricksRef.current.find((b) => b.aura);
      if (!aura) return null;
      hit(aura.id);
      return aura.id;
    };
  }, [hit]);

  // The ball eases in: the three seconds after the table is handed over run at a third,
  // and the countdown on the felt is the same three seconds.
  useEffect(() => {
    if (loading || introOpen) {
      setCount("");
      return;
    }
    if (status !== "playing") {
      setCount("");
      return;
    }
    shared.startedAt = performance.now();
    setCount("3");
    let n = 3;
    const timer = setInterval(() => {
      n -= 1;
      setCount(n > 0 ? String(n) : n === 0 ? "GO" : "");
      if (n < 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [loading, runKey, status, introOpen]);

  // The plate keeps its own beat: a new place every ten seconds, five seconds up.
  useEffect(() => {
    if (status !== "playing" || loading || introOpen) return;
    const timer = setInterval(() => {
      shared.gate.slot = nextSlot(shared.gate.slot, Math.random);
      shared.gate.startedAt = performance.now();
      brickAudio.cushion(1);
    }, GATE_CYCLE_MS);
    return () => clearInterval(timer);
  }, [status, loading, introOpen]);

  // Advance the wall: a fresh row at the far end, everything else one row closer.
  const spawnRow = useCallback(() => {
    if (statusRef.current !== "playing") return;
    rowSerial.current += 1;
    rowsSinceAura.current += 1;
    const carriesAura = rowsSinceAura.current >= AURA_ROW_EVERY;
    if (carriesAura) rowsSinceAura.current = 0;
    const plan = planFor(rowSerial.current);
    const shifted = bricksRef.current.map((b) => ({ ...b, row: b.row + 1 }));
    const fresh = makeRow(0, Math.random, plan, carriesAura);
    const next = [...shifted, ...fresh];
    setNextPlan(planFor(rowSerial.current + 1));
    brickAudio.rowAdvance();
    commit(next);
  }, [commit]);

  useEffect(() => {
    if (status !== "playing" || !ready || loading || introOpen) return;
    deadline.current = Date.now() + rowIntervalFor(destroyed.current) * 1000;
    const tick = setInterval(() => {
      const left = Math.max(0, deadline.current - Date.now());
      setNextRowIn(Math.ceil(left / 1000));
      if (left <= 0) {
        deadline.current = Date.now() + rowIntervalFor(destroyed.current) * 1000;
        spawnRow();
      }
    }, 200);
    return () => clearInterval(tick);
  }, [status, ready, loading, spawnRow, introOpen]);

  // Drop finished bursts.
  useEffect(() => {
    if (booms.length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setBooms((list) => list.filter((b) => b.until > now));
    }, 200);
    return () => clearInterval(timer);
  }, [booms.length]);

  const restart = useCallback(() => {
    if (serveTimer.current !== null) {
      window.clearTimeout(serveTimer.current);
      serveTimer.current = null;
    }
    roundsRef.current = ROUNDS;
    setRounds(ROUNDS);
    waitingServe.current = false;
    nextId = 1;
    const ball = shared.ballBody;
    if (ball) {
      ball.setTranslation({ x: 0.42, y: FELT_TOP + BALL_R, z: 0.3 }, true);
      ball.setLinvel({ x: -BALL_SPEED, y: 0, z: -0.4 }, true);
      shared.startedAt = performance.now();
    }
    destroyed.current = 0;
    commit(makeWall());
    setScore(0);
    setBooms([]);
    setStatus("playing");
    deadline.current = Date.now() + ROW_SECONDS * 1000;
    setNextRowIn(ROW_SECONDS);
    rowSerial.current = 0;
    rowsSinceAura.current = 0;
    setNextPlan(planFor(1));
    setRunKey((n) => n + 1);
  }, [commit]);

  const tableReady = useCallback(() => setReady(true), []);

  /** The handler did not catch it: the ball is gone and the run with it. */
  const drained = useCallback(() => {
    if (statusRef.current !== "playing" || roundsRef.current <= 0 || waitingServe.current) return;
    waitingServe.current = true;
    brickAudio.lose();
    const left = roundsRef.current - 1;
    roundsRef.current = left;
    setRounds(left);
    if (left <= 0) {
      setStatus("lost");
      return;
    }
    // half a second later the ball is served again and the countdown starts over
    if (serveTimer.current !== null) window.clearTimeout(serveTimer.current);
    serveTimer.current = window.setTimeout(() => {
      serveTimer.current = null;
      waitingServe.current = false;
      const ball = shared.ballBody;
      if (ball) {
        ball.setTranslation({ x: 0.42, y: FELT_TOP + BALL_R, z: 0.3 }, true);
        ball.setLinvel({ x: -BALL_SPEED, y: 0, z: -0.4 }, true);
      }
      setRunKey((n) => n + 1);
    }, 500);
  }, []);

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#24180f]">
      <div className="absolute inset-0 flex flex-col">
      {coarse && (
        <div className="relative h-[14dvh] w-full shrink-0">
          <BrickBackglass brickCount={bricks.length} score={score} rounds={rounds} />
        </div>
      )}
      <div className="relative min-h-0 flex-1">
      <Canvas
        shadows={coarse ? false : "percentage"}
        frameloop={active ? "always" : "never"}
        dpr={coarse ? [1, 1.25] : [1, 2]}
        camera={{ position: [2.96, 4.3, 0], fov: 44, near: 0.05, far: 60 }}
        gl={{ antialias: !coarse, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
        onCreated={({ camera }) => camera.lookAt(0, BED.y + 0.02, 0)}
      >
        <color attach="background" args={["#24180f"]} />
        <fog attach="fog" args={["#24180f", 7, 24]} />
        <EnvSetup />
        <ambientLight intensity={0.3} />

        <spotLight
          position={[-0.62, 2.25, 0.05]}
          angle={0.72}
          penumbra={0.75}
          intensity={17}
          distance={4.6}
          decay={2}
          color="#fff6e2"
          castShadow={false}
          target-position={[-0.62, BED.y, 0.05]}
        />
        <spotLight
          position={[0.62, 2.25, 0.05]}
          angle={0.72}
          penumbra={0.75}
          intensity={17}
          distance={4.6}
          decay={2}
          color="#fff6e2"
          castShadow={false}
          target-position={[0.62, BED.y, 0.05]}
        />
        <spotLight
          position={[0, 2.35, 0]}
          angle={0.8}
          penumbra={0.8}
          intensity={16}
          distance={5}
          decay={2}
          color="#fff6e2"
          castShadow={false}
          target-position={[0, BED.y, 0]}
        />
        <directionalLight position={[1.3, 2.6, 1.4]} intensity={0.85} color="#ffe9c8" castShadow />

        <BedCamera mobile={coarse} />
        <Table brickCount={bricks.length} score={score} rounds={rounds} mobile={coarse} />
  
        <IronGate />

        {bricks.map((b) => (
          <BrickMesh key={b.id} brick={b} />
        ))}
        {booms.map((b) => (
          <Burst key={b.id} kind={b.kind} x={b.x} z={b.z} aura={b.aura} />
        ))}

        <Handler />
        <Physics
          bricks={bricks}
          onHit={hit}
          onReady={tableReady}
          onDrained={drained}
        frozen={loading || status !== "playing" || introOpen}
        />

        <ReadySignal enabled={ready} onReady={onReady} />
        {!coarse && <BlurredBarFloor footprintScale={1.3} />}
      </Canvas>

      <div className="absolute right-3 top-3 z-10 flex gap-2">
        <MuteButton />
        <button
          type="button"
          onClick={onExit}
          className="key-pill pointer-events-auto flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#3a4a40] bg-black/60 px-4 py-2 font-display text-[10px] uppercase tracking-[0.18em] text-[#b9c8bd] hover:border-[#c9973f]/60 hover:text-[#efe6d6]"
        >
          Stand up
        </button>
      </div>
      </div>
      </div>

      {coarse ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-[max(0.5rem,env(safe-area-inset-bottom))] flex justify-center px-4">
          <p className="rounded-[3px] border border-[#c9973f]/25 bg-black/70 px-3 py-1.5 text-center font-mono text-[9px] font-bold uppercase tracking-[0.22em] text-[#e8c877]">
            drag to slide the handler
          </p>
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex p-4 sm:p-6">
          <p className="mx-auto rounded-sm bg-black/55 px-3 py-1 text-center font-display text-[9px] uppercase tracking-[0.16em] text-zinc-400">
            mouse slides the handler · a missed ball costs one of five
          </p>
        </div>
      )}

      {count ? (
        <div
          className="pointer-events-none absolute inset-x-0 top-[52%] z-10 flex justify-center"
          aria-hidden="true"
        >
          <span
            key={count}
            className="countdown-pop select-none font-display text-[clamp(28px,5.5vw,75px)] font-black leading-none text-[#f6e9c9] [text-shadow:0_7px_0_rgba(9,24,18,0.55),0_20px_44px_rgba(0,0,0,0.5)]"
          >
            {count}
          </span>
        </div>
      ) : null}

      {status !== "playing" ? <EndWall won={status === "won"} score={score} onRestart={restart} /> : null}
      {introOpen && status === "playing" ? <BrickIntro onClose={() => setIntroOpen(false)} /> : null}
    </div>
  );
}
