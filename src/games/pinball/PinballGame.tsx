import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, RoundedBox, useGLTF, useTexture } from "@react-three/drei";
import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { prepareRapier } from "@/lib/rapier";
import { BlurredBarFloor } from "@/arcade/BlurredBarFloor";
import { ReadySignal } from "@/arcade/ReadySignal";
import { MuteButton } from "@/arcade/MuteButton";

import { makeWoodTextures } from './wood';
import { audio } from './audio';
import { drawPinballLcd, LCD_HEIGHT, LCD_WIDTH } from './lcd';
import { BallReturn, DRAIN_EDGE, LIFT_OFFSET, RETURN_BACK, RETURN_CHANNEL_X } from './ballReturn';
import { addTableContainment, launchSpeed, ShooterGate, SHOOTER_DIVIDER_Z } from './shooterLane';
import jesterArtUrl from './jester-playfield.png';
import resultPortraitUrl from './jester-game-over.webp';

/**
 * Neon Pinball.
 *
 * Real scale: playfield 0.54 m by 1.08 m, bed 0.85 m off the floor. The table is
 * rendered flat, so the slope a real table has is applied as a constant downhill pull
 * toward the player instead of a tilted floor.
 *
 * The plunger corridor runs the full right-hand side. Hold Space to draw the spring,
 * release to fire; the harder you pull, the faster the ball leaves.
 */

const PLAY = { w: 0.54, l: 1.08, y: 0.85 };
const HALF_W = PLAY.w / 2;
const HALF_L = PLAY.l / 2;

const DIVIDER_Z = SHOOTER_DIVIDER_Z;

// Centre of the real lane: between the outer wall's inner face and the divider's
// lane-side face. LANE_W is not the clear width, because the divider is a slab.
const CORRIDOR_Z = (-HALF_W + 0.012 + (DIVIDER_Z - 0.008)) / 2;

/**
 * The playfield is not centred on the cabinet: the lane eats the right-hand strip, so
 * everything is mirrored about the lane's inner face instead. That is what keeps the
 * layout symmetric for the player.
 */
const CENTER_Z = (HALF_W - 0.012 + DIVIDER_Z + 0.008) / 2;
const M = (dz: number) => CENTER_Z + dz;
const DIVIDER_FROM = HALF_L - 0.1;
const DIVIDER_TO = -0.22;

/** The corridor exit, drawn and collided from the same points. */
const TOP_RAMP = { x: -0.368, z: -0.2 };

const CIRCUIT: [number, number][] = [
  [-0.3, -HALF_W + 0.012],
  [TOP_RAMP.x, TOP_RAMP.z],
];

const BALLS_PER_RUN = 5;

const RAIL = 0.05;
const RAIL_H = 0.055;

const SLATE = "#1d222a";
const NEON = "#22e0ff";
const NEON_VIOLET = "#a06bff";
const AMBER = "#ffd166";

const BALL_R = 0.0135;
const BELL_R = 0.034;

/** A struck bell blinks its own colour three times, and is dark again inside half a second. */
const BELL_BLINK_MS = 480;
const BELL_BLINKS = 3;
const BELL_BLINK_DUTY = 0.45;
/**
 * How close the ball has to be for a bell to answer. Wider than the surface contact
 * (BELL_R + BALL_R = 47.5 mm) so the bell fires on the touch, and it fires again if
 * the ball stays inside the ring, which is what stops a ball coming to rest on one.
 */
const BELL_REACH = BELL_R + BALL_R + 0.012;

/**
 * The head of the table: a semicircle from the left rail round to the lane divider.
 * A straight wall corners the ball and spits it back; a curve returns it to the field.
 */
const TOP_ARC: [number, number][] = (() => {
  const cx = -0.31;
  const cz = M(0);
  const r = Math.hypot(TOP_RAMP.x - cx, TOP_RAMP.z - cz);
  const a0 = Math.PI / 2;
  let a1 = Math.atan2(TOP_RAMP.z - cz, TOP_RAMP.x - cx);
  if (a1 < a0) a1 += Math.PI * 2;
  return Array.from({ length: 13 }, (_, i): [number, number] => {
    const a = a0 + (i / 12) * (a1 - a0);
    return [cx + r * Math.cos(a), cz + r * Math.sin(a)];
  });
})();

/** Bumper positions, from the layout sheets:
 * field, and two larger ones flanking the middle. Both the visuals and the colliders
 * read this list, so they cannot drift apart.
 */
const BUMPERS: { x: number; dz: number; color: string; value: number }[] = [
  // Upper cluster: two side by side and one below, as in the layout sheet.
  { x: -0.18, dz: -0.095, color: "#a06bff", value: 30 },
  { x: -0.18, dz: 0.095, color: "#22e0ff", value: 20 },
  { x: -0.27, dz: 0, color: "#ffd166", value: 10 },
  // Centre pair, above the flippers: anything coming back down the middle is sent
  // back up the table.
  { x: -0.02, dz: 0, color: "#ffd166", value: 10 },
];
const PLUNGER_X = HALF_L - 0.115;
const PLUNGER_Y = PLAY.y + BALL_R + .008;
const LOADED_BALL = new THREE.Vector3(PLUNGER_X, PLUNGER_Y, CORRIDOR_Z);
const LIFT_X = PLUNGER_X - LIFT_OFFSET;
const BED_SECTIONS = [
  { x0: -HALF_L, x1: DRAIN_EDGE, z0: -HALF_W, z1: HALF_W },
  { x0: DRAIN_EDGE, x1: HALF_L, z0: -HALF_W, z1: DIVIDER_Z },
];

/** Flipper geometry in radians. Each bat sweeps exactly 30 degrees and comes back. */
const FLIP_REST = 0.785;
const FLIP_SWING = 0.524 * 1.5;
const DOWNHILL = 1.5;
/**
 * One number for the pace of the whole table. Every speed the table sets runs through it,
 * including the downhill pull, so the ball can be retuned without hunting constants.
 */
const SPEED = 0.8;
const MAX_SPEED = 4.6 * SPEED;

const FLIPPER = { len: 0.1, thick: 0.014, width: 0.028 };
const FLIP_SPEED = 26;

const PART_WALL = new THREE.MeshStandardMaterial({
  color: "#07080b",
  roughness: 0.22,
  metalness: 0.55,
});
const PART_WALL_EDGE = new THREE.MeshStandardMaterial({
  color: "#14171c",
  roughness: 0.3,
  metalness: 0.5,
});
const PART_METAL = new THREE.MeshStandardMaterial({
  color: "#252a31",
  roughness: 0.32,
  metalness: 0.85,
});
const PART_STEEL = new THREE.MeshStandardMaterial({
  color: "#c3c9d1",
  roughness: 0.22,
  metalness: 0.95,
});
const PART_RED = new THREE.MeshStandardMaterial({
  color: "#c8202a",
  roughness: 0.3,
  metalness: 0.12,
});
const PART_AMBER = new THREE.MeshStandardMaterial({
  color: "#e08a1e",
  roughness: 0.3,
  metalness: 0.08,
});
const PART_DARK = new THREE.MeshStandardMaterial({
  color: "#15181c",
  roughness: 0.5,
  metalness: 0.15,
});
const PART_CREAM = new THREE.MeshStandardMaterial({
  color: "#f1ebdf",
  roughness: 0.42,
  metalness: 0.05,
});
const PART_RUBBER = new THREE.MeshStandardMaterial({
  color: "#14171b",
  roughness: 0.62,
  metalness: 0.1,
});

/** One Blender part, with the named meshes given the materials we want. */
function GltfPart({
  url,
  mapping,
  position,
  rotation,
  scale,
  hidePrefix,
}: {
  url: string;
  mapping: Record<string, THREE.Material>;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  hidePrefix?: string;
}) {
  const { scene } = useGLTF(url);
  const object = useMemo(() => {
    const root = scene.clone(true);
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (hidePrefix && mesh.name.startsWith(hidePrefix)) mesh.visible = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const key = Object.keys(mapping).find((name) => mesh.name.includes(name));
      if (key) mesh.material = mapping[key]!;
    });
    return root;
  }, [scene, mapping, hidePrefix]);

  return (
    <primitive
      object={object}
      position={position}
      rotation={rotation}
      scale={scale ?? 1}
    />
  );
}

const shared = {
  ball: null as RAPIER.RigidBody | null,
  /** Bumper index -> time it was last struck, for the light. */
  flash: {} as Record<number, number>,
  /** Bumper index -> how lit it is this frame, for the probe. */
  bellLevel: {} as Record<number, number>,
  /** Arrow index -> when it last fired a ball, for its flash. */
  arrowHit: {} as Record<number, number>,
  charge: 0,
  plungerHeld: false,
  liftY: PLAY.y + .008,
  score: 0,
  slingKicks: 0,
  bumperKicks: 0,
  /** Plate side -> time it was last struck, for the flash. */
  slingFlash: { 1: 0, [-1]: 0 } as Record<number, number>,
  onScore: null as ((v: number) => void) | null,
};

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

// ------------------------------------------------------------------ table pieces

function PlayfieldArt() {
  const texture = useTexture(jesterArtUrl);
  useLayoutEffect(() => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
  }, [texture]);
  const { width, height } = texture.image as HTMLImageElement;
  const geometry = useMemo(() => {
    const outline = new THREE.Shape([
      new THREE.Vector2(-HALF_L, -HALF_W),
      new THREE.Vector2(DRAIN_EDGE, -HALF_W),
      new THREE.Vector2(DRAIN_EDGE, -DIVIDER_Z),
      new THREE.Vector2(HALF_L, -DIVIDER_Z),
      new THREE.Vector2(HALF_L, HALF_W),
      new THREE.Vector2(-HALF_L, HALF_W),
    ]);
    const lift = new THREE.Path();
    lift.absarc(LIFT_X, -CORRIDOR_Z, .0175, 0, Math.PI * 2, true);
    outline.holes.push(lift);

    const art = new THREE.ShapeGeometry(outline, 20);
    const positions = art.getAttribute("position");
    const uv = art.getAttribute("uv");
    // Keep the boots uphill of the flippers and extend the print to the edges.
    const artLength = .86;
    const artWidth = artLength * width / height;
    const bottom = .333;
    for (let i = 0; i < positions.count; i++) {
      uv.setXY(i, .5 + (positions.getY(i) + CENTER_Z) / artWidth,
        (bottom - positions.getX(i)) / artLength);
    }
    return art;
  }, [width, height]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh position={[0, PLAY.y + .0082, 0]} rotation={[-Math.PI / 2, 0, 0]} geometry={geometry}>
      <meshBasicMaterial map={texture} color="#e8e3ec" toneMapped={false} />
    </mesh>
  );
}

