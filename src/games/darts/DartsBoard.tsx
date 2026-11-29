import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { playPlace, playTap } from '@/lib/sfx';
import { BOARD_RADIUS_MM, CHARGE_SECONDS, RELEASE_MAX, RELEASE_MIN, releaseDart, type Shot } from './board';
import type { DartsState, Landed } from './useDarts';
import { paintChalkTall, type ChalkRow } from './chalk';

/** The board is a standard 451 mm one, drawn 1.5 times over so it reads across the room. */
export const BOARD_SCALE = 1.5;
const BOARD_Z = 6.4;

export const DARTS = {
  wallX: 6.86,
  boardY: 1.73,
  boardZ: BOARD_Z,
  radius: 0.2255 * BOARD_SCALE,
  oche: [6.86 - 0.06 - 2.37, 1.62, BOARD_Z] as [number, number, number],
};

const FACE_X = DARTS.wallX - 0.012;
const S = BOARD_SCALE / 1000;
const WORLD = (xMm: number, yMm: number): [number, number, number] => [
  FACE_X,
  DARTS.boardY + yMm * S,
  DARTS.boardZ + xMm * S,
];

const AIM_LIMIT = 205;
const DART_SCALE = 1.15;
const THROW_FROM: [number, number, number] = [DARTS.oche[0] + .5, DARTS.oche[1] - .04, DARTS.oche[2] + .02];
const NEEDLE = new THREE.Vector3(-1, 0, 0);
/** The middle of the board, for placing a control on it. */
const BOARD_CENTRE = new THREE.Vector3(FACE_X, DARTS.boardY, DARTS.boardZ);

/** Three darts already in the board when nobody is playing. */
const IDLE_DARTS: Array<{ x: number; y: number; twist: number }> = [
  { x: 2, y: 96, twist: 0.25 },
  { x: -58, y: -34, twist: -0.35 },
  { x: 74, y: 22, twist: 0.5 },
];



function useChalkboard(rows: ChalkRow[], round: number, writing: number) {
  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 460;
    c.height = 700;
    return c;
  }, []);

  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [canvas]);

  useEffect(() => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    paintChalkTall(ctx, canvas.width, canvas.height, rows, round, writing);
    texture.needsUpdate = true;
  }, [canvas, round, rows, texture, writing]);

  return texture;
}

function useDartModel() {
  const gltf = useGLTF('/models/bar/dart.glb');
  return useMemo(() => gltf.scene.clone(true), [gltf.scene]);
}

function StuckDart({ x, y, twist = 0, duration }: { x: number; y: number; twist?: number; duration?: number }) {
  const dart = useDartModel();
  const group = useRef<THREE.Group>(null);
  const age = useRef(0);
  const target = useMemo(() => WORLD(x, y), [x, y]);
  const rotation = useMemo(() => {
    const direction = duration === undefined ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(
      target[0] - THROW_FROM[0],
      target[1] - THROW_FROM[1] - 4.9 * duration ** 2,
      target[2] - THROW_FROM[2],
    ).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(NEEDLE, direction);
    return q.multiply(new THREE.Quaternion().setFromAxisAngle(NEEDLE, twist));
  }, [duration, target, twist]);

  useFrame((_, delta) => {
    if (duration === undefined || !group.current || age.current >= .36) return;
    age.current = Math.min(.36, age.current + delta);
    const t = age.current;
    group.current.quaternion.copy(rotation);
    group.current.rotateY(Math.sin(t * 76) * (1 - t / .36) * .08);
  });

  return (
    <group ref={group} position={target} quaternion={rotation} scale={DART_SCALE}>
      <primitive object={dart} />
    </group>
  );
}

