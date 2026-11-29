import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useGLTF, useTexture } from '@react-three/drei';
import { CanvasTexture, Color, LinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, PerspectiveCamera, SRGBColorSpace, type Object3D } from 'three';
import { BlurredBarFloor } from '@/arcade/BlurredBarFloor';
import { ReadySignal } from '@/arcade/ReadySignal';
import { drawLcdBacklight, drawLcdDigits, lcdInk } from '@/arcade/lcd';
import { BOARD, hitsRideAgain, type Narrows } from './narrows';

const CABINET_URL = '/models/bar/narrows-cabinet.glb';
const ATTRACT_URL = '/textures/narrows-attract.png';
const SCREEN_NAME = 'NarrowsScreen';
// The stick pivots at the top of its gaiter, so the throw is an angle rather
// than a distance. About 23 degrees is a real arcade stick's full deflection,
// and at this ball height it moves the handle roughly 11 mm, which reads.
const STICK_TILT = 0.40;
// The cap sits just inside its bezel. A real one travels about 3 mm, but at
// standing distance this cabinet renders the button around 30 px across, where
// 3 mm is under two pixels and reads as nothing. So the travel is exaggerated
// and paired with the thing that actually sells a rubber-dome pushbutton: the
// dome flattens and spreads as it goes down, which moves the highlight, and it
// dims as it sinks into the bezel's shadow.
const FIRE_PRESS = 0.006;
const FIRE_SQUASH = 0.30;
const FIRE_SPREAD = 0.07;
const FIRE_DIM = 0.18;
// Dimensions and slope of the display built by art/build_narrows_cabinet.py.
const SCREEN_CENTER = [0, 1.073, .09] as const;
const SCREEN_TILT = Math.PI / 20;
// The solid rear rail spans from the screen pocket to the cabinet's far edge.
const REAR_RAIL_Z = -.64;
const REAR_RAIL_Y = SCREEN_CENTER[1] + .04 - REAR_RAIL_Z * Math.sin(SCREEN_TILT);

// The readout sits in the same wooden strip the controls are engraved on, and
// lies in the deck plane, so it reads at the same angle as the playfield.
const LCD_W = 960;
const LCD_H = 195;

type Readout = { ammo: number; fuel: number; score: number; lives: number };

/** The panel's own two tones: lit ink, and the ghost of a segment that is not. */
const LCD_GHOST = 'rgba(54, 41, 13, 0.12)';
const LCD_LIT = '#d7ad57';

/**
 * The magazine, as the twenty pips the board draws down its left edge: one per
 * round, and the one loading fills in proportion.
 */
function paintAmmoBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ammo: number) {
  const slots = 20;
  const gap = 3;
  const pip = (w - gap * (slots - 1)) / slots;
  const full = Math.floor(ammo);
  const part = ammo - full;
  for (let i = 0; i < slots; i += 1) {
    const px = x + i * (pip + gap);
    ctx.fillStyle = LCD_GHOST;
    ctx.fillRect(px, y, pip, h);
    const lit = i < full ? 1 : i === full ? part : 0;
    if (lit <= 0) continue;
    ctx.fillStyle = lcdInk;
    ctx.fillRect(px, y, pip * lit, h);
  }
}

/**
 * Fuel, as the continuous column the board draws down its right edge: a level
 * that falls, with a tick every tenth so a glance can read it.
 */
function paintFuelBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fuel: number) {
  const level = Math.min(1, Math.max(0, fuel / 100));
  ctx.fillStyle = LCD_GHOST;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = lcdInk;
  ctx.fillRect(x, y, w * level, h);
  // ticks cut back to the backlight tone, so they stay visible over the ink
  ctx.fillStyle = LCD_LIT;
  for (let i = 1; i < 10; i += 1) {
    const tick = x + (w * i) / 10;
    if (tick < x + w * level) ctx.fillRect(tick, y, 2, h);
  }
  ctx.strokeStyle = lcdInk;
  ctx.lineWidth = 3;
  ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
}

/**
 * Lives, as the board draws them down its left edge: one upright triangle each.
 * Lost ones stay on the panel as ghosts, so the row reads as three from the
 * start rather than shrinking.
 */