function Slate() {
  const floorShape = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(-HALF_L, -HALF_W);
    shape.lineTo(DRAIN_EDGE, -HALF_W);
    shape.lineTo(DRAIN_EDGE, HALF_W);
    shape.lineTo(-HALF_L, HALF_W);
    shape.closePath();
    const opening = new THREE.Path();
    opening.absarc(LIFT_X, -CORRIDOR_Z, .0175, 0, Math.PI * 2, true);
    shape.holes.push(opening);
    return shape;
  }, []);
  return (
    <group>
      <mesh position={[0, PLAY.y - .008, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <extrudeGeometry args={[floorShape, { depth: .016, bevelEnabled: false, curveSegments: 20 }]} />
        <meshStandardMaterial color={SLATE} roughness={.42} metalness={.25} />
      </mesh>
      <mesh position={[(DRAIN_EDGE + HALF_L) / 2, PLAY.y, (DIVIDER_Z - HALF_W) / 2]} receiveShadow>
        <boxGeometry args={[HALF_L - DRAIN_EDGE, .016, DIVIDER_Z + HALF_W]} />
        <meshStandardMaterial color={SLATE} roughness={.42} metalness={.25} />
      </mesh>

      <PlayfieldArt />
    </group>
  );
}

/** A bell's face: sunburst ring and point value, drawn to a canvas. */
function makeBellFace(value: number, color: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "#f4f1e6";
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(size / 2 + Math.cos(a) * (size / 2 - 4), size / 2 + Math.sin(a) * (size / 2 - 4));
    ctx.lineTo(
      size / 2 + Math.cos(a + 0.13) * (size / 2 - 30),
      size / 2 + Math.sin(a + 0.13) * (size / 2 - 30),
    );
    ctx.lineTo(
      size / 2 + Math.cos(a - 0.13) * (size / 2 - 30),
      size / 2 + Math.sin(a - 0.13) * (size / 2 - 30),
    );
    ctx.fill();
  }

  ctx.fillStyle = "#101418";
  ctx.font = "bold 104px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(value), size / 2, size / 2 + 8);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Pop bumper: drum, neon cap, and a skirt in the colour of the reference objects. */
function Bumper({
  id,
  x,
  z,
  color = NEON,
  value = 10,
}: {
  id: number;
  x: number;
  z: number;
  color?: string;
  value?: number;
}) {  const { scene } = useGLTF("/models/pinball/bumper.glb");
  const cap = useRef<THREE.MeshStandardMaterial | null>(null);
  const baseEmissive = useRef(new THREE.Color(color).multiplyScalar(0.5));

  const object = useMemo(() => {
    // A darker cap, so the white face and its number stand out.
    const capMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color).multiplyScalar(0.42),
      emissive: new THREE.Color(color).multiplyScalar(0.5),
      emissiveIntensity: 0.55,
      roughness: 0.3,
      metalness: 0.25,
    });
    cap.current = capMaterial;

    const root = scene.clone(true);
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const lit =
        mesh.name.includes("Cap") ||
        mesh.name.includes("Crown") ||
        mesh.name.includes("Core");
      mesh.material = lit ? capMaterial : PART_METAL;
    });
    return root;
  }, [scene, color]);

  const burst = useRef<THREE.PointLight>(null);
  const glow = useMemo(() => new THREE.Color(color), [color]);

  useFrame(() => {
    const struck = shared.flash[id] ?? 0;
    const t = (performance.now() - struck) / BELL_BLINK_MS;
    // Three hard blinks inside half a second, in the bell's own colour rather than
    // washed to white, so a hit reads as this bell answering.
    const phase = (t * BELL_BLINKS) % 1;
    const level = t >= 0 && t < 1 && phase < BELL_BLINK_DUTY ? 1 : 0;

    shared.bellLevel[id] = level;

    const material = cap.current;
    if (material) {
      material.emissiveIntensity = 0.55 + level * 2.4;
      material.emissive.copy(baseEmissive.current).lerp(glow, level * 0.9);
    }
    // The material glow alone reads weakly against the lit playfield, so the bell also
    // throws light while it is lit.
    if (burst.current) burst.current.intensity = level * 2.2;
  });

  const face = useMemo(() => makeBellFace(value, color), [value, color]);

  return (
    <group position={[x, PLAY.y, z]}>
      <pointLight
        ref={burst}
        position={[0, 0.055, 0]}
        color={color}
        intensity={0}
        distance={0.26}
        decay={2}
      />
      <primitive object={object} />
      <mesh position={[0, 0.0435, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.0225, 48]} />
        <meshBasicMaterial map={face} transparent toneMapped={false} />
      </mesh>
    </group>
  );
}

const BUMPER_TOP_POS: [number, number] = [-0.4, M(0)];

/** The wide red bumper from its artwork, sitting below the head curve. */
function TopBumper() {
  const map = useMemo(
    () => ({
      Casing: PART_CREAM,
      Frame: PART_DARK,
      Face: new THREE.MeshStandardMaterial({
        color: "#7d0b10",
        roughness: 0.1,
        metalness: 0.35,
      }),
      Screw: PART_STEEL,
    }),
    [],
  );
  const [x, z] = BUMPER_TOP_POS;
  return (
    <GltfPart
      url="/models/pinball/curved_bumper.glb"
      mapping={map}
      position={[x, PLAY.y + 0.006, z]}
      rotation={[0, Math.PI / 2, 0]}
    />
  );
}

const BOLT_MS = 260;

/** Paints a fork of lightning onto the arc's canvas: a wide glow, then a hot core. */
function paintBolt(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const size = canvas.width;
  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.shadowColor = "rgba(120, 220, 255, 0.9)";
  ctx.shadowBlur = size * 0.07;

  const strand = (fx: number, fy: number, tx: number, ty: number, spread: number, steps: number) => {
    const points: Array<[number, number]> = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const jitter = i === 0 || i === steps ? 0 : 1;
      points.push([
        fx + (tx - fx) * t + (Math.random() - 0.5) * spread * jitter,
        fy + (ty - fy) * t + (Math.random() - 0.5) * spread * 0.45 * jitter,
      ]);
    }
    const stroke = (width: number, colour: string) => {
      ctx.beginPath();
      points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.lineWidth = width;
      ctx.strokeStyle = colour;
      ctx.stroke();
    };
    stroke(size * 0.06, "rgba(110, 210, 255, 0.45)");
    stroke(size * 0.019, "rgba(240, 255, 255, 0.95)");
  };

  // three strands climbing off the plate, plus a pair of forks across it
  for (let i = 0; i < 3; i += 1) {
    strand(
      size * (0.34 + i * 0.16) + (Math.random() - 0.5) * size * 0.06,
      size * 0.94,
      size * (0.14 + Math.random() * 0.7),
      size * 0.1,
      size * (0.15 + Math.random() * 0.12),
      6,
    );
  }
  for (let i = 0; i < 2; i += 1) {
    strand(
      size * (0.42 + Math.random() * 0.16), size * 0.58,
      size * (0.08 + Math.random() * 0.84), size * (0.04 + Math.random() * 0.34),
      size * 0.2, 4,
    );
  }
}

/** The amber plate traced from the artwork, one per arm corner. */
function Slingshot({ side }: { side: 1 | -1 }) {
  const { x, z, theta } = slingPlacement(side);
  const group = useRef<THREE.Group>(null);
  const bolt = useRef<THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>(null);
  const camera = useThree((state) => state.camera);
  const lastFlash = useRef(0);

  // The plate face glows while it is charged. Cloned, because the amber material is
  // shared with every bell and post on the table.
  const face = useMemo(() => {
    const material = PART_AMBER.clone();
    material.emissive = new THREE.Color("#9fe8ff");
    material.emissiveIntensity = 0;
    return material;
  }, []);
  const mapping = useMemo(() => ({ ...SLING_MAP, Face: face }), [face]);

  const boltCanvas = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    return canvas;
  }, []);
  const boltTexture = useMemo(() => {
    const texture = new THREE.CanvasTexture(boltCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, [boltCanvas]);

  useFrame(() => {
    const struck = shared.slingFlash[side] ?? 0;
    const since = (performance.now() - struck) / 1000;
    const level = since < 0.22 ? 1 - since / 0.22 : 0;

    // A short kick pulse, so the boost is visible as well as felt.
    if (group.current) group.current.scale.setScalar(SLING_SCALE * (1 + level * 0.16));
    face.emissiveIntensity = level * 0.85;

    if (struck !== lastFlash.current) {
      lastFlash.current = struck;
      paintBolt(boltCanvas);
      boltTexture.needsUpdate = true;
    }

    const node = bolt.current;
    if (!node) return;
    const fade = Math.max(0, 1 - since / (BOLT_MS / 1000));
    node.visible = fade > 0;
    node.material.opacity = fade;
    node.scale.setScalar(0.85 + (1 - fade) * 0.5);
    // keep the arc facing the player, whatever the camera does
    node.quaternion.copy(camera.quaternion);
  });

  return (
    <group ref={group} position={[x, PLAY.y + 0.008, z]}>
      <GltfPart
        url="/models/pinball/slingshot.glb"
        mapping={mapping}
        position={[0, 0, 0]}
        rotation={[0, theta, 0]}
      />
      <mesh ref={bolt} position={[0, 0.062, 0]} visible={false}>
        <planeGeometry args={[0.13, 0.13]} />
        <meshBasicMaterial
          map={boltTexture}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

const LANE_MAP = {
  Arm: PART_METAL,
  ArmRun: PART_METAL,
  ArmElbow: PART_METAL,
  Border: PART_CREAM,
  BorderRun: PART_CREAM,
  BorderElbow: PART_CREAM,
  Hinge: PART_CREAM,
  Screw: PART_STEEL,
};

const ARM_ROTATION = Math.PI;

const WALL_MAP = {
  Body: PART_WALL,
  Plinth: PART_WALL_EDGE,
  Cap: PART_WALL_EDGE,
};

/** Divider, head curve and lane exit, modelled in Blender in world coordinates. */
function TableWalls() {
  return (
    <GltfPart
      url="/models/pinball/table_walls.glb"
      mapping={WALL_MAP}
      hidePrefix="OuterNear"
      position={[0, PLAY.y, 0]}
    />
  );
}

function ReturnTrough() {
  const lift = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (lift.current) lift.current.position.y = shared.liftY - .004;
  });
  const geometry = useMemo(() => {
    const crossSection = [
      [DRAIN_EDGE, PLAY.y + .008],
      [RETURN_CHANNEL_X - .009, PLAY.y - .039],
      [RETURN_CHANNEL_X + .012, PLAY.y - .039],
      [RETURN_BACK, PLAY.y - .006],
    ];
    const positions = crossSection.flatMap(([x, y]) => [
      x!, y!, HALF_W, x!, y! - .018, DIVIDER_Z,
    ]);
    const trough = new THREE.BufferGeometry();
    trough.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    trough.setIndex([0, 2, 1, 2, 3, 1, 2, 4, 3, 4, 5, 3, 4, 6, 5, 6, 7, 5]);
    trough.computeVertexNormals();
    return trough;
  }, []);
  return (
    <group>
      <mesh geometry={geometry} receiveShadow>
        <meshStandardMaterial color="#343b41" roughness={.47} metalness={.55} />
      </mesh>
      <mesh ref={lift} position={[LIFT_X, PLAY.y + .004, CORRIDOR_Z]} receiveShadow>
        <cylinderGeometry args={[.016, .016, .008, 24]} />
        <meshStandardMaterial color="#60666a" roughness={.42} metalness={.65} />
      </mesh>
      <mesh position={[RETURN_BACK, PLAY.y - .004, 0]}>
        <boxGeometry args={[.011, .013, PLAY.w]} />
        <meshStandardMaterial color="#1d2327" roughness={.35} metalness={.64} />
      </mesh>
    </group>
  );
}


/** The black curved guide that carries the ball down to a flipper. */
function LaneWall({ side }: { side: 1 | -1 }) {
  return (
    <GltfPart
      url={side > 0 ? "/models/pinball/lane_arm.glb" : "/models/pinball/lane_arm_right.glb"}
      mapping={LANE_MAP}
      position={[0.34, PLAY.y + 0.004, M(side * 0.112)]}
      rotation={[0, ARM_ROTATION, 0]}
    />
  );
}

// Names come from the traced PNG layers.
const SLING_MAP = {
  Casing: PART_CREAM,
  Frame: PART_DARK,
  Face: PART_AMBER,
  Screw: PART_STEEL,
};

// From the trace of the artwork:
//   obtuse corner (94.7 deg) at (-0.040, -0.013); centroid at (-0.004, -0.003)
//   its two edges run toward (0.040, -0.048) and (-0.017, 0.055)
// The obtuse corner sits on the arm's elbow, and its two edges straddle the arm's
// upper run symmetrically, so the bisector is turned onto that run.
const SLING_CORNER = { x: -0.0367, z: 0.0099 };   // centroid -> obtuse corner
// One bisector per side: the two plates are turned independently.
const SLING_BISECTOR_LEFT = { x: 0.017, z: -0.399 };    // left plate
const SLING_BISECTOR_RIGHT = { x: 0.527, z: 0.399 };    // right plate, mirrored — adjust here

/** The plates read a little larger than the trace. */
const SLING_SCALE = 1.12;
/**
 * The plate beside the left rail clears it by 2.4 mm at its traced size, so growing
 * it in place would press it into the rail. Both plates move this far toward the
 * middle instead, which keeps the tight one clear and still leaves the other one
 * well inside its rail.
 */
const SLING_INSET = 0.008;
/** A bigger plate has to trigger from its new edge, not its old one. */
const SLING_REACH = 0.062 * SLING_SCALE;
/** What a sling throws the ball at: up the table, back toward the middle. */
const SLING_AIM = { x: -0.32, z: CENTER_Z };

/** Elbow of each arm, where its two runs meet. */
const ELBOW = { x: 0.232, z: 0.2595 };
const ELBOW_RIGHT = { x: 0.232, z: -0.2045 };

/** Each arm's upper run leaves the elbow straight up-table. */
const ARM_RUN = { x: -1, z: 0 };

function rotate2(v: { x: number; z: number }, theta: number) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return { x: v.x * c + v.z * s, z: -v.x * s + v.z * c };
}