function FlyingDart({ shot, onImpact, onFinish }: { shot: Shot; onImpact: (shot: Shot) => void; onFinish: () => void }) {
  const dart = useDartModel();
  const group = useRef<THREE.Group>(null);
  const age = useRef(0);
  const impacted = useRef(false);
  const finished = useRef(false);
  const direction = useMemo(() => new THREE.Vector3(), []);
  const target = useMemo(() => WORLD(shot.x, shot.y), [shot.x, shot.y]);
  const rebounds = shot.bounce || Math.hypot(shot.x, shot.y) > BOARD_RADIUS_MM;

  useFrame((_, delta) => {
    const node = group.current;
    if (!node || finished.current) return;
    age.current += delta;
    const t = Math.min(1, age.current / shot.duration);
    const arc = 4.9 * shot.duration ** 2;
    node.position.set(
      THREE.MathUtils.lerp(THROW_FROM[0], target[0], t),
      THREE.MathUtils.lerp(THROW_FROM[1], target[1], t) + arc * t * (1 - t),
      THREE.MathUtils.lerp(THROW_FROM[2], target[2], t),
    );
    direction.set(target[0] - THROW_FROM[0], target[1] - THROW_FROM[1] + arc * (1 - 2 * t),
                  target[2] - THROW_FROM[2]).normalize();
    node.quaternion.setFromUnitVectors(NEEDLE, direction);
    if (t < 1) return;

    if (!impacted.current) {
      impacted.current = true;
      onImpact(shot);
      if (rebounds) playTap(.65);
      else playPlace(.5);
    }
    const fall = age.current - shot.duration;
    if (rebounds && fall < .38) {
      node.position.set(target[0] - 1.25 * fall, target[1] + .35 * fall - 4.9 * fall ** 2,
                        target[2] + .25 * fall);
      node.rotateZ(fall * 14);
      return;
    }
    finished.current = true;
    onFinish();
  });

  return (
    <group ref={group} position={THROW_FROM} scale={DART_SCALE}>
      <primitive object={dart} />
    </group>
  );
}
/** The dart in hand: only while a throw is actually being set up. */
function HandDart({
  charging,
  power,
  aim,
}: {
  charging: boolean;
  power: { current: number };
  aim: { current: { x: number; y: number } };
}) {
  const dart = useDartModel();
  const group = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const node = group.current;
    if (!node) return;
    const t = clock.elapsedTime;
    const tremble = charging ? power.current * 0.006 : 0;
    node.position.set(
      DARTS.oche[0] + 0.5 + Math.sin(t * 1.7) * 0.004 + Math.sin(t * 21) * tremble,
      DARTS.oche[1] - 0.04 + Math.cos(t * 1.3) * 0.004 + Math.cos(t * 19) * tremble,
      DARTS.oche[2] + 0.02 + Math.sin(t * 1.1) * 0.004,
    );
    // the point always looks at the target it will be thrown at
    const [tx, ty, tz] = WORLD(aim.current.x, aim.current.y);
    const dir = new THREE.Vector3(tx - node.position.x, ty - node.position.y, tz - node.position.z).normalize();
    node.quaternion.setFromUnitVectors(NEEDLE, dir);
  });

  return (
    <group ref={group} scale={DART_SCALE * 0.95}>
      <primitive object={dart} />
    </group>
  );
}