function paintLivesRow(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, gap: number, lives: number,
) {
  for (let i = 0; i < 3; i += 1) {
    const left = x + i * (w + gap);
    ctx.beginPath();
    ctx.moveTo(left + w / 2, y);
    ctx.lineTo(left + w, y + h);
    ctx.lineTo(left, y + h);
    ctx.closePath();
    ctx.fillStyle = i < lives ? lcdInk : LCD_GHOST;
    ctx.fill();
  }
}

/** Magazine, fuel, score and lives, in the cabinet's segment LCD. */
function paintRescueLcd(ctx: CanvasRenderingContext2D, readout: Readout) {
  drawLcdBacklight(ctx, LCD_W, LCD_H);

  ctx.fillStyle = 'rgba(43, 31, 11, 0.43)';
  ctx.fillRect(24, 96, LCD_W - 48, 2);
  ctx.fillRect(480, 16, 2, LCD_H - 32);

  ctx.fillStyle = lcdInk;
  ctx.font = 'bold 30px monospace';
  ctx.fillText('AMMO', 34, 62);
  ctx.fillText('FUEL', 514, 62);
  ctx.fillText('SCORE', 34, 160);
  ctx.fillText('LIVES', 514, 160);

  paintAmmoBar(ctx, 170, 36, 282, 30, readout.ammo);
  paintFuelBar(ctx, 642, 36, 282, 30, readout.fuel);
  drawLcdDigits(ctx, readout.score, 124, 5, 46, 452);
  paintLivesRow(ctx, 794, 134, 34, 28, 14, readout.lives);
}

function RescueBoatLcd({ game }: { game: React.RefObject<Narrows | null> }) {
  const { ctx, texture } = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = LCD_W;
    canvas.height = LCD_H;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    return { ctx: canvas.getContext('2d'), texture };
  }, []);
  const painted = useRef('');
  useEffect(() => () => texture.dispose(), [texture]);

  useFrame(() => {
    const machine = game.current;
    if (!machine || !ctx) return;
    const readout: Readout = {
      ammo: machine.ammo,
      fuel: machine.fuel,
      score: Math.round(machine.score),
      lives: machine.lives,
    };
    // Repaint on what the panel actually resolves: a tenth of a round, a whole
    // percent of fuel. Anything finer is invisible on a segment display.
    const key = `${readout.ammo.toFixed(1)}/${Math.round(readout.fuel)}/${readout.score}/${readout.lives}`;
    if (key === painted.current) return;
    painted.current = key;
    paintRescueLcd(ctx, readout);
    texture.needsUpdate = true;
  });

  return (
    <group position={[0, REAR_RAIL_Y + .002, REAR_RAIL_Z]}
      rotation={[SCREEN_TILT - Math.PI / 2, 0, 0]}>
      <mesh position={[0, 0, -.005]}>
        <boxGeometry args={[.87, .20, .012]} />
        <meshStandardMaterial color="#282520" metalness={.5} roughness={.38} />
      </mesh>
      <mesh position={[0, 0, .0024]}>
        <planeGeometry args={[.84, .17]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  );
}

/**
 * Find a node by its authored name, ignoring how the loader rewrote it.
 * glTF keeps "Thumbstick knob" but three sanitizes the name on load, so match
 * on letters and digits only rather than depending on the exact spelling.
 */
function findPart(root: Object3D, authored: string): Object3D | null {
  const wanted = authored.replace(/[^a-z0-9]/gi, '').toLowerCase();
  let found: Object3D | null = null;
  root.traverse((node) => {
    if (found) return;
    const name = node.name.replace(/[^a-z0-9]/gi, '').toLowerCase();
    if (name === wanted) found = node;
  });
  return found;
}