function angleTo(from: { x: number; z: number }, to: { x: number; z: number }) {
  return Math.atan2(from.z * to.x - from.x * to.z, from.x * to.x + from.z * to.z);
}

/** Turn the obtuse angle's bisector onto the arm's upper run, corner on the elbow. */
function slingPlacement(side: 1 | -1) {
  const elbow = side > 0 ? ELBOW : ELBOW_RIGHT;
  const bisector = side > 0 ? SLING_BISECTOR_LEFT : SLING_BISECTOR_RIGHT;
  const theta = angleTo(bisector, ARM_RUN);
  const corner = rotate2(SLING_CORNER, theta);
  return { x: elbow.x - corner.x, z: elbow.z - corner.z - side * SLING_INSET, theta };
}




/**
 * Flipper: the long tapered bat from the sample, with a dark rubber band around the
 * edge and a machined hub. Built along +x so a single rotation aims it.
 */
function FlipperMesh({ side }: { side: 1 | -1 }) {
  const mapping = useMemo(
    () => ({
      FlipperBorder: PART_CREAM,
      Flipper: PART_RED,
      PivotScrew: PART_STEEL,
    }),
    [],
  );

  return (
    <>
      <GltfPart url="/models/pinball/flipper.glb" mapping={mapping} />
      <mesh position={[FLIPPER.len - 0.03, 0, 0.011]}>
        <boxGeometry args={[0.008, 0.004, 0.001]} />
        <meshBasicMaterial color={side > 0 ? NEON : NEON_VIOLET} toneMapped={false} />
      </mesh>
    </>
  );
}

const LANE_ARROWS = [0.3, 0.19, 0.08];

/** A chevron pointing +x: two thick arms meeting at a point, notched at the back. */
function chevronGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0.034, 0);        // tip
  shape.lineTo(0.008, 0.032);    // outer top
  shape.lineTo(-0.03, 0.032);    // back top
  shape.lineTo(-0.01, 0);        // notch, well behind the tip
  shape.lineTo(-0.03, -0.032);   // back bottom
  shape.lineTo(0.008, -0.032);   // outer bottom
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

/**
 * The two chevron inlays above the top bumper. Each faces outward and kicks the ball
 * that way, so the visuals and the physics read one list.
 */
const TOP_ARROWS = [
  { x: -0.455, z: M(0.128), side: 1 as const, colour: "#e8403f", shade: "#9d211f", rot: -Math.PI / 2 },
  { x: -0.455, z: M(-0.128), side: -1 as const, colour: "#22a7e0", shade: "#12659a", rot: Math.PI / 2 },
];

