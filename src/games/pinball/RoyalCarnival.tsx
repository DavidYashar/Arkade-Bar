import { RoundedBox } from "@react-three/drei";
import { useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { BackSide, BufferGeometry, DoubleSide, Float32BufferAttribute, MathUtils, Plane, RepeatWrapping, Shape, Vector3, type Group, type Mesh, type MeshStandardMaterial } from "three";
import { FIELD } from "./playfield";
import clownArtUrl from "./clown-playfield.png";
import bloodDeckUrl from "./blood-deck-portrait.png";
import { makeBrickTextures } from "../brickblitz/brick-skins";
import { racketState } from "./racketState";
import { boosterState } from "./boosterState";
import { gateState } from "./gateState";
import { BLUE_PLATE, ROYAL_ARCHES, ROYAL_GATE, ROYAL_FLIPPER_MOUNTS, ROYAL_FRAME_WIDTH, ROYAL_LEFT, ROYAL_MOUTH, ROYAL_RIGHT, ROYAL_SEAT_LIFT, ROYAL_SIDE_PATHS, SHOOTER_DIVIDER_Z, ROYAL_TARGET_X, ROYAL_TARGETS, ROYAL_TUNNEL, royalRailZ } from "./royalLayout";

const BED = .858;
/** How far up-lane of the spring the return hole sits. */
const HOLE_BACK = .078;
const HALF_FRAME = ROYAL_FRAME_WIDTH / 2;
export const ROYAL_BLACK_METAL = { color: "#24272c", metalness: .76, roughness: .34 };
const BLACK_METAL_EDGE = { ...ROYAL_BLACK_METAL, color: "#353941", roughness: .28 };
const GLOSS_BLACK_RAIL = {
  color: "#17191d",
  metalness: .62,
  roughness: .2,
  clearcoat: .85,
  clearcoatRoughness: .14,
};
const FOLDED_ANGLE = Math.PI / 2 - .17;
/*
 * The exchange, in the order it has to read:
 *   0.0 – 0.7  the machine reacts: the cue light pulses over the table
 *   0.7 – 2.0  the four wooden lids swing up
 *   2.0 – 3.1  the base sheet lowers into the open well
 *   3.1 – 4.2  the folded upgrade deck rises through the open frame
 *   4.2 – 5.3  the two leaves unfold, the furniture riding them
 *   5.3 – 5.7  the lids close and the deck seats
 */
/** The opened frame's own half extents, so the well matches the hole exactly. */
const rimHalfWidth = FIELD.width * .35 / .54;
const rimHalfLength = FIELD.length * .62 / 1.08;
const CUE_END = .7;
const RIM_OPEN_AT = .7;
const RIM_OPENED_AT = 2.0;
/** The old sheet is fully down and out of sight before the new deck is allowed up. */
const SHEET_GONE_AT = 2.8;
const RISE_START = 3.4;
const RAISED_AT = 4.5;
const UNFOLDED_AT = 5.4;
const RIM_CLOSED_AT = 5.4;
const SEATED_AT = 5.8;

export function PlayfieldExchange({ children, leftDeck, rightDeck, running, seated, active, progress, onFinish }: {
  children: ReactNode;
  /** The furniture already printed on each leaf, in world coordinates. */
  leftDeck: ReactNode;
  rightDeck: ReactNode;
  running: boolean;
  seated: boolean;
  active: boolean;
  progress: RefObject<number>;
  onFinish: () => void;
}) {
  const original = useRef<Group>(null);
  const rising = useRef<Group>(null);
  const cueLight = useRef<{ intensity: number } | null>(null);
  const leftPanel = useRef<Group>(null);
  const rightPanel = useRef<Group>(null);
  useFrame((_, delta) => {
    if (!running) {
      progress.current = 0;
      return;
    }
    if (!active || progress.current >= SEATED_AT) return;
    progress.current = Math.min(SEATED_AT, progress.current + Math.min(delta, .05));
    const t = progress.current;
    // The old deck darkens as it sinks, rather than being covered in one frame.
    // The event beat: the machine answers the score before anything mechanical moves.
    if (cueLight.current) {
      const cue = t < CUE_END ? (1 - t / CUE_END) * (0.55 + 0.45 * Math.cos(t * 28)) : 0;
      cueLight.current.intensity = Math.max(0, cue) * 3.2;
    }
    // Down and gone: the whole sheet, and every object printed on it, drops out of the
    // frame. No cover sheet, no mask — it simply leaves.
    if (original.current) original.current.position.y = -.26 * MathUtils.smoothstep(t, RIM_OPENED_AT - .1, SHEET_GONE_AT);
    if (rising.current) {
      rising.current.visible = t >= RISE_START;      // nothing appears until the old sheet is gone
      rising.current.position.y = -.56 + .73 * MathUtils.smoothstep(t, RISE_START, RAISED_AT)
        - (.17 - ROYAL_SEAT_LIFT) * MathUtils.smoothstep(t, RIM_CLOSED_AT, SEATED_AT);
    }
    const open = MathUtils.smoothstep(t, RAISED_AT + .06, UNFOLDED_AT);
    if (leftPanel.current) leftPanel.current.rotation.x = -FOLDED_ANGLE * (1 - open);
    if (rightPanel.current) rightPanel.current.rotation.x = FOLDED_ANGLE * (1 - open);

    if (t >= SEATED_AT) {
      original.current?.position.set(0, 0, 0);
      onFinish();
    }
  }, -1);
  return (
    <>
      <group ref={original} position={[0, seated ? ROYAL_SEAT_LIFT : 0, 0]}>{children}</group>
      {running && <pointLight ref={cueLight} position={[FIELD.centerX, BED + .55, FIELD.centerZ]} intensity={0} distance={2.2} color="#ffb454" />}
      {/* What the opened frame shows: a dark volume the size of the playfield, its top
          flush with the deck. The base sheet drops into it and is gone, and the upgrade
          climbs back out of it. It is no deeper than the cabinet, so it stays inside the
          table — nothing hangs below or around the cabinet. */}
      {running && (
        <mesh position={[FIELD.centerX, BED - .131, FIELD.centerZ]}>
          <boxGeometry args={[FIELD.length, .26, FIELD.width]} />
          <meshBasicMaterial color="#040507" toneMapped={false} />
        </mesh>
      )}
      {running && <group ref={rising} visible={false} position={[0, -.26, 0]}>
        {/* Each leaf carries its own panel and its own furniture, so the fold is rigid:
            nothing is switched on part way through, because nothing is left outside. */}
        <group ref={leftPanel} position={[0, BED, FIELD.centerZ]} rotation={[-FOLDED_ANGLE, 0, 0]}>
          <RoyalHalf half={1} hitTargets={[]} />
          <group position={[0, -BED, -FIELD.centerZ]}>{leftDeck}</group>
        </group>
        <group ref={rightPanel} position={[0, BED, FIELD.centerZ]} rotation={[FOLDED_ANGLE, 0, 0]}>
          <RoyalHalf half={-1} hitTargets={[]} />
          <group position={[0, -BED, -FIELD.centerZ]}>{rightDeck}</group>
        </group>
        <mesh position={[FIELD.centerX, BED - .023, FIELD.centerZ]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[.013, .013, FIELD.length, 12]} />
          <meshStandardMaterial {...BLACK_METAL_EDGE} />
        </mesh>
      </group>}
    </>
  );
}

export function cabinetOpening(t: number) {
  return MathUtils.smoothstep(t, RIM_OPEN_AT, RIM_OPENED_AT)
    - MathUtils.smoothstep(t, RIM_CLOSED_AT, SEATED_AT);
}

export function CabinetRim({ material, progress, running }: {
  material: import("three").Material;
  progress: RefObject<number>;
  running: boolean;
}) {
  const left = useRef<Group>(null);
  const right = useRef<Group>(null);
  const head = useRef<Group>(null);
  const foot = useRef<Group>(null);
  const outerHalfWidth = FIELD.width * .35 / .54;
  const outerHalfLength = FIELD.length * .62 / 1.08;
  const sideWidth = outerHalfWidth - FIELD.width / 2;
  const endWidth = outerHalfLength - FIELD.length / 2;
  const thickness = .055;

  useFrame(() => {
    const t = running ? progress.current : 0;
    const angle = MathUtils.degToRad(102) * cabinetOpening(t);
    if (left.current) left.current.rotation.x = angle;
    if (right.current) right.current.rotation.x = -angle;
    if (head.current) head.current.rotation.z = angle;
    if (foot.current) foot.current.rotation.z = -angle;
  });

  return (
    <group position={[FIELD.centerX, BED - thickness - .0005, FIELD.centerZ]}>
      {[-1, 1].map((side) => (
        <group key={side} ref={side === 1 ? left : right} position={[0, 0, side * outerHalfWidth]}>
          <mesh material={material} position={[0, thickness / 2, -side * sideWidth / 2]} castShadow receiveShadow>
            <boxGeometry args={[FIELD.length - .003, thickness, sideWidth]} />
          </mesh>
        </group>
      ))}
      {[-1, 1].map((side) => (
        <group key={side} ref={side === 1 ? foot : head} position={[side * outerHalfLength, 0, 0]}>
          <mesh material={material} position={[-side * endWidth / 2, thickness / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[endWidth - .003, thickness, outerHalfWidth * 2]} />
          </mesh>
        </group>
      ))}

    </group>
  );
}

/** The cover sheets ride above the outer wall, whose top sits 44.5 mm over the deck. */
const COVER_TOP = .050;
const COVER_DEPTH = .012;

/** The wedge outside a royal rail, capped with a sheet that clears the outer wall. */
function PocketCovers({ side }: { side: 1 | -1 }) {
  const shape = useMemo(() => {
    const outer = side === 1 ? ROYAL_LEFT : ROYAL_RIGHT;
    const narrow = side === 1 ? FIELD.left : FIELD.right;
    const [, shoulder, corner] = ROYAL_SIDE_PATHS[side === 1 ? 0 : 1];
    const foot = FIELD.foot - .045;
    const outline: readonly (readonly [number, number])[] = [shoulder, corner, [foot, narrow], [foot, outer]];
    const built = new Shape();
    outline.forEach(([x, z], i) => {
      const y = FIELD.centerZ - z;
      if (i === 0) built.moveTo(x, y);
      else built.lineTo(x, y);
    });
    built.closePath();
    return built;
  }, [side]);

  return (
    <mesh position={[0, COVER_TOP - COVER_DEPTH, 0]} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
      <extrudeGeometry args={[shape, { depth: COVER_DEPTH, bevelEnabled: false }]} />
      <meshPhysicalMaterial {...GLOSS_BLACK_RAIL} />
    </mesh>
  );
}

function RoyalPanel({ side, folding = false }: { side: 1 | -1; folding?: boolean }) {
  const center = FIELD.centerZ;
  const outer = (side === 1 ? ROYAL_LEFT : ROYAL_RIGHT) - center;
  const base = (side === 1 ? FIELD.left : FIELD.right) - center;
  const inner = folding ? 0 : base;
  const index = side === 1 ? 0 : 1;
  const path = ROYAL_SIDE_PATHS[index];
  const { outer: [mountX, mountZ], join: [joinX, joinZ], pivot: [pivotX, pivotZ] } = ROYAL_FLIPPER_MOUNTS[index]!;
  const rails = (() => {
    const perimeter = path.slice(1).map(([x1, z1], i) => ({
      start: path[i]!,
      end: [x1, z1] as const,
      y: .022,
      height: .048,
      rim: true,
    }));
    // The left taper is broken by the launch mouth, same as its collider.
    if (side === 1 && perimeter[1]) {
      const mouth = ROYAL_MOUTH;
      const piece = perimeter[1];
      perimeter.splice(
        1,
        1,
        { ...piece, start: [mouth.x1, royalRailZ(mouth.x1)] as const },
      );
    }
    return [
      ...perimeter,
      { start: [mountX, mountZ] as const, end: [joinX, joinZ] as const, y: .061, height: .018, rim: false },
      { start: [joinX, joinZ] as const, end: [pivotX, pivotZ] as const, y: .0345, height: .071, rim: false },
    ];
  })();

  return (
    <>
      <RoundedBox args={[FIELD.length, .085, .052]} radius={.009} smoothness={3}
        position={[FIELD.centerX, .002, outer + side * .012]} castShadow receiveShadow>
        <meshPhysicalMaterial {...GLOSS_BLACK_RAIL} />
      </RoundedBox>
      <mesh position={[FIELD.centerX, folding ? -.0205 : -.018, (inner + outer) / 2]} receiveShadow>
        <boxGeometry args={[FIELD.length, .036, Math.abs(outer - inner)]} />
        <meshStandardMaterial {...ROYAL_BLACK_METAL} />
      </mesh>
      {rails.map(({ start: [x0, z0], end: [x1, z1], y, height }, i) => {
        const perimeter = i < path.length - 1;
        return (
          <RoundedBox key={x1 + ":" + z1}
            args={[Math.hypot(x1 - x0, z1 - z0), height, .018]}
            radius={perimeter ? .004 : .001} smoothness={3}
            position={[(x0 + x1) / 2, y, (z0 + z1) / 2 - center]}
            rotation={[0, Math.atan2(z0 - z1, x1 - x0), 0]}>
            {perimeter ? <meshPhysicalMaterial {...GLOSS_BLACK_RAIL} /> : <meshStandardMaterial {...BLACK_METAL_EDGE} />}
          </RoundedBox>
        );
      })}
      <mesh position={[mountX, .031, mountZ - center]}>
        <boxGeometry args={[.022, .076, .019]} />
        <meshStandardMaterial {...BLACK_METAL_EDGE} />
      </mesh>
      <RoundedBox args={[.047, .08, HALF_FRAME]} radius={.008} smoothness={3}
        position={[FIELD.foot - .0235, .005, side * HALF_FRAME / 2]}>
        <meshPhysicalMaterial {...GLOSS_BLACK_RAIL} />
      </RoundedBox>
      <RoundedBox args={[.016, .045, HALF_FRAME]} radius={.004} smoothness={3}
        position={[FIELD.head + .008, .022, side * HALF_FRAME / 2]}>
        <meshPhysicalMaterial {...GLOSS_BLACK_RAIL} />
      </RoundedBox>
    </>
  );
}

/**
 * The launch lane down the left edge: an open channel on the deck with the pull string
 * lying in it and the spring at the foot, where the ball waits to be fired.
 */
function EdgeTunnel() {
  const center = FIELD.centerZ;
  const { seat, x0, centre, width } = ROYAL_TUNNEL;
  const spanX = seat - x0;
  const midX = (x0 + seat) / 2;
  const z = centre - center;
  // The lane's own wall: the width of the base table's shooter-lane divider, 12 mm,
  // at the height of the outer rail, cut back at the mouth and run down to the front rail.
  const wallFrom = ROYAL_MOUTH.x1;
  const wallTo = FIELD.foot - .047;
  const wallMid = (wallFrom + wallTo) / 2;
  const wallZ = z - width / 2 - .006;
  // Where each piece ends in depth, so the filler can bridge them.
  const railHeadZ = royalRailZ(ROYAL_MOUTH.x1) - .012 + .009 - center;
  const wallHeadZ = wallZ - .006;
  // The shoulder between the perimeter rail and the lane wall, capped the same way the
  // right-hand pocket is.
  const shoulder = useMemo(() => {
    const railFace = (x: number) => royalRailZ(x) - .012 + .009;
    const outline: [number, number][] = [
      [ROYAL_MOUTH.x1, railFace(ROYAL_MOUTH.x1)],
      [.23, railFace(.23)],
      [wallTo, railFace(.23)],
      [wallTo, wallHeadZ + center],
      [ROYAL_MOUTH.x1, wallHeadZ + center],
    ];
    const shape = new Shape();
    outline.forEach(([x, z], i) => {
      const y = FIELD.centerZ - z;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    shape.closePath();
    return shape;
  }, [wallTo, wallHeadZ, center]);
  return (
    <group>
      {/* the channel floor, sunk a hair into the deck */}
      <mesh position={[midX, -.0015, z]} receiveShadow>
        <boxGeometry args={[spanX, .003, width]} />
        <meshStandardMaterial color="#050607" roughness={.62} metalness={.35} />
      </mesh>
      {/* the wall on the field side of the ball's path: 12 mm wide, the shooter-lane
          divider's width, at the height of the outer rail, down to the front rail */}
      <RoundedBox args={[wallTo - wallFrom, .048, .012]} radius={.002} smoothness={3}
        position={[wallMid, .022, wallZ]} castShadow receiveShadow>
        <meshPhysicalMaterial {...GLOSS_BLACK_RAIL} />
      </RoundedBox>
      {/* the fillet that fuses the rail's head to the wall's head: they stop on the same
          line but sit 15 mm apart in depth. Rounded to the rail's own 4 mm radius so the
          corner reads as one cast piece instead of two butted ends */}
      <RoundedBox
        args={[.026, .048, Math.abs(wallHeadZ - railHeadZ) + .010]}
        radius={.004}
        smoothness={4}
        position={[wallFrom - .004, .022, (railHeadZ + wallHeadZ) / 2]}
        castShadow
        receiveShadow
      >
        <meshPhysicalMaterial {...GLOSS_BLACK_RAIL} />
      </RoundedBox>
      {/* the shoulder sheet, the same cap the right-hand pocket wears */}
      <mesh position={[0, COVER_TOP - COVER_DEPTH, 0]} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <extrudeGeometry args={[shoulder, { depth: COVER_DEPTH, bevelEnabled: false }]} />
        <meshPhysicalMaterial {...GLOSS_BLACK_RAIL} />
      </mesh>
      {/* the return hole, up-lane of the spring so the ball rolls down into it. Its bore
          sits just proud of the channel floor and is pure black, so it reads as a hole
          rather than a disc lying on the deck */}
      <mesh position={[seat - HOLE_BACK, -.005, z]} receiveShadow>
        <cylinderGeometry args={[.020, .020, .012, 24]} />
        <meshBasicMaterial color="#000000" toneMapped={false} />
      </mesh>
      <mesh position={[seat - HOLE_BACK, .0005, z]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[.019, .024, 32]} />
        <meshStandardMaterial color="#8d949c" roughness={.3} metalness={.9} side={DoubleSide} />
      </mesh>
    </group>
  );
}
/** The piano hinge down the exact middle, where the two halves of the deck fold open. */
function DeckHinge({ half }: { half: 1 | -1 }) {
  const length = FIELD.length - .02;
  const knuckles = [-.44, -.30, -.16, -.02, .12, .26, .40];
  const glow = useRef<Group>(null);
  const head = useRef<Mesh>(null);

  // The neon runs the seam foot to head and back again, so the eye is drawn along it.
  useFrame(({ clock }) => {
    const swing = (Math.sin(clock.elapsedTime * 1.5) + 1) / 2;
    if (head.current) head.current.position.x = MathUtils.lerp(-length / 2, length / 2, swing);
  });

  return (
    <group position={[FIELD.centerX, 0, 0]}>
      {/* the seam between the leaves: each leaf carries half the seam and half the knuckles */}
      <mesh position={[0, -.0006, 0]} receiveShadow>
        <boxGeometry args={[length, .0032, .009]} />
        <meshStandardMaterial color="#07080a" roughness={.5} metalness={.45} />
      </mesh>
      {/* the pin itself, flush with the deck */}
      <mesh position={[0, .0009, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[.0016, .0016, length, 10]} />
        <meshStandardMaterial {...BLACK_METAL_EDGE} metalness={.94} roughness={.16} />
      </mesh>
      {/* knuckles, so it reads as a hinge and not a drawn line */}
      {knuckles.filter((_, i) => (i % 2 === 0) === (half === 1)).map((x) => (
        <mesh key={x} position={[x, .0009, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[.0046, .0046, .032, 14]} />
          <meshStandardMaterial {...BLACK_METAL_EDGE} metalness={.95} roughness={.14} />
        </mesh>
      ))}
      {/* the neon: a resting line down the seam, and a bright bead running it */}
      <group ref={glow}>
        <mesh position={[0, .0012, half * .0045]}>
          <boxGeometry args={[length, .0012, .0016]} />
          <meshBasicMaterial color="#2bff8a" toneMapped={false} transparent opacity={.45} />
        </mesh>
        <mesh ref={head} position={[0, .0014, half * .0045]}>
          <boxGeometry args={[.05, .0016, .0032]} />
          <meshBasicMaterial color="#7dffbe" toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

export function RoyalCarnival({ hitTargets = [] }: { hitTargets?: readonly number[] }) {
  return (
    <>
      <group position={[0, BED, FIELD.centerZ]}>
        <RoyalHalf half={1} hitTargets={hitTargets} />
        <RoyalHalf half={-1} hitTargets={hitTargets} />
      </group>
    </>
  );
}

/**
 * One leaf of the upgraded sheet. Everything printed on that half lives here, so the
 * fold carries it: there is nothing left to switch on once the panels open.
 *
 * half is +1 for the left leaf (+z) and -1 for the right. Coordinates inside a leaf
 * are deck-local: the leaf group already sits at the bed, on the centre line.
 */
export function RoyalHalf({ half, hitTargets }: { half: 1 | -1; hitTargets: readonly number[] }) {
  return (
    <>
      <RoyalPanel side={half} folding />
      {half === 1 ? <EdgeTunnel /> : <PocketCovers side={-1} />}
      {half === 1 ? <LaneGate /> : (
        /* The blue cover sits on the right leaf, its long edge on the rail face. */
        <BluePlate x={BLUE_PLATE.x} z={BLUE_PLATE.z} y={BLUE_PLATE.y} flip={0.94} />
      )}
      <DeckHinge half={half} />
      <BloodDeck half={half} />
      <PlayfieldFigure half={half} />
      <RoyalHardware hitTargets={hitTargets} half={half} local />
    </>
  );
}

/**
 * A swept arc whose tube thins away at both ends and swells in the middle, the way the
 * sample bumper reads: fat crown, narrow corners.
 */
function archGeometry(radius: number, arc: number, tube: number, taper: number) {
  const steps = 96;
  const radial = 18;
  const cap = .09;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    // Centred on +y, so the crown of the arch is the fat part.
    const th = Math.PI / 2 - arc / 2 + arc * t;
    const nx = Math.cos(th);
    const ny = Math.sin(th);
    const fat = 1 - taper * (Math.abs(t * 2 - 1) ** 2);
    // The last slice at each end closes to a point, so the corners are rounded shut
    // instead of showing the open end of the sweep.
    const end = Math.min(1, Math.min(t, 1 - t) / cap);
    const tall = tube * Math.sin((end * Math.PI) / 2);
    // Taper only across the arch, so the section keeps its height end to end and the
    // crown is simply wider than the corners.
    const wide = tall * fat;
    for (let j = 0; j < radial; j += 1) {
      const ph = (j / radial) * Math.PI * 2;
      // Square both terms up, so the body has flat inner and outer faces and a flat crown,
      // with the corners left round.
      const side = Math.sign(Math.cos(ph)) * Math.sqrt(Math.abs(Math.cos(ph)));
      const up = Math.sign(Math.sin(ph)) * Math.sqrt(Math.abs(Math.sin(ph)));
      const across = radius + wide * side;
      positions.push(nx * across, ny * across, tall * up);
    }
  }
  for (let i = 0; i < steps; i += 1) {
    for (let j = 0; j < radial; j += 1) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c = (i + 1) * radial + j;
      const d = (i + 1) * radial + ((j + 1) % radial);
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}




/** The arch bumpers are drawn at this multiple of their modelled size. */
const ARCH_SCALE = 1.5;

/** The outer frame's height, which the gate matches. */
const GATE_HEIGHT = .085;

/** A rounded triangle through three points, corners softened by quadratic arcs. */
type Pt = [number, number];

/** Centroid of a polygon. */
function centroidOf(pts: readonly Pt[]): Pt {
  const x = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const y = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return [x, y];
}

/** Pull every vertex toward the centroid, so the outline shrinks evenly. */
function shrink(pts: readonly Pt[], by: number): Pt[] {
  const [cx, cy] = centroidOf(pts);
  return pts.map(([x, y]) => {
    const dx = cx - x;
    const dy = cy - y;
    const len = Math.hypot(dx, dy) || 1;
    return [x + (dx / len) * by, y + (dy / len) * by] as Pt;
  });
}

/** A polygon with straight edges and rounded corners of a fixed radius. */
function roundedPolygon(pts: readonly Pt[], radius: number): Shape {
  const shape = new Shape();
  const n = pts.length;
  for (let i = 0; i < n; i += 1) {
    const p = pts[i]!;
    const prev = pts[(i - 1 + n) % n]!;
    const next = pts[(i + 1) % n]!;
    const inX = p[0] - prev[0];
    const inY = p[1] - prev[1];
    const inLen = Math.hypot(inX, inY) || 1;
    const outX = next[0] - p[0];
    const outY = next[1] - p[1];
    const outLen = Math.hypot(outX, outY) || 1;
    const enter: Pt = [p[0] - (inX / inLen) * radius, p[1] - (inY / inLen) * radius];
    const leave: Pt = [p[0] + (outX / outLen) * radius, p[1] + (outY / outLen) * radius];
    if (i === 0) shape.moveTo(enter[0], enter[1]);
    else shape.lineTo(enter[0], enter[1]);
    shape.quadraticCurveTo(p[0], p[1], leave[0], leave[1]);
  }
  shape.closePath();
  return shape;
}

/**
 * The light-blue moulded cover from the sample: a long rounded triangle, a raised bead
 * inside a flat margin, a recessed ribbed pan and five counterbored screw holes.
 */
function BluePlate({ x, z, y, flip }: { x: number; z: number; y: number; flip: number }) {
  // Modelled at twice the bells' height before the 0.5 scale, so it stands as tall
  // as they do on the deck.
  const TOP = .080;
  const PAN = .050;
  const BEAD = .028;
  const CORNER = .026;
  const base: Pt[] = BLUE_PLATE.points.map((p) => [p[0], p[1]] as Pt);
  const margin = shrink(base, .011);
  const beadOuter = shrink(base, .016);
  const beadInner = shrink(base, .023);
  const panOutline = shrink(base, .025);

  const geometry = useMemo(() => {
    const floor = roundedPolygon(panOutline, CORNER);
    const wallOuter = roundedPolygon(base, CORNER);
    wallOuter.holes.push(roundedPolygon(margin, CORNER));
    const beadOuterShape = roundedPolygon(beadOuter, CORNER);
    beadOuterShape.holes.push(roundedPolygon(beadInner, CORNER));
    return { floor, wallOuter, bead: beadOuterShape };
  }, []);

  // The glass bricks' recipe from Brick Blitz: a pale cast-glass map with a roughness
  // and bump pass, held translucent rather than refracting, with a faint inner glow.
  const glass = useMemo(() => {
    const textures = makeBrickTextures("glass", 256);
    for (const t of [textures.map, textures.roughnessMap, textures.bumpMap]) {
      t.wrapS = RepeatWrapping;
      t.wrapT = RepeatWrapping;
      t.repeat.set(2, 2);
      t.needsUpdate = true;
    }
    return textures;
  }, []);

  const plastic = () => (
    <meshStandardMaterial
      map={glass.map}
      roughnessMap={glass.roughnessMap}
      bumpMap={glass.bumpMap}
      bumpScale={.012}
      roughness={.06}
      metalness={0}
      transparent
      opacity={.34}
      emissive="#0d3540"
      emissiveIntensity={.14}
      envMapIntensity={1.2}
      side={DoubleSide}
    />
  );

  // Five ribs, fanned from a point near the right tip as in the sample. Each one is
  // walked out from the fan until it would leave the pan, so none of them overhangs.
  const fan: Pt = [0.030, 0.010];
  // Tested against the pan's own outline, so nothing runs out through the rim.
  const inside = (p: Pt, poly: readonly Pt[]) => {
    const sign = (a: Pt, b: Pt, c: Pt) => (a[0] - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (a[1] - c[1]);
    const d1 = sign(p, poly[0]!, poly[1]!);
    const d2 = sign(p, poly[1]!, poly[2]!);
    const d3 = sign(p, poly[2]!, poly[0]!);
    const neg = d1 < 0 || d2 < 0 || d3 < 0;
    const pos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(neg && pos);
  };
  const ribs = [-0.34, -0.16, 0.02, 0.20, 0.38].map((a) => {
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let reach = 0;
    for (let step = .01; step < .30; step += .01) {
      if (!inside([fan[0] + dx * step, fan[1] + dy * step], panOutline)) break;
      reach = step;
    }
    // Each rib starts clear of the hub: run to a point, they gathered into a spike.
    const near = Math.min(.055, reach * .5);
    const len = Math.max(.03, Math.min(.17, reach - near - .012));
    return { a, len, mid: near + len / 2 };
  });
  // Five counterbored holes: three around the margin, two in the pan.
  // Pulled in toward the middle so no collar breaks the silhouette.
  const holes: Pt[] = (
    [[-.014, .092], [-.118, -.006], [-.020, -.052], [.086, -.024], [.116, -.078]] as Pt[]
  ).map(([hx, hy]) => [hx * .8, hy * .8] as Pt);

  return (
    <group position={[x, y, z - FIELD.centerZ]} rotation={[0, flip + Math.PI / 2 + Math.PI / 9 + Math.PI / 18, 0]} scale={.5}>
      {/* floor of the pan */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <extrudeGeometry args={[geometry.floor, { depth: PAN, bevelEnabled: false, curveSegments: 10 }]} />
        {plastic()}
      </mesh>
      {/* the body around it: outer wall and the flat margin */}
      <mesh position={[0, PAN, 0]} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <extrudeGeometry args={[geometry.wallOuter, { depth: TOP - PAN, bevelEnabled: false, curveSegments: 10 }]} />
        {plastic()}
      </mesh>
      {/* the raised bead inside the margin */}
      <mesh position={[0, TOP - BEAD, 0]} rotation={[-Math.PI / 2, 0, 0]} castShadow>
        <extrudeGeometry args={[geometry.bead, { depth: BEAD, bevelEnabled: false, curveSegments: 10 }]} />
        {plastic()}
      </mesh>
      {/* ribs, fanned from the tip */}
      {ribs.map(({ a, len, mid }) => (
        <mesh
          key={a}
          position={[fan[0] + Math.cos(a) * mid, PAN + .0026, -(fan[1] + Math.sin(a) * mid)]}
          rotation={[0, -a, 0]}
          castShadow
        >
          <boxGeometry args={[len, .0052, .0045]} />
          {plastic()}
        </mesh>
      ))}
      {/* five counterbored screw holes */}
      {holes.map(([hx, hy]) => (
        <group key={hx + ":" + hy} position={[hx, PAN, -hy]}>
          <mesh position={[0, .002, 0]} castShadow>
            <cylinderGeometry args={[.0095, .0105, .004, 22]} />
            {plastic()}
          </mesh>
          <mesh position={[0, .0016, 0]}>
            <cylinderGeometry args={[.0052, .0052, .0048, 18]} />
            <meshStandardMaterial color="#16222b" roughness={.45} metalness={.4} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
/** The blood-red cloth the whole upgraded deck is laid on, under everything else. */
function BloodDeck({ half }: { half: 1 | -1 }) {
  const texture = useTexture(bloodDeckUrl);
  // The cloth is printed across both leaves, so each one shows only its own side of the
  // seam: a clip plane through the hinge keeps the two halves from crossing.
  const clip = useMemo(
    () => [new Plane(new Vector3(0, 0, half), -half * 0)],
    [half],
  );
  const map = useMemo(() => {
    const cloth = texture.clone();
    cloth.wrapS = RepeatWrapping;
    cloth.wrapT = RepeatWrapping;
    // The source is portrait, so it is turned a quarter to run along the table.
    cloth.center.set(.5, .5);
    cloth.rotation = Math.PI / 2;
    cloth.repeat.set(1, 1);
    cloth.needsUpdate = true;
    return cloth;
  }, [texture]);
  return (
    <mesh
      position={[(FIELD.head + FIELD.foot) / 2, .0022, FIELD.centerZ]}
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow
      renderOrder={-1}
    >
      <planeGeometry args={[FIELD.length, ROYAL_LEFT - ROYAL_RIGHT]} />
      {/* Unlit, so the lamps on the deck cannot wash the cloth out: what you see is
          exactly the artwork, held dark with its own colour multiply. */}
      <meshBasicMaterial map={map} color="#9a5a5a" toneMapped={false} clippingPlanes={clip} />
    </mesh>
  );
}

/**
 * The carnival figure, printed down the upgraded playfield: stood along the table's
 * length, big enough to fill it, and split down the middle by the hinge.
 */
function PlayfieldFigure({ half }: { half: 1 | -1 }) {
  const texture = useTexture(clownArtUrl);
  const clip = useMemo(() => [new Plane(new Vector3(0, 0, half), 0)], [half]);
  const map = useMemo(() => {
    const turned = texture.clone();
    turned.center.set(.5, .5);
    // The source is portrait, so turn it a quarter to run head-to-foot.
    turned.rotation = Math.PI / 2;
    turned.needsUpdate = true;
    return turned;
  }, [texture]);
  // Size and spot chosen so the boots land on the front rail: the plate is 1.05 m long
  // along the table and its lower edge sits at FIELD.foot - .047, the rail's inner face.
  const HEIGHT = 1.05;
  const WIDTH = HEIGHT * (1018 / 1536);
  const FEET = FIELD.foot - .047;
  return (
    <mesh position={[FEET - HEIGHT / 2, .0028, FIELD.centerZ - .03]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[HEIGHT, WIDTH]} />
      <meshBasicMaterial map={map} transparent toneMapped={false} depthWrite={false} clippingPlanes={clip} />
    </mesh>
  );
}

/** The one-way flap at the lane mouth: hinged along its top edge, swings out of the way. */
function LaneGate() {
  const flap = useRef<Group>(null);
  useFrame(() => {
    if (flap.current) flap.current.rotation.z = gateState.open * (Math.PI / 2.2);
  });
  const mid = (ROYAL_GATE.z0 + ROYAL_GATE.z1) / 2;
  const half = (ROYAL_GATE.z1 - ROYAL_GATE.z0) / 2;
  return (
    // This parent group sits at x 0, so the gate's x is already a world coordinate.
    // The flap is the frame's own height, so it reads as part of the cabinet.
    <group position={[ROYAL_GATE.x, GATE_HEIGHT, mid - FIELD.centerZ]}>
      <group ref={flap}>
        <mesh position={[0, -GATE_HEIGHT / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[.008, GATE_HEIGHT, half * 2]} />
          <meshPhysicalMaterial {...GLOSS_BLACK_RAIL} side={DoubleSide} />
        </mesh>
      </group>
      {/* the hinge barrel the flap swings on */}
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[.0035, .0035, half * 2, 14]} />
        <meshStandardMaterial color="#7f8894" roughness={.3} metalness={.9} />
      </mesh>
    </group>
  );
}

/** The arch bumper: a red rubber arc on its blue plinth, curve turned to the middle. */
function ArchBumper({ index, x, z, aim }: { index: number; x: number; z: number; aim: number }) {
  const center = FIELD.centerZ;
  const RADIUS = .095;
  const ARC = 2;
  const glow = useRef<MeshStandardMaterial>(null);
  // A soft ember while the plate is throwing a ball up to its corner.
  useFrame(() => {
    const material = glow.current;
    if (!material) return;
    const since = (performance.now() - (boosterState.hit[index] ?? 0)) / 1000;
    const level = since < .35 ? 1 - since / .35 : 0;
    material.emissive.setRGB(level * .9, level * .22, level * .12);
  });
  const plinth = useMemo(() => archGeometry(RADIUS, ARC, .016, .6), []);
  const rubber = useMemo(() => archGeometry(RADIUS, ARC, .0145, .62), []);
  return (
    <group position={[x - FIELD.head, 0, z - center]} rotation={[0, aim, 0]} scale={ARCH_SCALE}>
      {/* the plinth, a touch wider and fatter at the crown so it shows as a rim */}
      <mesh geometry={plinth} position={[0, .013, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 1, .72]} castShadow receiveShadow>
        <meshStandardMaterial color="#2f8fb8" roughness={.62} metalness={.85} />
      </mesh>
      {/* the red rubber riding on it */}
      <mesh geometry={rubber} position={[0, .022, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <meshStandardMaterial ref={glow} color="#a81a1c" roughness={.58} metalness={.88} />
      </mesh>
    </group>
  );
}

/** A round racket face with a stub handle and strung bed, sized just over the ball. */
function Racket({ index, x, z, flip }: { index: number; x: number; z: number; flip: number }) {
  const HEAD = .026;
  const offsets = [-.016, -.008, 0, .008, .016];
  const group = useRef<Group>(null);

  // The far racket tips up like a hatch while the ball is on its way through.
  useFrame(() => {
    const node = group.current;
    if (!node) return;
    const from = racketState.from;
    const open = from === null || from === index
      ? 0
      : MathUtils.clamp(
        (performance.now() - racketState.since) / 1000 - racketState.sink,
        0,
        racketState.hatch,
      ) / racketState.hatch;
    node.rotation.x = -open * (Math.PI / 2);
  });

  return (
    <group ref={group} position={[x - FIELD.head, .006, z - FIELD.centerZ]} rotation={[0, flip, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <torusGeometry args={[HEAD, .0032, 10, 44]} />
        <meshStandardMaterial color="#d9d3c5" roughness={.34} metalness={.22} />
      </mesh>
      {/* the strings, cut to the circle so they stop at the frame */}
      {offsets.map((o) => {
        const span = 2 * Math.sqrt(HEAD * HEAD - o * o);
        return (
          <group key={o}>
            <mesh position={[o, .0004, 0]}>
              <boxGeometry args={[.0016, .0016, span]} />
              <meshStandardMaterial color="#e8e4d8" roughness={.6} />
            </mesh>
            <mesh position={[0, .0004, o]}>
              <boxGeometry args={[span, .0016, .0016]} />
              <meshStandardMaterial color="#e8e4d8" roughness={.6} />
            </mesh>
          </group>
        );
      })}
      {/* the handle, running down-table away from the head */}
      <mesh position={[HEAD + .014, 0, 0]} castShadow receiveShadow>
        <boxGeometry args={[.028, .006, .010]} />
        <meshStandardMaterial color="#3a2a20" roughness={.55} metalness={.15} />
      </mesh>
    </group>
  );
}

function RoyalHardware({ hitTargets, half, local = false }: { hitTargets: readonly number[]; half: 1 | -1; local?: boolean }) {
  const center = FIELD.centerZ;
  return (
    // Inside a leaf the bed and the centre line are already applied by the leaf group,
    // so the hardware must not apply them a second time. Applying the centre twice put
    // every one of these objects 30 mm off its own logic position.
    <group position={[FIELD.head, local ? 0 : BED, local ? 0 : center]}>
      {half === 1 && [.027, .044, .061].map((radius) => (
        <mesh key={radius} position={[.115, .002, ROYAL_LEFT - center - .095]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[radius, radius + .0025, 48]} />
          <meshBasicMaterial color={hitTargets.length === 3 ? "#65ffbb" : "#ce8954"} />
        </mesh>
      ))}
      {/* The two rackets: centre of each side, just behind the red bells. */}
      {half === 1 && <Racket index={0} x={-.16} z={FIELD.centerZ + .345} flip={Math.PI} />}
      {half === -1 && <Racket index={1} x={-.16} z={FIELD.centerZ - .405} flip={Math.PI} />}
      {ROYAL_TARGETS.map((z, index) => {
        if ((z >= FIELD.centerZ ? 1 : -1) !== half) return null;
        const lit = hitTargets.includes(index);
        return (
          <group key={z} position={[ROYAL_TARGET_X - FIELD.head, 0, z - center]}>
            {/* the mount it stands on */}
            <RoundedBox args={[.026, .010, .060]} radius={.003} smoothness={3} position={[0, .005, 0]} castShadow receiveShadow>
              <meshStandardMaterial color="#2b2e33" roughness={.42} metalness={.85} />
            </RoundedBox>
            {/* the amber body, lit green once it has taken a ball */}
            <RoundedBox args={[.018, .034, .050]} radius={.005} smoothness={4} position={[0, .026, 0]} castShadow receiveShadow>
              <meshStandardMaterial
                color={lit ? "#8ef0bd" : "#f8b55a"}
                emissive={lit ? "#35ed94" : "#dd4916"}
                emissiveIntensity={lit ? .9 : .55}
                roughness={.34}
                metalness={.35}
              />
            </RoundedBox>
            {/* the steel cap on top */}
            <mesh position={[0, .0446, 0]} castShadow>
              <cylinderGeometry args={[.0055, .0055, .004, 16]} />
              <meshStandardMaterial color="#b9c0c9" roughness={.28} metalness={.95} />
            </mesh>
            {/* the lit groove down its face */}
            <mesh position={[.0094, .026, 0]}>
              <boxGeometry args={[.0012, .020, .038]} />
              <meshBasicMaterial color={lit ? "#35ed94" : "#ffb347"} toneMapped={false} />
            </mesh>
          </group>
        );
      })}
      {ROYAL_ARCHES.map(({ x, z, aim }, index) => (
        index === (half === 1 ? 0 : 1) ? <ArchBumper key={z} index={index} x={x} z={z} aim={aim} /> : null
      ))}
    </group>
  );
}