export function NarrowsCabinet({
  board, position, rotation = 0, scale = 1, onClick, controls, game, onRideAgain,
}: {
  board?: HTMLCanvasElement;
  position?: [number, number, number];
  rotation?: number;
  scale?: number;
  onClick?: (event: ThreeEvent<MouseEvent>) => void;
  /** The hand on the controls, so the two buttons on the frame answer it. */
  controls?: React.RefObject<{ steer: number; throttle: number; fire: number }>;
  /** The running machine, for the readout on the rear rail. */
  game?: React.RefObject<Narrows | null>;
  /** Tapped the ride-again circle the end card paints on the glass. */
  onRideAgain?: () => void;
}) {
  const { scene } = useGLTF(CABINET_URL);
  const attract = useTexture(ATTRACT_URL);
  /** Travel and velocity of the fire cap, in cabinet units. */
  const press = useRef({ offset: 0, velocity: 0 });
  const screen = useMemo(() => {
    const texture = board ? new CanvasTexture(board) : attract.clone();
    texture.flipY = false;
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    if (board) {
      // The board now draws the river to its top edge, so the whole canvas maps
      // onto the glass. The old version cropped a pale sky strip at the head.
      texture.repeat.set(1, 1);
      texture.offset.set(0, 0);
    }
    if (!board) {
      // Center the still inside the portrait display without distorting it.
      const image = attract.image as HTMLImageElement;
      const crop = (2 / 3) / (image.width / image.height);
      texture.repeat.x = crop;
      texture.offset.x = (1 - crop) / 2;
    }
    texture.needsUpdate = true;
    return texture;
  }, [board, attract]);
  const { object, material, stick, fire, capMaterial, capColor, fireHome } = useMemo(() => {
    const object = scene.clone(true);
    const material = new MeshBasicMaterial({ map: screen, toneMapped: false });
    const display = object.getObjectByName(SCREEN_NAME);
    if (display instanceof Mesh) display.material = material;
    // The two controls are their own meshes in the model, so they can move
    // without touching the frame they are seated in.
    const stick = findPart(object, 'Thumbstick pivot');
    const fire = findPart(object, 'Fire control');
    // The pressed cap dims, so it needs its own material rather than the shared
    // one the model was cloned with.
    let capMaterial: MeshStandardMaterial | null = null;
    let capColor: Color | null = null;
    if (fire instanceof Mesh) {
      const source = Array.isArray(fire.material) ? fire.material[0] : fire.material;
      if (source instanceof MeshStandardMaterial) {
        capMaterial = source.clone();
        capColor = capMaterial.color.clone();
        fire.material = capMaterial;
      }
    }
    if (import.meta.env.DEV) {
      // a handle for the control test: read the tilt of the stick
      const probe = window as unknown as { __cabinet?: unknown; __parts?: unknown };
      probe.__parts = { stick: stick?.name ?? null, fire: fire?.name ?? null, dimmable: !!capMaterial };
    }
    return {
      object,
      material,
      stick,
      fire,
      capMaterial,
      capColor,
      fireHome: fire ? fire.position.clone() : null,
    };
  }, [scene, screen]);

  useEffect(() => () => {
    material.dispose();
    screen.dispose();
  }, [material, screen]);
  useFrame((_, delta) => {
    if (board) screen.needsUpdate = true;
    if (import.meta.env.DEV) {
      // test handle, set from the frame that actually animates: StrictMode
      // mounts this component twice in development
      (window as unknown as { __cabinet?: unknown }).__cabinet = object;
    }

    const hand = controls?.current;
    // The deck is tilted, so travel across it and travel into it are different
    // directions. In the exported model the deck's "along" axis is
    // (0, sin, -cos) and its normal, which a button presses into, is (0, cos, sin).
    const cos = Math.cos(SCREEN_TILT);
    const sin = Math.sin(SCREEN_TILT);
    const step = Math.min(delta, 0.05);
    const follow = 1 - Math.exp(-18 * step);

    if (stick) {
      // A real stick pivots at the top of its gaiter: steering tilts it across
      // the frame, throttle tips it away or toward the player.
      const steer = hand?.steer ?? 0;
      const throttle = hand?.throttle ?? 0;
      // Negative pitch tips the handle away from the player, which is the
      // direction a stick is pushed to go faster.
      const targetPitch = -throttle * STICK_TILT;
      const targetRoll = -steer * STICK_TILT;
      stick.rotation.x += (targetPitch - stick.rotation.x) * follow;
      stick.rotation.z += (targetRoll - stick.rotation.z) * follow;
    }

    if (fire && fireHome) {
      // A pushbutton is a spring, not an ease: it snaps down, bottoms out, and
      // springs back a hair past rest. Integrated in substeps so the stiff
      // spring stays stable when a frame runs long.
      const goal = (hand?.fire ?? 0) > 0.5 ? FIRE_PRESS : 0;
      const stiffness = 2600;
      const damping = 54;
      let remaining = step;
      while (remaining > 0) {
        const h = Math.min(remaining, 1 / 240);
        const accel = stiffness * (goal - press.current.offset) - damping * press.current.velocity;
        press.current.velocity += accel * h;
        press.current.offset += press.current.velocity * h;
        remaining -= h;
      }
      // the cap may rebound above its seat, but only by a fraction of a millimetre
      if (press.current.offset < -0.0004) {
        press.current.offset = -0.0004;
        press.current.velocity = 0;
      }
      if (press.current.offset > FIRE_PRESS * 1.15) {
        press.current.offset = FIRE_PRESS * 1.15;
        press.current.velocity = 0;
      }
      fire.position.y = fireHome.y - cos * press.current.offset;
      fire.position.z = fireHome.z - sin * press.current.offset;

      // 0 at rest, 1 at the bottom of the travel. The dome flattens and spreads
      // as it goes down, which rotates its normals enough to move the specular
      // highlight, and the cap dims into the bezel's shadow. Travel alone reads
      // as nothing at this screen size; this is what makes the press visible.
      const engage = press.current.offset / FIRE_PRESS;
      fire.scale.set(
        1 + FIRE_SPREAD * engage,
        1 - FIRE_SQUASH * engage,
        1 + FIRE_SPREAD * engage,
      );
      if (capMaterial && capColor) {
        capMaterial.color.copy(capColor).multiplyScalar(Math.max(0.35, 1 - FIRE_DIM * engage));
      }
    }
  });

  return (
    <group position={position} rotation={[0, rotation, 0]} scale={scale} onClick={onClick} name="The Narrows cabinet"
      onPointerDown={(event) => {
        if (import.meta.env.DEV) {
          const uv = event.uv;
          (window as unknown as { __screenTap?: unknown }).__screenTap = {
            object: event.object?.name ?? null,
            uv: uv ? { u: +uv.x.toFixed(3), v: +uv.y.toFixed(3) } : null,
            hitAsIs: uv ? hitsRideAgain(uv.x * BOARD.w, uv.y * BOARD.h) : null,
            hitFlipped: uv ? hitsRideAgain(uv.x * BOARD.w, (1 - uv.y) * BOARD.h) : null,
          };
        }
        // Only the glass answers, and only where the end card's circle is.
        if (!onRideAgain || event.object.name !== SCREEN_NAME || !event.uv) return;
        // The canvas is uploaded unflipped, so v runs with the board's rows.
        const x = event.uv.x * BOARD.w;
        const y = event.uv.y * BOARD.h;
        if (!hitsRideAgain(x, y)) return;
        event.stopPropagation();
        onRideAgain();
      }}>
      <primitive object={object} />
      {board && game && <RescueBoatLcd game={game} />}
    </group>
  );
}