/** Two chevron inlays above the top bumper, in the colours of the reference sheet. */
function TopArrows() {
  const geometry = useMemo(() => chevronGeometry(), []);

  return (
    <group>
      {TOP_ARROWS.map(({ x, z, colour, shade, rot }) => (
        <group key={z} position={[x, PLAY.y + 0.0088, z]}>
          {/* The darker offset reads as the raised edge in the artwork. */}
          <mesh geometry={geometry} position={[0.004, -0.0004, 0.006]} rotation={[-Math.PI / 2, 0, rot]}>
            <meshBasicMaterial color={shade} toneMapped={false} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, rot]}>
            <meshBasicMaterial color={colour} toneMapped={false} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** The middle of a side rail: half the table up, just inside the wall. */
const WALL_MID_Z = HALF_W - 0.024;

/**
 * The chevron is traced from the supplied artwork, not drawn by eye: the silhouette was
 * walked off the bitmap, simplified to eight points, and the face is that same outline
 * offset inward by a uniform rim. Points point along +x, unit width across the arms.
 */
const ARROW_OUTER: [number, number][] = [
  [+0.4240, -0.0066],
  [-0.0628, +0.4978],
  [-0.4240, +0.5000],
  [+0.0584, +0.0000],
  [-0.3800, -0.4427],
  [-0.4240, -0.5000],
  [-0.0672, -0.5000],
  [+0.4218, -0.0088],
];

const ARROW_FACE: [number, number][] = [
  [+0.3539, -0.0060],
  [-0.0841, +0.4479],
  [-0.3056, +0.4493],
  [+0.1283, -0.0005],
  [-0.3422, -0.4757],
  [-0.3225, -0.4500],
  [-0.0880, -0.4500],
  [+0.3864, +0.0265],
];

function polyGeometry(points: [number, number][]) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

/** One arrow each side: the size that fills the old footprint. */
const ARROW_SCALE = 0.068;
/** Two a side, the one further up the row a touch smaller than the one at the plate. */
const ARROW_SIZES = [1, 0.82];

/**
 * Each row leaves a slingshot plate at its outer edge and crosses to the middle of the
 * opposite wall, so the two rows read as one X on the field. The lift is there because
 * they meet in the middle: a millimetre of separation keeps the crossing from fighting
 * over the same depth.
 */
const ARROW_ROWS = [
  { side: 1 as const, to: { x: 0, z: -WALL_MID_Z }, colour: "#ff5aa8", shade: "#a82c62", lift: 0.0009 },
  { side: -1 as const, to: { x: 0, z: WALL_MID_Z }, colour: "#39e07a", shade: "#137a3f", lift: 0 },
];

/**
 * The arrows run as a chase: the one nearest the plate first, then the smaller one above
 * it, the left row leading the right, 200 ms apart.
 */
const ARROW_STEP_MS = 200;
const ARROW_LIT_MS = 260;

/** A ball over an arrow is fired at the wall that arrow points at. */
const ARROW_REACH = 0.055;
const ARROW_COOLDOWN_MS = 420;
const ARROW_SHOT_SPEED = 3.9 * SPEED;
/**
 * The arrows only answer a ball arriving from the flippers, so the ball has to be
 * travelling up the table (towards -x, since the drain is at +x). A ball on its way down
 * rides straight over them and is left alone.
 */
const ARROW_ARRIVE_SPEED = 0.15;

type SideArrowSpot = {
  index: number;
  x: number;
  z: number;
  y: number;
  rot: number;
  scale: number;
  colour: string;
  shade: string;
  /** Where the arrow points: the middle of the wall it aims at. */
  toX: number;
  toZ: number;
};

/** Every arrow a side, measured off its plate. The artwork and the physics share this. */
function sideArrowSpots(): SideArrowSpot[] {
  const gap = 0.06;   // the tail sits clear of the plate's edge

  return ARROW_ROWS.flatMap((row) =>
    ARROW_SIZES.map((factor, i) => {
      const from = slingPlacement(row.side);
      const dx = row.to.x - from.x;
      const dz = row.to.z - from.z;
      const length = Math.hypot(dx, dz);
      const ux = dx / length;
      const uz = dz / length;

      const scale = ARROW_SCALE * factor;
      const first = gap + 0.03 * ARROW_SCALE;
      const last = length - 0.424 * ARROW_SCALE - 0.008;
      const along = first + ((last - first) / 8) * i;

      return {
        index: row.side > 0 ? i : ARROW_SIZES.length + i,
        x: from.x + ux * along,
        z: from.z + uz * along,
        y: PLAY.y + 0.0088 + row.lift,
        rot: -Math.atan2(uz, ux),
        scale,
        colour: row.colour,
        shade: row.shade,
        toX: row.to.x,
        toZ: row.to.z,
      };
    }),
  );
}

const SIDE_ARROWS = sideArrowSpots();

function SideArrows() {
  const outer = useMemo(() => polyGeometry(ARROW_OUTER), []);
  const face = useMemo(() => polyGeometry(ARROW_FACE), []);
  const faces = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const rims = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const arrows = useMemo(() => sideArrowSpots(), []);

  useFrame(() => {
    const now = performance.now();
    const cycle = ARROW_STEP_MS * arrows.length;
    arrows.forEach(({ index }) => {
      // A shot arrow burns bright for a moment, on top of the chase.
      const struck = now - (shared.arrowHit[index] ?? 0) < 220;
      const lit = struck || (now - index * ARROW_STEP_MS + cycle) % cycle < ARROW_LIT_MS;
      const rim = rims.current[index];
      const fill = faces.current[index];
      if (rim) rim.opacity = lit ? 1 : 0.22;
      if (fill) fill.opacity = lit ? 1 : 0.16;
    });
  });

  return (
    <group>
      {arrows.map(({ index, scale, x, z, y, rot, colour, shade }) => (
        <group key={index} position={[x, y, z]} scale={scale}>
          <mesh geometry={outer} rotation={[-Math.PI / 2, 0, rot]}>
            <meshBasicMaterial
              ref={(material) => { rims.current[index] = material; }}
              color={shade}
              transparent
              opacity={1}
              toneMapped={false}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <mesh geometry={face} position={[0, 0.00015, 0]} rotation={[-Math.PI / 2, 0, rot]}>
            <meshBasicMaterial
              ref={(material) => { faces.current[index] = material; }}
              color={colour}
              transparent
              opacity={1}
              toneMapped={false}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Three chevrons on the shooter lane floor, blinking red and blue up the chute. */
function LaneArrows() {
  const mats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);

  const geometry = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0.024, 0);
    shape.lineTo(-0.012, 0.017);
    shape.lineTo(-0.012, -0.017);
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }, []);

  useFrame(() => {
    const now = performance.now() / 1000;
    mats.current.forEach((mat, i) => {
      if (!mat) return;
      // Each arrow is a step further along the blink, so the lane reads as a direction.
      const step = (now * 2.2 + i * 0.45) % 2;
      const red = step < 1;
      mat.color.set(red ? "#ff2f2f" : "#3a7bff");
      mat.opacity = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(now * 7 + i * 0.9));
    });
  });

  return (
    <group>
      {LANE_ARROWS.map((x, i) => (
        <mesh
          key={x}
          geometry={geometry}
          // The slate top is at PLAY.y + 0.008; anything lower is buried inside it.
          position={[x, PLAY.y + 0.0088, CORRIDOR_Z]}
          rotation={[-Math.PI / 2, 0, Math.PI]}
        >
          <meshBasicMaterial
            ref={(m) => {
              mats.current[i] = m;
            }}
            transparent
            opacity={0.8}
            toneMapped={false}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

/** The instruction card printed on the apron at the player's end. */
function ApronCard() {
  const texture = useMemo(() => {
    const w = 1024;
    const h = 236;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;

    ctx.fillStyle = "#221812";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#6f5a33";
    ctx.lineWidth = 4;
    ctx.strokeRect(7, 7, w - 14, h - 14);

    ctx.textAlign = "center";
    ctx.fillStyle = "#d8c8a2";
    ctx.font = "600 46px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText("LEFT AND RIGHT HANDLER", w / 2, 84);
    ctx.fillStyle = "#efe4c9";
    ctx.font = "600 44px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText("ARROW LEFT AND RIGHT", w / 2, 142);
    ctx.fillStyle = "#c9973f";
    ctx.font = "600 46px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText("SHOOT: SPACE", w / 2, 204);

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    return map;
  }, []);

  const outerL = PLAY.l + RAIL * 2;
  return (
    <mesh position={[outerL / 2 + .055, PLAY.y - .0124, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 2]}>
      <planeGeometry args={[0.56, 0.072]} />
      <meshStandardMaterial map={texture} roughness={0.7} metalness={0.05} />
    </mesh>
  );
}

/** The plunger: a spring and shooter rod at the bottom of the lane. */
function PlungerSpring() {
  const spring = useRef<THREE.Group>(null);

  useFrame(() => {
    if (!spring.current) return;
    spring.current.position.x = 0.472 + shared.charge * 0.02;
    spring.current.scale.x = 1 - shared.charge * 0.32;
  });

  return (
    <group ref={spring} position={[0.472, PLAY.y + 0.014, CORRIDOR_Z]}>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <mesh key={i} position={[-0.03 + i * 0.009, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.012, 0.0022, 8, 18]} />
          <meshStandardMaterial color="#b9c0c9" roughness={0.3} metalness={0.95} />
        </mesh>
      ))}
      <mesh position={[0.04, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.005, 0.005, 0.06, 12]} />
        <meshStandardMaterial color="#dfe4ea" roughness={0.25} metalness={1} />
      </mesh>
    </group>
  );
}

/** Drop target bank. */
function DropTargets() {
  const spots: [number, number][] = [
    [-0.03, -0.02],
    [-0.03, 0.02],
    [-0.06, -0.05],
    [-0.06, 0.05],
    [0, -0.055],
    [0, 0.055],
  ];
  return (
    <group position={[0, PLAY.y, 0]}>
      {spots.map(([tx, tz]) => (
        <group key={`${tx}${tz}`} position={[tx, 0, M(tz)]}>
          <mesh position={[0, 0.014, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.01, 0.028, 0.022]} />
            <meshStandardMaterial color="#39404a" roughness={0.35} metalness={0.7} />
          </mesh>
          <mesh position={[0.006, 0.027, 0]}>
            <boxGeometry args={[0.002, 0.006, 0.018]} />
            <meshStandardMaterial
              color={AMBER}
              emissive={AMBER}
              emissiveIntensity={1.4}
              roughness={0.4}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** The rollover ring: a circle of posts, exactly as in the layout sheet. */
function RolloverRing({ z }: { z: number }) {
  const ring = useMemo(() => {
    const out: [number, number][] = [];
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      // Only the up-table half: the lower arc has been cleared so the mouth below the
      // bells is open.
      if (Math.cos(a) > 0) continue;
      out.push([Math.cos(a) * 0.15 - 0.02, Math.sin(a) * 0.11]);
    }
    return out;
  }, []);

  return (
    <group>
      {ring.map(([x, dz]) => (
        <group key={`${x}${dz}`} position={[x, PLAY.y, z + dz]}>
          <mesh position={[0, 0.012, 0]} castShadow>
            <cylinderGeometry args={[0.006, 0.006, 0.024, 12]} />
            <meshStandardMaterial color="#c9ced6" roughness={0.3} metalness={0.9} />
          </mesh>
          <mesh position={[0, 0.025, 0]}>
            <sphereGeometry args={[0.005, 10, 8]} />
            <meshStandardMaterial
              color={AMBER}
              emissive={AMBER}
              emissiveIntensity={1.2}
              roughness={0.4}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Kicker and post blockers, from the objects sheet. */
const POST_MAP = { Shaft: PART_METAL, Head: PART_STEEL };

function Post({ x, z }: { x: number; z: number }) {
  return (
    <GltfPart url="/models/pinball/post.glb" mapping={POST_MAP} position={[x, PLAY.y, z]} />
  );
}

// ------------------------------------------------------------------ physics + ball

function Pinball({
  onScore,
  onCharge,
  active,
  locked,
  onBallLost,
  onPhysicsReady,
}: {
  onScore: (v: number) => void;
  onCharge: (v: number) => void;
  active: boolean;
  locked: boolean;
  onBallLost: () => void;
  onPhysicsReady: () => void;
}) {
  const activeRef = useRef(active);
  activeRef.current = active;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const lostRef = useRef(onBallLost);
  lostRef.current = onBallLost;
  // standing up from the table stops the arcade bed and the rolling bed at once
  useEffect(() => {
    if (!active) audio.silence();
    return () => {
      if (!active) audio.silence();
    };
  }, [active]);
  const { camera, gl } = useThree();
  const ballMesh = useRef<THREE.Mesh>(null);
  const ballRoot = useRef<THREE.Group>(null);
  const liveBall = useRef<RAPIER.RigidBody | null>(null);
  const { scene: ballScene } = useGLTF("/models/pinball/ball.glb");
  const ballModel = useMemo(() => {
    const material = new THREE.MeshPhysicalMaterial({
      color: "#d8dde4",
      roughness: 0.1,
      metalness: 0.95,
      clearcoat: 0.6,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.1,
    });
    const root = ballScene.clone(true);
    root.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = material;
      m.castShadow = true;
      m.receiveShadow = true;
    });
    return root;
  }, [ballScene]);
  const leftFlip = useRef<THREE.Group>(null);
  const rightFlip = useRef<THREE.Group>(null);
  const leftBody = useRef<RAPIER.RigidBody | null>(null);
  const rightBody = useRef<RAPIER.RigidBody | null>(null);
  const world = useRef<RAPIER.World | null>(null);
  const acc = useRef(0);
  const events = useRef<RAPIER.EventQueue | null>(null);
  const scoring = useRef<Record<number, number>>({});
  const slingSides = useRef(new Map<number, number>());
  /** Cooldown per slingshot side and per chevron, so one pass cannot fire twice. */
  const stalled = useRef(0);
  const slingCooldown = useRef<Record<number, number>>({});
  /** Cooldown per bell, so a ball resting in the ring is kicked out, not machine-gunned. */
  const bellCooldown = useRef<Record<number, number>>({});
  /** Cooldown per side arrow, so one pass fires once. */
  const sideArrowCooldown = useRef<Record<number, number>>({});
  const arrowCooldown = useRef<Record<number, number>>({});
  const lastVel = useRef({ x: 0, z: 0 });
  const [ready, setReady] = useState(false);
  const cleanups = useRef<(() => void)[]>([]);
  const mode = useRef<"idle" | "play" | "return" | "over">("idle");
  const ballReturn = useRef<BallReturn | null>(null);
  const shooterGate = useRef<ShooterGate | null>(null);
  const flip = useRef({
    left: FLIP_REST,
    right: -FLIP_REST,
    leftTarget: FLIP_REST,
    rightTarget: -FLIP_REST,
  });


  useEffect(() => {
    let cancelled = false;
    let myWorld: RAPIER.World | null = null;
    let myBall: RAPIER.RigidBody | null = null;
    let myEvents: RAPIER.EventQueue | null = null;

    void (async () => {
      await prepareRapier();
      if (cancelled) return;

      // The table is flat on screen; the slope is this constant pull toward the player.
      const w = new RAPIER.World({ x: DOWNHILL * SPEED, y: -9.81, z: 0 });
      w.timestep = 1 / 240;
      const gate = new ShooterGate(w, PLAY.y, BALL_R);
      shooterGate.current = gate;

      addTableContainment(w, PLAY.y, HALF_L, HALF_W);

      // Playfield floor.
      for (const { x0, x1, z0, z1 } of BED_SECTIONS) {
        w.createCollider(
          RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, .008, (z1 - z0) / 2)
            .setTranslation((x0 + x1) / 2, PLAY.y, (z0 + z1) / 2)
            .setFriction(.08)
            .setRestitution(.18),
        );
      }

      const box = (
        hx: number,
        hz: number,
        x: number,
        z: number,
        restitution = 0.45,
        score = 0,
      ) => {
        const collider = w.createCollider(
          RAPIER.ColliderDesc.cuboid(hx, 0.03, hz)
            .setTranslation(x, PLAY.y + 0.02, z)
            .setFriction(0.12)
            .setRestitution(restitution),
        );
        if (score) scoring.current[collider.handle] = score;
        return collider;
      };

      // Top bumper: three boxes traced from its own artwork. The middle is shallower
      // than the wings, so one box across the whole thing would block the dip.
      for (const part of [
        { dx: -0.003, dz: 0.066, hx: 0.047, hz: 0.033 },
        { dx: -0.012, dz: 0.0, hx: 0.032, hz: 0.033 },
        { dx: -0.003, dz: -0.066, hx: 0.047, hz: 0.033 },
      ]) {
        w.createCollider(
          RAPIER.ColliderDesc.cuboid(part.hx, 0.022, part.hz)
            .setTranslation(
              BUMPER_TOP_POS[0] + part.dx,
              PLAY.y + 0.022,
              BUMPER_TOP_POS[1] + part.dz,
            )
            .setFriction(0.06)
            .setRestitution(0.55),
        );
      }

      // The slingshot plates are deliberately NOT solid: a solid body trapped the
      // ball against them. They kick by proximity instead, below.

      // Funnels: two walls per side running from the side rail down to the flipper
      // pivot. Anything coming down the side is delivered onto a flipper, which is
      // what keeps the ball alive.
      for (const side of [1, -1] as const) {
        const pts: [number, number][] = [
          // Upper end meets the side wall, so nothing can perch on the tip or slip
          // behind it.
          [0.04, side > 0 ? HALF_W - 0.012 : DIVIDER_Z + 0.008],
          [0.2, M(side * 0.16)],
          // Lower end lands on the flipper hinge.
          [0.34, M(side * 0.112)],
        ];
        for (let i = 0; i < pts.length - 1; i += 1) {
          const [x0, z0] = pts[i]!;
          const [x1, z1] = pts[i + 1]!;
          const dx = x1 - x0;
          const dz = z1 - z0;
          const len = Math.hypot(dx, dz);
          w.createCollider(
            RAPIER.ColliderDesc.cuboid(len / 2, 0.03, 0.007)
              .setTranslation((x0 + x1) / 2, PLAY.y + 0.03, (z0 + z1) / 2)
              .setRotation(quatFromY(Math.atan2(-dz, dx)))
              .setFriction(0.05)
              .setRestitution(0.35),
          );
          if (i === 0) {
            w.createCollider(
              RAPIER.ColliderDesc.cylinder(0.03, 0.009)
                .setTranslation(x0, PLAY.y + 0.03, z0)
                .setFriction(0.05)
                .setRestitution(0.4),
            );
          }
        }
      }

      // Bumpers: solid, but they score and kick by their ring rather than by the
      // contact, so the collider only carries the artwork's shape. Restitution stays
      // modest because the ring answers before the ball reaches the surface.
      BUMPERS.forEach((b) => {
        w.createCollider(
          RAPIER.ColliderDesc.ball(BELL_R)
            .setTranslation(b.x, PLAY.y + 0.034, M(b.dz))
            .setFriction(0.02)
            .setRestitution(0.5),
        );
      });

      // Drop targets: a diamond of six in the middle of the field.
      for (const [tx, tz] of [
        [-0.03, -0.02],
        [-0.03, 0.02],
        [-0.06, -0.05],
        [-0.06, 0.05],
        [0.0, -0.055],
        [0.0, 0.055],
      ]) {
        const c = box(0.008, 0.014, tx!, M(tz!), 0.7);
        scoring.current[c.handle] = 50;
      }

      // Posts. The lower arc of the big ring is skipped, matching the switched-off
      // rollover dots above, so nothing invisible is left in the open mouth.
      const ring = (cx: number, cz: number, r: number, count: number, upTableOnly = false) => {
        for (let i = 0; i < count; i += 1) {
          const a = (i / count) * Math.PI * 2;
          if (upTableOnly && Math.cos(a) > 0) continue;
          const c = w.createCollider(
            RAPIER.ColliderDesc.cylinder(0.02, 0.007)
              .setTranslation(cx + Math.cos(a) * r, PLAY.y + 0.02, cz + Math.sin(a) * r)
              .setRestitution(0.7),
          );
          scoring.current[c.handle] = 10;
        }
      };
      ring(-0.02, M(0), 0.13, 12, true);
      ring(-0.27, M(0), 0.075, 8);

      // Flippers: kinematic, so a rotation drags the ball rather than teleporting it.
      const makeFlipper = (side: 1 | -1) => {
        const body = w.createRigidBody(
          RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
            0.34,
            PLAY.y + 0.02,
            M(side * 0.112),
          ),
        );
        w.createCollider(
          RAPIER.ColliderDesc.cuboid(FLIPPER.len / 2, 0.0138, FLIPPER.width / 2)
            .setTranslation(FLIPPER.len / 2, 0, 0)
            .setFriction(0.06)
            .setRestitution(0.66),
          body,
        );
        body.setRotation(quatFromY(side * FLIP_REST), true);
        return body;
      };
      leftBody.current = makeFlipper(1);
      rightBody.current = makeFlipper(-1);

      // Ball: starts in the corridor, held until the plunger fires.
      const ball = w.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(PLUNGER_X, PLUNGER_Y, CORRIDOR_Z)
          .setLinearDamping(0.07)
          .setAngularDamping(0.4)
          .setCcdEnabled(true),
      );
      const ballCollider = w.createCollider(
        RAPIER.ColliderDesc.ball(BALL_R)
          .setDensity(7)
          .setFriction(0.1)
          .setRestitution(0.45)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        ball,
      );

      if (cancelled) {
        w.free();
        return;
      }

      world.current = w;
      myWorld = w;
      myBall = ball;
      // The queue belongs to its world; a queue from a freed world corrupts wasm when
      // it is handed to a different one.
      myEvents = new RAPIER.EventQueue(true);
      events.current = myEvents;
      shared.ball = ball;
      liveBall.current = ball;
      const ballColliderRef = ballCollider;
      (window as unknown as { __flip?: () => unknown }).__flip = () => ({
        left: Number(flip.current.left.toFixed(3)),
        right: Number(flip.current.right.toFixed(3)),
      });
      (window as unknown as { __at?: (x: number, y: number, z: number) => unknown }).__at = (
        x: number,
        y: number,
        z: number,
      ) => {
        const hits: { h: number; x: number; y: number; z: number }[] = [];
        w.intersectionsWithPoint({ x, y, z }, (c) => {
          const tr = c.translation();
          hits.push({
            h: c.handle,
            x: Number(tr.x.toFixed(3)),
            y: Number(tr.y.toFixed(3)),
            z: Number(tr.z.toFixed(3)),
          });
          return true;
        });
        return hits;
      };
      (window as unknown as { __ghost?: (on: boolean) => void }).__ghost = (on: boolean) => {
        ballColliderRef.setSensor(on);
      };
      (window as unknown as { __near?: () => unknown }).__near = () => {
        const bt = ball.translation();
        const out: { h: number; x: number; z: number; shape: string }[] = [];
        w.forEachCollider((c) => {
          const tr = c.translation();
          const d = Math.hypot(tr.x - bt.x, tr.z - bt.z);
          if (d < 0.09) {
            out.push({
              h: c.handle,
              x: Number(tr.x.toFixed(3)),
              z: Number(tr.z.toFixed(3)),
              shape: String(c.shape.type),
            });
          }
        });
        return { ball: { x: Number(bt.x.toFixed(3)), z: Number(bt.z.toFixed(3)) }, near: out };
      };
      (window as unknown as { __place?: (x: number, z: number) => void }).__place = (
        x: number,
        z: number,
      ) => {
        const ball = liveBall.current;
        if (!ball || !world.current) return;
        mode.current = "play";
        try {
          if (z < DIVIDER_Z && x > -.31) gate.open();
          else gate.close();
          ball.setTranslation({ x, y: PLAY.y + 0.03, z }, true);
          ball.setLinvel({ x: 0, y: 0, z: 0 }, true);
        } catch {
          // A handle from a world that has been freed; ignore rather than throw.
        }
      };
      (window as unknown as { __kick?: (vx: number, vz: number) => void }).__kick = (
        vx: number,
        vz: number,
      ) => {
        const ball = liveBall.current;
        if (!ball || !world.current) return;
        mode.current = "play";
        try {
          ball.setLinvel({ x: vx, y: 0, z: vz }, true);
        } catch {
          // Freed world; ignore.
        }
      };
      (window as unknown as { __audioState?: () => string }).__audioState = () => audio.state;
      (window as unknown as { __ambience?: () => unknown }).__ambience = () => audio.ambienceStatus;

      (window as unknown as { __pin?: () => unknown }).__pin = () => {
        if (!liveBall.current || !world.current) return { x: 0, y: 0, z: 0, vx: 0, vz: 0, charge: 0, mode: "idle", held: false, slingKicks: 0, bumperKicks: 0 };
        const ball = liveBall.current;
        const tr = ball.translation();
        const v = ball.linvel();
        return {
          x: tr.x,
          y: tr.y,
          z: tr.z,
          vx: v.x,
          vz: v.z,
          charge: shared.charge,
          mode: mode.current,
          held: shared.plungerHeld,
          slingKicks: shared.slingKicks,
          slingMap: slingSides.current.size,
          bumperKicks: shared.bumperKicks,
          bellLevel: { ...shared.bellLevel },
        };
      };
      // Fires a sling's arc on demand, for tuning the flash without waiting for a hit.
      (window as unknown as { __slingFlash?: (side: 1 | -1) => void }).__slingFlash = (side) => {
        shared.slingFlash[side] = performance.now();
      };
      // Same, for a bell's blink.
      (window as unknown as { __bumpFlash?: (id: number) => void }).__bumpFlash = (id) => {
        shared.flash[id] = performance.now();
      };
      shared.onScore = onScore;
      setReady(true);
      onPhysicsReady();

      // Keyboard: Space charges the plunger, arrows/A-D work the flippers.
      const down = (e: KeyboardEvent) => {
        if (!activeRef.current) return;
        // The first key press is also what lets the browser start audio.
        void audio.unlock();

        if (e.code === "Space") {
          e.preventDefault();
          if (mode.current === "idle" && !e.repeat) shared.plungerHeld = true;
          return;
        }
        if (e.code === "ArrowLeft" || e.code === "KeyA") {
          if (flip.current.leftTarget === FLIP_REST) audio.flipper();
          flip.current.leftTarget = FLIP_REST + FLIP_SWING;
        }
        if (e.code === "ArrowRight" || e.code === "KeyD") {
          if (flip.current.rightTarget === -FLIP_REST) audio.flipper();
          flip.current.rightTarget = -FLIP_REST - FLIP_SWING;
        }
      };
      const up = (e: KeyboardEvent) => {
        if (!activeRef.current) return;
        if (e.code === "Space") {
          e.preventDefault();
          if (mode.current !== "idle" || !shared.plungerHeld) return;
          shared.plungerHeld = false;
          mode.current = "play";
          (window as unknown as { __fires?: number }).__fires =
            ((window as unknown as { __fires?: number }).__fires ?? 0) + 1;
          const speed = launchSpeed(shared.charge) * SPEED;
          audio.launch(shared.charge);
          gate.open();
          ball.setLinvel({ x: -speed, y: 0, z: 0 }, true);
          (window as unknown as { __fireVel?: unknown }).__fireVel = ball.linvel();
          shared.charge = 0;
          onCharge(0);
          return;
        }
        if (e.code === "ArrowLeft" || e.code === "KeyA") {
          flip.current.leftTarget = FLIP_REST;
        }
        if (e.code === "ArrowRight" || e.code === "KeyD") {
          flip.current.rightTarget = -FLIP_REST;
        }
      };

      window.addEventListener("keydown", down);
      window.addEventListener("keyup", up);
      cleanups.current.push(() => {
        window.removeEventListener("keydown", down);
        window.removeEventListener("keyup", up);
      });
    })();

    return () => {
      cancelled = true;
      cleanups.current.forEach((fn) => fn());
      cleanups.current = [];
      myWorld?.free();
      if (world.current === myWorld) world.current = null;
      shooterGate.current = null;
      if (events.current === myEvents) events.current = null;
      if (shared.ball === myBall) shared.ball = null;
      // Drop the live handle too, and the debug hooks with it: a stale handle points
      // into freed wasm memory and throws on the next read.
      if (liveBall.current === myBall) liveBall.current = null;
      const win = window as unknown as Record<string, unknown>;
      delete win.__pin;
      delete win.__kick;
      delete win.__place;
      delete win.__at;
      delete win.__near;
      delete win.__ghost;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  const resetBall = useCallback(() => {
    const ball = shared.ball;
    if (!ball) return;
    ball.setTranslation(
      LOADED_BALL,
      true,
    );
    ball.setLinvel({ x: 0, y: 0, z: 0 }, true);
    ball.setAngvel({ x: 0, y: 0, z: 0 }, true);
    shared.charge = 0;
    onCharge(0);
  }, [onCharge]);

  /**
   * The bells answer on the ring, tested every physics step rather than every frame.
   * A ball at full speed covers 22 mm in a step against a 60 mm ring, so it cannot be
   * stepped over, and because the test repeats the ball cannot come to rest on a bell:
   * if it stays inside the ring it is kicked again as soon as the cooldown allows.
   */
  const strikeBells = useCallback((ball: RAPIER.RigidBody) => {
    const now = performance.now();
    const t = ball.translation();

    BUMPERS.forEach((b, index) => {
      if (now < (bellCooldown.current[index] ?? 0)) return;
      const bz = M(b.dz);
      const dx = t.x - b.x;
      const dz = t.z - bz;
      const distance = Math.hypot(dx, dz);
      if (distance > BELL_REACH) return;
      bellCooldown.current[index] = now + 200;

      shared.bumperKicks += 1;
      shared.flash[index] = now;
      audio.bell(index);

      shared.score += b.value;
      shared.onScore?.(shared.score);

      // Radial, with a fallback when the ball is dead centre so it never sits there.
      const dir =
        distance > 0.004
          ? { x: dx / distance, z: dz / distance }
          : { x: 0.6, z: t.z >= bz ? 0.8 : -0.8 };

      // Clear the bell before the kick: inside the collider the solver would spend the
      // impulse pushing the ball back out instead.
      const clear = BELL_R + BALL_R + 0.012;
      ball.setTranslation(
        { x: b.x + dir.x * clear, y: PLAY.y + BALL_R + 0.002, z: bz + dir.z * clear },
        true,
      );
      const v = ball.linvel();
      const incoming = Math.hypot(v.x, v.z);
      const outSpeed = Math.min(MAX_SPEED, Math.max(3.0 * SPEED, incoming * 0.85 + 2.2 * SPEED));
      ball.setLinvel({ x: dir.x * outSpeed, y: 0.2, z: dir.z * outSpeed }, true);
    });
  }, []);

  /**
   * An arrow fires the ball at the middle of the wall it points at: the two rows cross
   * the field, so the left pair sends it to the right rail and the right pair to the
   * left. Aimed rather than nudged, and tested per physics step so a fast ball cannot
   * cross an arrow between two frames.
   */
  const strikeArrows = useCallback((ball: RAPIER.RigidBody) => {
    const now = performance.now();
    const t = ball.translation();
    const v = ball.linvel();
    // Only a ball climbing the table counts. One falling on to an arrow is ignored.
    if (v.x > -ARROW_ARRIVE_SPEED) return;

    for (const arrow of SIDE_ARROWS) {
      if (now < (sideArrowCooldown.current[arrow.index] ?? 0)) continue;
      if (Math.hypot(t.x - arrow.x, t.z - arrow.z) > ARROW_REACH) continue;
      sideArrowCooldown.current[arrow.index] = now + ARROW_COOLDOWN_MS;

      const dx = arrow.toX - t.x;
      const dz = arrow.toZ - t.z;
      const length = Math.hypot(dx, dz) || 1;
      ball.setLinvel(
        { x: (dx / length) * ARROW_SHOT_SPEED, y: 0.12, z: (dz / length) * ARROW_SHOT_SPEED },
        true,
      );

      shared.arrowHit[arrow.index] = now;
      audio.impact(0.6);
    }
  }, []);

  useFrame((_, delta) => {
    if (!activeRef.current) return;
    const w = world.current;
    const ball = liveBall.current;
    if (!w || !ball) return;

    // The ball is audible: a rolling bed that follows its speed, and an impact
    // whenever its velocity changes sharply (a wall, a post, a flipper).
    {
      const v = ball.linvel();
      const speedNow = Math.hypot(v.x, v.z);
      audio.roll(ballReturn.current?.speed ?? speedNow);

      const prev = lastVel.current;
      const dv = Math.hypot(v.x - prev.x, v.z - prev.z);
      lastVel.current = { x: v.x, z: v.z };
      if (mode.current === "play" && dv > 0.9) {
        audio.impact(Math.min(1, dv / 5));
      }
    }


    if (shared.plungerHeld && mode.current === "idle") {
      shared.charge = Math.min(1, shared.charge + delta / 1.1);
      onCharge(shared.charge);
    }

    // Rest the ball against the plunger while the lane is loaded.
    if (mode.current === "idle") {
      ball.setTranslation(
        { x: PLUNGER_X + shared.charge * .016, y: PLUNGER_Y, z: CORRIDOR_Z },
        true,
      );
      ball.setLinvel({ x: 0, y: 0, z: 0 }, true);
      ball.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }

    // Sweep each flipper toward its target at a fixed rate, so the bat has a real
    // speed instead of snapping through the ball.
    const swing = FLIP_SPEED * delta;
    const f = flip.current;
    const step = (current: number, target: number) => {
      if (Math.abs(target - current) <= swing) return target;
      return current + Math.sign(target - current) * swing;
    };
    f.left = step(f.left, f.leftTarget);
    f.right = step(f.right, f.rightTarget);
    leftBody.current?.setNextKinematicRotation(quatFromY(f.left));
    rightBody.current?.setNextKinematicRotation(quatFromY(f.right));

    if (leftFlip.current) leftFlip.current.rotation.y = f.left;
    if (rightFlip.current) rightFlip.current.rotation.y = f.right;

    const queue = events.current;
    if (!queue) return;

    acc.current += Math.min(delta, 0.05);
    let steps = 0;
    try {
      while (acc.current >= w.timestep && steps < 12) {
        w.step(queue);
        if (mode.current === "play") {
          shooterGate.current?.step(ball);
          strikeBells(ball);
          strikeArrows(ball);
        }
        acc.current -= w.timestep;
        steps += 1;
      }
    } catch {
      // The world was freed underneath us (hot reload). Drop the handles so this loop
      // stops touching it; the effect rebuilds them on its next run.
      world.current = null;
      liveBall.current = null;
      shared.ball = null;
      return;
    }

    if (queue) {
      queue.drainCollisionEvents((h1, h2, started) => {
        if (!started || mode.current !== "play") return;
        const value = scoring.current[h1] ?? scoring.current[h2];
        if (value) {
          shared.score += value;
          shared.onScore?.(shared.score);
        }

        // A slingshot throws the ball back out in a random direction, biased away
        // from its rail and up the table.
        const slingSide = slingSides.current.get(h1) ?? slingSides.current.get(h2);
        if (slingSide !== undefined) {
          shared.slingKicks += 1;
          const inward = slingSide > 0 ? -1 : 1;
          const railZ = slingSide > 0 ? 0.27 : -0.203;
          const plateZ = railZ - slingSide * 0.025;
          const speed = (3.4 + Math.random() * 1.4) * SPEED;
          const spread = (Math.random() - 0.5) * (Math.PI * 0.72);
          const vz = Math.cos(spread) * inward * speed;
          const vx = Math.sin(spread) * speed - 1.1 * SPEED;

          // The ball is usually inside the plate when the contact fires; move it clear
          // first, or the solver spends the kick pushing it out of the geometry.
          const t = ball.translation();
          ball.setTranslation(
            { x: t.x, y: PLAY.y + 0.025, z: plateZ + inward * 0.05 },
            true,
          );
          ball.setLinvel({ x: vx, y: 0.15, z: vz }, true);
        }
      });
    }

    const returning = ballReturn.current;
    if (returning) {
      const loaded = returning.step(delta);
      ballRoot.current?.position.copy(returning.position);
      ballRoot.current?.quaternion.copy(returning.rotation);
      shared.liftY = returning.liftHeight - BALL_R;
      if (loaded) {
        ballReturn.current = null;
        ball.setRotation(returning.rotation, true);
        resetBall();
        ball.setEnabled(!lockedRef.current);
        mode.current = lockedRef.current ? "over" : "idle";
        audio.impact(.22);
      }
      return;
    }

    const t = ball.translation();
    const r = ball.rotation();
    if (ballRoot.current) {
      ballRoot.current.position.set(t.x, t.y, t.z);
      ballRoot.current.quaternion.set(r.x, r.y, r.z, r.w);
    }

    // Slingshots and chevrons are triggered by proximity rather than by collision
    // handle: it is deterministic, and it cannot be broken by a collider handle
    // changing when the world is rebuilt. Bumpers are deliberately not here: they
    // are scored and kicked by their collider, in the drain above.
    if (mode.current === "play") {
      const t = ball.translation();
      const now = performance.now();

      for (const side of [1, -1] as const) {
        const plate = slingPlacement(side);
        const dx = t.x - plate.x;
        const dz = t.z - plate.z;
        if (Math.hypot(dx, dz) > SLING_REACH) continue;
        if (now < (slingCooldown.current[side] ?? 0)) continue;
        slingCooldown.current[side] = now + 260;

        const inward = side > 0 ? -1 : 1;
        const incoming = Math.hypot(ball.linvel().x, ball.linvel().z);

        // Throw it up the table and back toward the middle, rather than straight out
        // of the face the ball touched: a ball arriving down the rail used to be sent
        // back into the rail. Some of the contact normal is kept so it still reads as
        // a bounce off the rubber, and the spread is tighter than the old 90 degrees.
        const awayX = t.x - plate.x;
        const awayZ = t.z - plate.z;
        const awayLen = Math.hypot(awayX, awayZ) || 1;
        const aimX = SLING_AIM.x - t.x;
        const aimZ = SLING_AIM.z - t.z;
        const aimLen = Math.hypot(aimX, aimZ) || 1;
        const mixX = (awayX / awayLen) * 0.35 + (aimX / aimLen) * 0.8;
        const mixZ = (awayZ / awayLen) * 0.35 + (aimZ / aimLen) * 0.8;
        const mixLen = Math.hypot(mixX, mixZ) || 1;
        const angle =
          Math.atan2(mixZ / mixLen, mixX / mixLen) + (Math.random() - 0.5) * (Math.PI / 6);

        const boost = Math.min(
          MAX_SPEED,
          Math.max(3.5 * SPEED, incoming * 1.2 + 1.2 * SPEED),
        );
        const vx = Math.cos(angle) * boost;
        const vz = Math.sin(angle) * boost;

        shared.score += 25;
        shared.onScore?.(shared.score);
        shared.slingFlash[side] = now;
        audio.impact(1);

        ball.setTranslation(
          { x: t.x, y: PLAY.y + 0.025, z: plate.z + inward * 0.06 },
          true,
        );
        ball.setLinvel({ x: vx, y: 0.15, z: vz }, true);
      }

      // The chevrons fire the ball out to their own side, gently.
      for (const arrow of TOP_ARROWS) {
        const ax = t.x - arrow.x;
        const az = t.z - arrow.z;
        if (Math.hypot(ax, az) > 0.055) continue;
        if (now < (arrowCooldown.current[arrow.side] ?? 0)) continue;
        arrowCooldown.current[arrow.side] = now + 300;

        audio.chevron(arrow.side);
        ball.setLinvel({ x: -0.55 * SPEED, y: 0.12, z: arrow.side * 2.8 * SPEED }, true);
      }
    }

    // Keep the ball inside the range a real table can reach, and never let it come to
    // a permanent stop on the playfield: a dead ball is a soft lock, not a skill shot.
    if (mode.current === "play") {
      const v = ball.linvel();
      const speed = Math.hypot(v.x, v.z);
      if (speed > MAX_SPEED) {
        const k = MAX_SPEED / speed;
        ball.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
      } else if (speed < 0.08) {
        stalled.current += 1;
        if (stalled.current > 45) {
          stalled.current = 0;
          ball.setLinvel(
            { x: (-0.9 - Math.random() * 0.5) * SPEED, y: 0.1, z: (Math.random() - 0.5) * 1.2 * SPEED },
            true,
          );
        }
      } else {
        stalled.current = 0;
      }
    }

    // An interrupted launch can settle at the spring. A ball in play must drain first.
    if (
      mode.current === "play" &&
      shooterGate.current?.launching &&
      t.z < DIVIDER_Z &&
      t.x > PLUNGER_X - 0.03 &&
      Math.hypot(ball.linvel().x, ball.linvel().z) < 0.35
    ) {
      shooterGate.current.close();
      mode.current = "idle";
      resetBall();
    }

    // Let Rapier carry it beyond the flippers. The recessed trough then guides it to the shooter.
    if (mode.current === "play") {
      const inTrough = t.x >= DRAIN_EDGE && t.z > DIVIDER_Z &&
        (ball.linvel().x >= 0 || t.y < PLUNGER_Y - .012);
      if (inTrough || t.y < PLAY.y - .08) {
        audio.drain();
        lostRef.current();
        shared.plungerHeld = false;
        shared.charge = 0;
        onCharge(0);
        mode.current = "return";
        const start = inTrough
          ? new THREE.Vector3(t.x, t.y, t.z)
          : new THREE.Vector3(DRAIN_EDGE, PLAY.y - .019, CENTER_Z);
        const velocity = ball.linvel();
        ballReturn.current = new BallReturn(
          start, new THREE.Quaternion(r.x, r.y, r.z, r.w),
          new THREE.Vector3(velocity.x, velocity.y, velocity.z), LOADED_BALL, BALL_R,
        );
        ball.setEnabled(false);
      }
    }
  });

  return (
    <>
      <group ref={ballRoot} position={[LOADED_BALL.x, LOADED_BALL.y, LOADED_BALL.z]}>
        <primitive object={ballModel} />
      </group>

      <group ref={leftFlip} position={[0.34, PLAY.y + 0.02, M(0.112)]} scale={[1, 1.15, 1]}>
        <FlipperMesh side={1} />
      </group>
      <group ref={rightFlip} position={[0.34, PLAY.y + 0.02, M(-0.112)]} scale={[1, 1.15, 1]}>
        <FlipperMesh side={-1} />
      </group>
    </>
  );
}

function quatFromY(angle: number): { x: number; y: number; z: number; w: number } {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
  return { x: q.x, y: q.y, z: q.z, w: q.w };
}

// ------------------------------------------------------------------ cabinet shell

function BackboxLcd({ score, balls }: { score: number; balls: number }) {
  const { ctx, texture } = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = LCD_WIDTH;
    canvas.height = LCD_HEIGHT;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return { ctx: canvas.getContext("2d"), texture };
  }, []);

  useLayoutEffect(() => {
    if (!ctx) return;
    drawPinballLcd(ctx, score, balls);
    texture.needsUpdate = true;
  }, [ctx, texture, score, balls]);
  useEffect(() => () => texture.dispose(), [texture]);

  const height = .2;
  const width = height * LCD_WIDTH / LCD_HEIGHT;
  return (
    <group position={[.069, .01, 0]} rotation={[0, Math.PI / 2, 0]}>
      <RoundedBox args={[width + .026, height + .027, .016]} radius={.006} smoothness={3}>
        <meshStandardMaterial color="#282520" metalness={.55} roughness={.35} />
      </RoundedBox>
      <mesh position={[0, 0, .0082]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Cabinet({ score, balls, mobile = false }: { score: number; balls: number; mobile?: boolean }) {
  const textures = useMemo(() => makeWoodTextures(), []);
  const wood = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.map,
        roughnessMap: textures.roughnessMap,
        color: "#5d4230",
        roughness: 0.55,
        metalness: 0.05,
      }),
    [textures],
  );

  const outerW = PLAY.w + RAIL * 2;
  const outerL = PLAY.l + RAIL * 2;

  return (
    <group>
      <Slate />
      {!mobile && (
        <GltfPart
          url="/models/pinball/cabinet_frame.glb"
          mapping={{ CabinetFrame: wood }}
          position={[0, PLAY.y - 0.0475, 0]}
        />
      )}

      {BUMPERS.map((b, i) => (
        <Bumper key={i} id={i} x={b.x} z={M(b.dz)} color={b.color} />
      ))}

      <DropTargets />
      <RolloverRing z={M(0)} />
      <SideArrows />

      <PlungerSpring />
      <ApronCard />
      <LaneArrows />
      <Slingshot side={1} />
      <Slingshot side={-1} />
      <Post x={0.3} z={M(0.2)} />
      <Post x={0.3} z={M(-0.2)} />

      <LaneWall side={1} />
      <LaneWall side={-1} />

      <TopArrows />
      <TopBumper />
      <TableWalls />
      <ReturnTrough />

      {!mobile && (
      <>
      {/* Cabinet body: the box the playfield drops into. */}
      <RoundedBox
        args={[outerL / 2 + .025 + DRAIN_EDGE, .24, outerW + .05]}
        radius={0.01}
        smoothness={3}
        position={[(DRAIN_EDGE - outerL / 2 - .025) / 2, PLAY.y - .145, 0]}
        castShadow
        receiveShadow
      >
        <primitive object={wood} attach="material" />
      </RoundedBox>
      <RoundedBox
        args={[outerL / 2 + .025 - DRAIN_EDGE, .168, outerW + .05]}
        radius={.01}
        smoothness={3}
        position={[(DRAIN_EDGE + outerL / 2 + .025) / 2, PLAY.y - .181, 0]}
        castShadow
        receiveShadow
      >
        <primitive object={wood} attach="material" />
      </RoundedBox>

      {/* Apron across the player's end. */}
      <RoundedBox
        args={[0.085, 0.13, outerW * 0.9]}
        radius={0.008}
        smoothness={2}
        position={[outerL / 2 + .055, PLAY.y - .078, 0]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color="#241a13" roughness={0.6} metalness={0.1} />
      </RoundedBox>

      {/* Legs with feet. */}
      {[
        [outerL / 2 - 0.07, outerW / 2 - 0.07],
        [outerL / 2 - 0.07, -(outerW / 2 - 0.07)],
        [-(outerL / 2 - 0.07), outerW / 2 - 0.07],
        [-(outerL / 2 - 0.07), -(outerW / 2 - 0.07)],
      ].map(([lx, lz], i) => {
        const top = PLAY.y - 0.26;
        const legLength = top;
        return (
          <group key={`leg${i}`} position={[lx!, 0, lz!]}>
            <RoundedBox
              args={[0.052, legLength, 0.052]}
              radius={0.006}
              smoothness={2}
              position={[0, legLength / 2, 0]}
              castShadow
              receiveShadow
            >
              <primitive object={wood} attach="material" />
            </RoundedBox>
            <RoundedBox
              args={[0.085, 0.018, 0.085]}
              radius={0.004}
              smoothness={2}
              position={[0, 0.009, 0]}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial color="#1b1b1e" roughness={0.4} metalness={0.7} />
            </RoundedBox>
            {/* Leveller collar, as on a real cabinet leg. */}
            <mesh position={[0, legLength * 0.72, 0]} castShadow>
              <cylinderGeometry args={[0.034, 0.034, 0.05, 16]} />
              <meshStandardMaterial color="#2a2a2e" roughness={0.35} metalness={0.8} />
            </mesh>
          </group>
        );
      })}

      {/* Backbox at the far end, lid open. */}
      <group position={[-(outerL / 2 + 0.1), PLAY.y + 0.2, 0]} rotation={[0, 0, 0.1]}>
        <RoundedBox
          args={[0.13, 0.34, outerW * 0.86]}
          radius={0.01}
          smoothness={3}
          castShadow
          receiveShadow
        >
          <primitive object={wood} attach="material" />
        </RoundedBox>
        <BackboxLcd score={score} balls={balls} />
        {/* Lid, hinged at the top and standing open. */}
        <group position={[-0.015, 0.175, 0]} rotation={[0, 0, 0.55]}>
          <RoundedBox
            args={[0.02, 0.3, outerW * 0.86]}
            radius={0.008}
            smoothness={2}
            position={[0, 0.15, 0]}
            castShadow
          >
            <primitive object={wood} attach="material" />
          </RoundedBox>
        </group>
      </group>
      </>
      )}
    </group>
  );
}

useGLTF.preload("/models/pinball/bumper.glb");
useGLTF.preload("/models/pinball/flipper.glb");
useGLTF.preload("/models/pinball/post.glb");
useGLTF.preload("/models/pinball/slingshot.glb");
useGLTF.preload("/models/pinball/lane_arm.glb");
useGLTF.preload("/models/pinball/lane_arm_right.glb");

function BackglassScreen({ score, balls }: { score: number; balls: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [resizeTick, setResizeTick] = useState(0);
  useEffect(() => {
    const on = () => setResizeTick((n) => n + 1);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    ctx.scale(w / LCD_WIDTH, h / LCD_HEIGHT);
    drawPinballLcd(ctx, score, balls);
    ctx.restore();
  }, [score, balls, resizeTick]);
  return <canvas ref={ref} className="h-full w-full" aria-hidden="true" />;
}

/** A phone looks straight down the playfield: long axis up, flippers at the bottom. */
function TableCamera({ mobile }: { mobile: boolean }) {
  const camera = useThree(({ camera }) => camera);
  const { width, height } = useThree(({ size }) => size);
  useLayoutEffect(() => {
    if (!mobile || !width || !height) return;
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = width / height;
    const fov = (cam.fov * Math.PI) / 180;
    const visible = Math.max(1.16, 0.58 / aspect);
    const distance = visible / (2 * Math.tan(fov / 2));
    cam.position.set(0, PLAY.y + distance, 0);
    cam.up.set(-1, 0, 0);
    cam.lookAt(0, PLAY.y, 0);
    cam.updateProjectionMatrix();
  }, [mobile, camera, width, height]);
  return null;
}

/** A thumb key that presses the same keyboard code the table already listens for. */
function ThumbKey({ code, label, children }: { code: string; label: string; children: React.ReactNode }) {
  const send = (type: "keydown" | "keyup") =>
    window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        send("keydown");
      }}
      onPointerUp={() => send("keyup")}
      onPointerCancel={() => send("keyup")}
      onLostPointerCapture={() => send("keyup")}
      onContextMenu={(event) => event.preventDefault()}
      className="pointer-events-auto flex h-16 w-16 touch-none select-none items-center justify-center rounded-full border border-[#c9973f]/45 bg-black/55 text-[#f0e6cf] backdrop-blur-[2px] [@media(pointer:coarse)]:backdrop-blur-none active:border-[#c9973f] active:bg-black/75"
    >
      {children}
    </button>
  );
}

/** Project the result panel onto the same plane as the printed playfield. */
function PinballResult({ score, replay, portal, mobile }: {
  score: number;
  replay: () => void;
  portal: RefObject<HTMLDivElement>;
  mobile: boolean;
}) {
  const height = useThree(({ size }) => size.height);
  // The top-down camera needs only screen-space scale. Use perspective on desktop.
  return (
    <Html
      transform={!mobile}
      center={mobile}
      position={[0, PLAY.y + .0082, 0]}
      rotation={[-Math.PI / 2, 0, Math.PI / 2]}
      distanceFactor={mobile ? height / 1000 : .4}
      pointerEvents="none"
      portal={portal}
      wrapperClass="pointer-events-none"
      style={{ width: PLAY.w * 1000, height: PLAY.l * 1000 }}
      className="overflow-hidden"
    >
      <section
        aria-label="Game over"
        className="flex size-full flex-col items-center justify-center border-[4px] border-[#e5878b]/65 bg-[#16070c]/65 px-10 text-center motion-safe:animate-[pinball-panel-rise_1200ms_cubic-bezier(0.22,1,0.36,1)_both]"
      >
        <div className="relative size-[430px] shrink-0 select-none motion-safe:animate-[line-rise_680ms_cubic-bezier(0.2,0.8,0.2,1)_both]">
          <img
            src={resultPortraitUrl}
            alt=""
            draggable={false}
            className="size-full object-contain drop-shadow-[0_12px_22px_#400b18cc]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 motion-safe:animate-[pinball-eye-blink_1s_steps(1,end)_infinite]"
          >
            <span className="pinball-result-eye left-[42.35%] top-[36.45%]" />
            <span className="pinball-result-eye left-[59.85%] top-[37.04%]" />
          </div>
        </div>
        <div role="status" className="mt-5 font-display text-[#fff3e9] [text-shadow:0_3px_8px_#21040a] motion-safe:animate-[line-rise_420ms_ease-out_220ms_both]">
          <h2 className="pinball-result-title text-[34px] leading-tight tracking-[0.075em] text-[#ff858b]">YOU ARE THE LOSER</h2>
          <p className="mt-3 text-[88px] font-black leading-none tabular-nums">
            {score.toLocaleString()}
            <span className="ml-3 text-[25px] uppercase tracking-[0.14em] text-[#ffe0d7]">points</span>
          </p>
        </div>
        <button
          type="button"
          onClick={replay}
          className="pointer-events-auto mt-10 inline-flex min-h-[116px] items-center justify-center gap-4 rounded-full bg-[#9f252c] px-10 font-display text-[36px] font-bold text-[#fff3ee] shadow-[0_7px_0_#58121e,0_12px_24px_#18090eb3] transition-colors hover:bg-[#b92e36] focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-[#fff3ee] active:bg-[#801d25] motion-safe:animate-[line-rise_360ms_ease-out_300ms_both]"
        >
          <svg viewBox="0 0 24 24" className="h-9 w-9 fill-current" aria-hidden="true">
            <path d="M8 5.5v13l11-6.5-11-6.5Z" />
          </svg>
          Play Again
        </button>
      </section>
    </Html>
  );
}

/** Kept mounted once opened, so the physics world is never torn down mid-frame. */
export function PinballTable({ onExit, onReady, loadingId, active = true }: {
  onExit: () => void;
  onReady?: () => void;
  loadingId?: number;
  active?: boolean;
}) {
  const [physicsReady, setPhysicsReady] = useState(false);
  const markPhysicsReady = useCallback(() => setPhysicsReady(true), []);
  const [score, setScore] = useState(0);
  const [charge, setCharge] = useState(0);
  const [balls, setBalls] = useState(BALLS_PER_RUN);
  const [over, setOver] = useState(false);
  const [round, setRound] = useState(0);
  const best = useRef(0);
  const resultLayer = useRef<HTMLDivElement>(null!);
  /** Phones get the bare playfield and a flat backglass instead of the cabinet. */
  const [coarse] = useState(() => typeof window !== "undefined"
    && window.matchMedia("(pointer: coarse)").matches);

  /** A ball down the drain costs one of the five. The fifth ends the run. */
  const loseBall = useCallback(() => {
    setBalls((left) => {
      const next = Math.max(0, left - 1);
      if (next === 0) setOver(true);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __pinballLoseBall?: () => void }).__pinballLoseBall = loseBall;
  }, [loseBall]);

  useEffect(() => {
    const portrait = new Image();
    portrait.src = resultPortraitUrl;
  }, []);

  const replay = useCallback(() => {
    setScore(0);
    setCharge(0);
    setBalls(BALLS_PER_RUN);
    setOver(false);
    setRound((n) => n + 1);
  }, []);

  useEffect(() => {
    const v = Number(window.localStorage.getItem("imarket:pinball:best") || 0);
    if (v > 0) best.current = v;
  }, []);

  useEffect(() => {
    if (score > best.current) {
      best.current = score;
      window.localStorage.setItem("imarket:pinball:best", String(score));
    }
  }, [score]);

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#24180f]">
      <div className="absolute inset-0 flex flex-col">
      {coarse && (
        <div className="relative h-[14dvh] w-full shrink-0">
          <BackglassScreen score={score} balls={balls} />
        </div>
      )}
      <div className="relative min-h-0 flex-1">
      <Canvas
        style={{ pointerEvents: over ? "none" : undefined }}
        shadows={coarse ? false : "percentage"}
        frameloop={active ? "always" : "never"}
        dpr={coarse ? [1, 1.25] : [1, 2]}
        camera={{ position: [1.42, 2.72, 0], fov: 40, near: 0.02, far: 40 }}
        gl={{ antialias: !coarse, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
        onCreated={({ camera }) => camera.lookAt(0, PLAY.y + 0.02, 0)}
      >
        <color attach="background" args={["#24180f"]} />
        <fog attach="fog" args={["#24180f", 7, 24]} />

        <ambientLight intensity={0.28} />
        <spotLight
          position={[0.35, 2.2, 0.1]}
          angle={0.7}
          penumbra={0.8}
          intensity={18}
          distance={4}
          decay={2}
          color="#fff2dc"
          castShadow={false}
          target-position={[0, PLAY.y, 0]}
        />
        <spotLight
          position={[-0.25, 1.6, 0]}
          angle={0.85}
          penumbra={0.9}
          intensity={7}
          distance={3}
          decay={2}
          color="#fff2dc"
          target-position={[-0.3, PLAY.y, M(0)]}
        />
        <directionalLight position={[1.2, 2.4, 1.2]} intensity={0.8} color="#ffe9c8" castShadow />

        <ReadySignal key={loadingId} enabled={physicsReady} onReady={onReady} />
        <TableCamera mobile={coarse} />
        <Cabinet score={score} balls={balls} mobile={coarse} />
        <Pinball
          key={round}
          onScore={setScore}
          onCharge={setCharge}
          active={active && loadingId === undefined}
          onPhysicsReady={markPhysicsReady}
          locked={over}
          onBallLost={loseBall}
        />
        {over && <PinballResult score={score} replay={replay} portal={resultLayer} mobile={coarse} />}

        {!coarse && <BlurredBarFloor />}
      </Canvas>

      <div ref={resultLayer} className="pointer-events-none absolute inset-0 z-[9]" />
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

      {coarse && !over && (
        <>
          <div className="pointer-events-none absolute inset-x-4 bottom-28 flex items-end justify-between">
            <ThumbKey code="ArrowLeft" label="Left flipper">
              <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6">
                <path d="M15 4 7 12l8 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </ThumbKey>
            <ThumbKey code="ArrowRight" label="Right flipper">
              <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6">
                <path d="M9 4l8 8-8 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </ThumbKey>
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] flex justify-center">
            <ThumbKey code="Space" label="Shoot">
              <span className="font-display text-[12px] uppercase tracking-[0.2em]">Shoot</span>
            </ThumbKey>
          </div>
        </>
      )}

      <div className="sr-only">Score {score}. Balls remaining {balls}.</div>
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-end p-4 sm:p-6">
        <div className="mx-auto mb-24 w-40">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-amber-300 transition-[width] duration-75"
              style={{ width: `${Math.round(charge * 100)}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