export function DartsBoard({
  state,
  onThrow,
  active,
  mobile = false,
}: {
  state: DartsState;
  onThrow: (shot: Shot) => void;
  active: boolean;
  mobile?: boolean;
}) {
  const { scene: boardScene } = useGLTF('/models/bar/dartboard.glb');
  const { scene: chalkboard } = useGLTF('/models/bar/chalkboard.glb');
  const { scene: lights } = useGLTF('/models/bar/arkade-darts-lights.glb');
  const { camera, gl } = useThree();

  // The face is the finest texture in the room, so it gets the sampler to match:
  // without this the sisal smears as soon as the board is off centre.
  useEffect(() => {
    const anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    boardScene.traverse((node) => {
      const mesh = node as THREE.Mesh;
      const material = mesh.material as THREE.MeshStandardMaterial | undefined;
      if (!material?.map) return;
      material.map.anisotropy = anisotropy;
      material.map.needsUpdate = true;
    });
  }, [boardScene, gl]);
  const [writing, setWriting] = useState(0);
  const rows = useMemo(() => state.rounds.map((value, index) => ({ index, value })), [state.rounds]);
  const chalk = useChalkboard(rows, state.round, writing);

  const aim = useRef({ x: 0, y: 0 });
  const power = useRef(0);
  const charge = useRef<{ started: number; via: 'key' | 'pointer' } | null>(null);
  const meter = useRef<THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>(null);
  const reticle = useRef<THREE.Group>(null);
  const [isCharging, setIsCharging] = useState(false);
  const [flight, setFlight] = useState<Shot | null>(null);
  const throwing = useRef(false);

  const canThrow = active && state.phase === 'aiming' && flight === null;
  /** Read inside the listeners, so a dart in the air cannot be started again. */
  const canThrowRef = useRef(canThrow);
  canThrowRef.current = canThrow;

  useEffect(() => {
    if (active && state.phase !== 'idle' && state.phase !== 'summary') return;
    throwing.current = false;
    setFlight(null);
    aim.current = { x: 0, y: 0 };
  }, [active, state.phase]);

  // The mouse is the aim: one raycast onto the board's face, in board millimetres.
  useEffect(() => {
    if (!active) return;
    const element = gl.domElement;
    const plane = new THREE.Plane(new THREE.Vector3(1, 0, 0), -FACE_X);
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const hit = new THREE.Vector3();
    const move = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-darts-ui]')) return;
      const rect = element.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return;
      aim.current.x = THREE.MathUtils.clamp((hit.z - DARTS.boardZ) / S, -AIM_LIMIT, AIM_LIMIT);
      aim.current.y = THREE.MathUtils.clamp((hit.y - DARTS.boardY) / S, -AIM_LIMIT, AIM_LIMIT);
    };
    element.addEventListener('pointermove', move);
    return () => element.removeEventListener('pointermove', move);
  }, [active, camera, gl]);

  useEffect(() => {
    if (!active) return;
    const begin = (via: 'key' | 'pointer') => {
      if (!canThrowRef.current || charge.current) return;
      charge.current = { started: performance.now(), via };
      power.current = 0;
      setIsCharging(true);
    };
    const release = (via: 'key' | 'pointer') => {
      const held = charge.current;
      if (!held || held.via !== via) return;
      charge.current = null;
      power.current = 0;
      setIsCharging(false);
      if (!canThrowRef.current) return;
      throwing.current = true;
      const { x, y } = aim.current;
      setFlight(releaseDart(x, y, (performance.now() - held.started) / 1000, Math.random()));
    };
    const cancel = () => {
      charge.current = null;
      power.current = 0;
      setIsCharging(false);
    };

    // Either hand draws the arm: the space bar, or the left button held anywhere
    // that is not a control. Touch still only aims.
    const down = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return;
      event.preventDefault();
      begin('key');
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      event.preventDefault();
      release('key');
    };
    const pointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.pointerType !== 'mouse') return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-darts-ui]')) return;
      if (target?.closest('button, a, input')) return;
      event.preventDefault();
      begin('pointer');
    };
    const pointerUp = (event: PointerEvent) => {
      if (event.button !== 0 || event.pointerType !== 'mouse') return;
      release('pointer');
    };

    window.addEventListener('keydown', down, { passive: false });
    window.addEventListener('keyup', up);
    window.addEventListener('pointerdown', pointerDown);
    window.addEventListener('pointerup', pointerUp);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    return () => {
      cancel();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('pointerdown', pointerDown);
      window.removeEventListener('pointerup', pointerUp);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
    };
  }, [active]);

  useEffect(() => {
    if (state.phase !== 'settled') return;
    setWriting(0);
    const start = performance.now();
    let frame = 0;
    const step = () => {
      const p = Math.min(1, (performance.now() - start) / 900);
      setWriting(p);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [state.phase, state.round]);

  useFrame(() => {
    // the charge is the only thing timed here; the aim belongs to the mouse
    const held = charge.current ? (performance.now() - charge.current.started) / 1000 : 0;
    power.current = Math.min(1, held / CHARGE_SECONDS);

    // Publish where the board is on screen, so the HUD can set a control on it.
    // The vector is copied first: projecting writes the result back into it.
    const centre = BOARD_CENTRE.clone().project(camera);
    const view = gl.domElement.getBoundingClientRect();
    document.documentElement.style.setProperty(
      '--darts-board-x',
      `${Math.round(view.left + ((centre.x + 1) / 2) * view.width)}px`,
    );
    document.documentElement.style.setProperty(
      '--darts-board-y',
      `${Math.round(view.top + ((1 - centre.y) / 2) * view.height)}px`,
    );

    const marker = reticle.current;
    if (marker) {
      const [x, y, z] = WORLD(aim.current.x, aim.current.y);
      marker.position.set(x - 0.004, y, z);
      marker.visible = canThrow;
    }

    const bar = meter.current;
    if (bar) {
      const p = power.current;
      bar.scale.y = Math.max(0.02, p);
      bar.position.y = -0.22 + (0.44 * p) / 2;
      bar.visible = active;
      bar.material.color.set(p >= RELEASE_MIN && p <= RELEASE_MAX ? '#9cff91' : p > RELEASE_MAX ? '#ff7450' : '#ffb347');
    }
  });

  return (
    <group>
      {/* the board from Blender: sisal face, wire spider, brown rim */}
      <group position={[FACE_X, DARTS.boardY, DARTS.boardZ]} scale={BOARD_SCALE}>
        <primitive object={boardScene} />
      </group>

      {/* the chalkboard from Blender, with the chalk written on its slate. On a
          phone it is a flat panel at the top instead, so the board gets the middle. */}
      {!mobile && (
      <group position={[DARTS.wallX - 0.004, DARTS.boardY + 0.05, DARTS.boardZ - 0.66]}>
        <primitive object={chalkboard} />
        <mesh position={[-0.040, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[0.38, 0.62]} />
          <meshStandardMaterial map={chalk} roughness={0.95} />
        </mesh>
      </group>
      )}


      {/* the oche */}
      <mesh position={[DARTS.oche[0], 0.006, DARTS.oche[2]]}>
        <boxGeometry args={[0.06, 0.012, 1.1]} />
        <meshStandardMaterial color="#8a6a2a" metalness={0.7} roughness={0.35} />
      </mesh>

      <primitive object={lights} position={[DARTS.wallX, DARTS.boardY, DARTS.boardZ]} />

      {/* Where the mouse is pointing: the dart takes this point exactly if the
          throw is released inside the window. */}
      <group ref={reticle} name="Darts aim reticle" rotation={[0, -Math.PI / 2, 0]} visible={false}>
        <mesh>
          <ringGeometry args={[0.0115, 0.0155, 48]} />
          <meshBasicMaterial color="#ffd479" transparent opacity={0.85} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh>
          <circleGeometry args={[0.0022, 14]} />
          <meshBasicMaterial color="#ffe6b0" transparent opacity={0.95} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>

      {/* in the room, three darts wait in the board; in a game, only what has been thrown */}
      {!active && IDLE_DARTS.map((dart, i) => <StuckDart key={`idle-${i}`} x={dart.x} y={dart.y} twist={dart.twist} />)}
      {state.current.filter((dart) => dart.sticks).map((dart) => (
        <StuckDart key={dart.id} x={dart.x} y={dart.y} duration={dart.duration} />
      ))}
      {active && flight && <FlyingDart shot={flight} onImpact={onThrow} onFinish={() => {
        throwing.current = false;
        setFlight(null);
      }} />}
      {canThrow && <HandDart charging={isCharging} power={power} aim={aim} />}

    </group>
  );
}

useGLTF.preload('/models/bar/dartboard.glb');
useGLTF.preload('/models/bar/chalkboard.glb');
useGLTF.preload('/models/bar/arkade-darts-lights.glb');
useGLTF.preload('/models/bar/dart.glb');