function PlayCamera() {
  const camera = useThree(({ camera }) => camera);
  const { width, height } = useThree(({ size }) => size);
  useLayoutEffect(() => {
    if ((!('isPerspectiveCamera' in camera) && !(camera instanceof OrthographicCamera)) || !width || !height) return;
    const aspect = width / height;
    if (camera instanceof PerspectiveCamera) {
      const [, py, pz] = SCREEN_CENTER;
      const tiltSin = Math.sin(SCREEN_TILT);
      const tiltCos = Math.cos(SCREEN_TILT);
      // On a phone you are not standing at the cabinet: the camera looks straight
      // down the screen's normal, so the frame and the board read flat, no angle.
      const headOn = typeof window !== 'undefined'
        && window.matchMedia('(pointer: coarse)').matches;
      const off = headOn ? 0 : -Math.PI / 5.4;
      const halfTan = Math.tan((31 * Math.PI) / 360);
      // Head on, the frame is sized off the surface's height: it fills MOST of it,
      // with a strip left at the bottom for controls and a hair at the top.
      const FACE_HEIGHT = 1.57;
      const FILL = .8;
      const reach = headOn
        ? FACE_HEIGHT / (FILL * 2 * halfTan)
        : Math.max(2.66, 1.02 / (2 * halfTan * aspect), 1.5 / (2 * halfTan));
      // A lift of the aim moves the cabinet up, opening the strip at the bottom.
      // The screen sits above the cabinet's middle, so the aim drops to even the
      // gap above and below the frame.
      const lift = headOn ? -FACE_HEIGHT * .0545 : 0;
      const normal = [0, tiltCos, tiltSin] as const;
      const up = [0, tiltSin, -tiltCos] as const;
      camera.fov = 31;
      camera.aspect = aspect;
      camera.position.set(
        normal[0] * reach * Math.cos(off) + up[0] * reach * Math.sin(off),
        py + normal[1] * reach * Math.cos(off) + up[1] * reach * Math.sin(off),
        pz + normal[2] * reach * Math.cos(off) + up[2] * reach * Math.sin(off),
      );
      camera.up.set(...up);
      camera.lookAt(
        SCREEN_CENTER[0] - up[0] * lift,
        SCREEN_CENTER[1] - up[1] * lift,
        SCREEN_CENTER[2] - up[2] * lift,
      );
      camera.updateProjectionMatrix();
      return;
    }
    if (!(camera instanceof OrthographicCamera)) return;
    const viewHeight = Math.max(1.62, 1.09 / aspect);
    camera.left = -viewHeight * aspect / 2;
    camera.right = -camera.left;
    camera.top = viewHeight / 2;
    camera.bottom = -camera.top;
    camera.zoom = 1;
    const [, y, z] = SCREEN_CENTER;
    const sin = Math.sin(SCREEN_TILT);
    const cos = Math.cos(SCREEN_TILT);
    // The glass is viewed 30 degrees off its normal, so the board reads as a
    // surface you are standing at rather than a flat picture.
    const off = Math.PI / 6;
    const reach = 2.85;
    const normal = [0, cos, sin] as const;
    const up = [0, sin, -cos] as const;
    camera.position.set(
      normal[0] * reach * Math.cos(off) + up[0] * reach * Math.sin(off),
      y + normal[1] * reach * Math.cos(off) + up[1] * reach * Math.sin(off),
      z + normal[2] * reach * Math.cos(off) + up[2] * reach * Math.sin(off),
    );
    camera.up.set(...up);
    camera.lookAt(...SCREEN_CENTER);
    camera.updateProjectionMatrix();
  }, [camera, width, height]);
  return null;
}

/**
 * The bar floor behind the cabinet. It is scenery, not the game: on a phone the
 * cabinet stands on a plain dark field so the wooden frame is the whole picture.
 */
function BarFloor({ minAspect = 1.05 }: { minAspect?: number }) {
  const { width, height } = useThree(({ size }) => size);
  if (!width || !height || width / height < minAspect) return null;
  if (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches) return null;
  return <BlurredBarFloor />;
}

export function NarrowsCabinetDisplay({ board, onReady, controls, game, onRideAgain }: {
  board: HTMLCanvasElement;
  onReady?: () => void;
  controls?: React.RefObject<{ steer: number; throttle: number; fire: number }>;
  game?: React.RefObject<Narrows | null>;
  onRideAgain?: () => void;
}) {
  return (
    <Canvas className="absolute inset-0"
      dpr={[1, 1.5]} camera={{ fov: 34, near: .05, far: 16 }} gl={{ antialias: true }}>
      <color attach="background" args={['#24180f']} />
      <ambientLight intensity={1.25} color="#f5e3ca" />
      <directionalLight position={[-2, 4, 1.5]} intensity={2.0} color="#ffdcb0" />
      <directionalLight position={[2, 2, -1]} intensity={.65} color="#acd2c6" />
      <PlayCamera />
      <NarrowsCabinet board={board} controls={controls} game={game} onRideAgain={onRideAgain} />
      <ReadySignal onReady={onReady} />
      <BarFloor />
    </Canvas>
  );
}

useGLTF.preload(CABINET_URL);
