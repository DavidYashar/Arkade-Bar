import { Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { onGameMute } from '@/lib/gameSound';
import { MuteButton } from '@/arcade/MuteButton';

import { NarrowsAudio } from './audio';
import { BoatView } from './boatView';
import { paintGlow } from './glow';
import { NarrowsCabinetDisplay } from './NarrowsCabinet';
import { RescueIntro } from './RescueIntro';
import { BOARD, BOAT_SPRITE_SIZE, Narrows, hitsRideAgain, type Controls, type Phase } from './narrows';

/**
 * Rescue Boat on the bar's cabinet.
 *
 * The machine always draws into a 720 x 1080 board, which the 3D cabinet takes
 * as its screen texture. That is what makes this an arcade machine in a room
 * rather than a web page, so the board is the single drawing surface on every
 * device: on a phone the page canvas just becomes the board.
 *
 * Desktop keys are the cabinet's own controls; a phone gets a thumb stick that
 * carries both helm and throttle, because this game reads the stick's Y.
 */
export function RescueBoatGame({ onExit, onReady, loading = false }: {
  onExit: () => void;
  onReady?: () => void;
  loading?: boolean;
}) {
  const [board] = useState(() => {
    const canvas = document.createElement('canvas');
    canvas.width = BOARD.w;
    canvas.height = BOARD.h;
    return canvas;
  });
  const game = useRef<Narrows | null>(null);
  const screenRef = useRef<HTMLCanvasElement>(null);
  const stick = useRef({ x: 0, y: 0 });
  const firing = useRef(false);
  /** What the player's hands are doing, for the controls on the cabinet frame. */
  const controls = useRef({ steer: 0, throttle: 0, fire: 0 });
  if (import.meta.env.DEV) {
    (window as unknown as { __controls?: unknown }).__controls = controls;
  }
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  /** The rules card shows on every visit; the ride waits for its X. */
  const [introOpen, setIntroOpen] = useState(true);
  const introRef = useRef(introOpen);
  introRef.current = introOpen;

  /** Phones get the plain board, full page: no cabinet, no wood. */
  const [coarse] = useState(() => typeof window !== 'undefined'
    && window.matchMedia('(pointer: coarse)').matches);

  const [cabinetReady, setCabinetReady] = useState(false);
  const [boardReady, setBoardReady] = useState(false);
  const markCabinetReady = useCallback(() => setCabinetReady(true), []);

  useEffect(() => {
    if (boardReady && (coarse || cabinetReady)) onReady?.();
  }, [boardReady, coarse, cabinetReady, onReady]);

  const start = () => {
    game.current?.pressRideAgain();
  };

  useEffect(() => {
    const machine = new Narrows();
    game.current = machine;
    machine.reset();
    if (import.meta.env.DEV) {
      (window as unknown as { __narrows?: Narrows }).__narrows = machine;
    }

    const view = new BoatView({ antialias: !coarse });
    const audio = new NarrowsAudio();
    const unmute = onGameMute((mutedNow) => audio.setMuted(mutedNow));
    if (import.meta.env.DEV) {
      (window as unknown as { __audio?: unknown }).__audio = audio;
    }
    void audio.init();

    const keys: Controls = { left: false, right: false, fast: false, slow: false, fire: false };
    const held = new Set<string>();

    const down = (event: KeyboardEvent) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(event.code)) {
        event.preventDefault();
      }
      held.add(event.code);
      audio.resume();
    };
    const up = (event: KeyboardEvent) => held.delete(event.code);
    const blur = () => held.clear();

    window.addEventListener('keydown', down, { passive: false });
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);

    // A phone has no cabinet to texture: the page canvas IS the board, so the game
    // draws once instead of drawing then copying and scaling the lot.
    const target = coarse && screenRef.current ? screenRef.current : board;
    // Three quarters of the board's pixels on a phone: the page stretches it back up.
    const scale = target === board ? 1 : 0.75;
    if (target !== board) {
      target.width = Math.round(BOARD.w * scale);
      target.height = Math.round(BOARD.h * scale);
    }
    const ctx = target.getContext('2d');
    if (scale !== 1) ctx?.setTransform(scale, 0, 0, scale, 0, 0);

    let frame = 0;
    let last = performance.now();
    let sceneTime = 0;
    let seen: Phase = 'flying';
    let silenced = false;
    let hasDrawnBoat = false;

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // Water, wakes and the boat share the simulation clock, so a slow frame
      // cannot advance the effects ahead of the travel.
      sceneTime += dt;

      // The thumb stick is the keyboard, in continuous form.
      keys.left = stick.current.x < -0.3 || held.has('ArrowLeft') || held.has('KeyA');
      keys.right = stick.current.x > 0.3 || held.has('ArrowRight') || held.has('KeyD');
      keys.fast = stick.current.y < -0.35 || held.has('ArrowUp') || held.has('KeyW');
      keys.slow = stick.current.y > 0.35 || held.has('ArrowDown') || held.has('KeyS');
      keys.fire = firing.current || held.has('Space') || held.has('KeyJ');

      // Mirror the hand onto the two controls on the cabinet frame.
      controls.current.steer = keys.right ? 1 : keys.left ? -1 : 0;
      controls.current.throttle = keys.fast ? 1 : keys.slow ? -1 : 0;
      controls.current.fire = keys.fire ? 1 : 0;

      if (!loadingRef.current && !introRef.current) machine.update(dt, keys);

      if (machine.phase === 'over') {
        if (!silenced) {
          silenced = true;
          audio.silence();
        }
      } else if (!loadingRef.current && !introRef.current) {
        audio.sync(machine.entities, machine.x, machine.z, machine.speed);
        for (const shot of machine.shotEvents.splice(0)) {
          audio.shot(shot.who, shot.x - machine.x, shot.z - machine.z);
        }
        for (const kill of machine.killEvents.splice(0)) {
          if (kill.kind === 'bridge') audio.bridgeBoom(kill.x - machine.x, kill.z - machine.z);
          else if (kill.kind === 'mine') audio.mineBoom(kill.x - machine.x, kill.z - machine.z);
          else if (kill.kind === 'gunboat') audio.gunboatBoom(kill.x - machine.x, kill.z - machine.z);
          else audio.craftBoom(kill.x - machine.x, kill.z - machine.z);
        }
      }

      if (ctx) {
        machine.draw(ctx, view.enemies, sceneTime);
        const spot = machine.playerScreen();
        const size = BOAT_SPRITE_SIZE;
        const left = spot.x - size / 2;
        const top = spot.y - size / 2;
        const sprite = view.spriteFor(machine.bank);
        if (machine.phase !== 'over' || machine.reachedEnd) {
          if (sprite) {
            ctx.drawImage(sprite.canvas, left, top, size, size);
          } else {
            // the model loads in a moment: keep the boat on screen meanwhile
            ctx.fillStyle = '#d9742f';
            ctx.beginPath();
            ctx.ellipse(spot.x, spot.y, size * .29, size * .4, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // muzzle flash at the bow while the gun is cycling
        const muzzle = sprite?.muzzle ?? null;
        if (muzzle && machine.phase !== 'over' && !introRef.current && keys.fire
          && machine.fireCooldown > 0.085 && machine.ammo >= 1) {
          const flash = 0.55 + 0.45 * Math.sin(now / 22);
          paintGlow(ctx, left + muzzle.x * size, top + muzzle.y * size, 9, 'ember', flash);
        }

        if (!hasDrawnBoat && sprite) {
          hasDrawnBoat = true;
          setBoardReady(true);
        }
      }

      if (machine.phase !== seen) {
        seen = machine.phase;
        if (seen === 'over') audio.explode();
      }

      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      view.dispose();
      unmute();
      audio.dispose();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [board]);

  return (
    <div className="absolute inset-0 z-30 overflow-hidden bg-[#24180f]" aria-label="Rescue Boat arcade game">
      {coarse ? (
        <>
          <canvas ref={screenRef} className="absolute inset-0 h-full w-full" aria-label="Rescue Boat play area"
            onPointerDown={(event) => {
              // On a phone the board is the page canvas, so the ride-again
              // circle the game painted is simply a hit test in board pixels.
              const box = event.currentTarget.getBoundingClientRect();
              const x = ((event.clientX - box.left) / box.width) * BOARD.w;
              const y = ((event.clientY - box.top) / box.height) * BOARD.h;
              if (hitsRideAgain(x, y)) game.current?.pressRideAgain();
            }} />
          <ThumbStick stick={stick} />
          <div className="absolute inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] flex justify-center">
            <button
              type="button"
              aria-label="Fire"
              onPointerDown={(event) => {
                event.preventDefault();
                firing.current = true;
                event.currentTarget.setPointerCapture?.(event.pointerId);
              }}
              onPointerUp={() => { firing.current = false; }}
              onPointerCancel={() => { firing.current = false; }}
              onLostPointerCapture={() => { firing.current = false; }}
              onContextMenu={(event) => event.preventDefault()}
              className="pointer-events-auto flex h-20 w-20 touch-none select-none items-center justify-center rounded-full border-2 border-[#c9973f]/60 bg-[#c8362b] text-[#fff3ee] shadow-[0_6px_0_#7e1f18] active:translate-y-[3px] active:bg-[#d13f33]"
            >
              <span className="font-display text-[12px] uppercase tracking-[0.2em]">Fire</span>
            </button>
          </div>
      <div className="absolute right-4 top-4 flex gap-2">
            <MuteButton />
            <button
              type="button"
              onClick={onExit}
              className="key-pill pointer-events-auto flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#3a4a40] bg-black/60 px-4 py-2 text-[10px] uppercase tracking-[0.18em] text-[#b9c8bd] active:border-[#c9973f]"
            >
              Stand up
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="absolute inset-0">
            <Suspense fallback={null}>
              <NarrowsCabinetDisplay board={board} controls={controls} game={game} onRideAgain={start} onReady={markCabinetReady} />
            </Suspense>
          </div>
          <div className="absolute right-4 top-4 flex gap-2">
            <MuteButton />
            <button
              type="button"
              onClick={onExit}
              className="key-pill pointer-events-auto flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#3a4a40] bg-black/60 px-4 py-2 text-[10px] uppercase tracking-[0.18em] text-[#b9c8bd] hover:border-[#c9973f]/60 hover:text-[#efe6d6]"
            >
              Stand up
            </button>
          </div>
        </>
      )}
      {introOpen ? <RescueIntro onClose={() => setIntroOpen(false)} /> : null}
    </div>
  );
}

/**
 * A stick that carries helm and throttle: across steers, up and down sets the
 * speed. Kept here so the cabinet keeps its own controls rather than borrowing
 * the Bankroll app's stylesheet.
 */
function ThumbStick({ stick }: { stick: React.RefObject<{ x: number; y: number }> }) {
  const origin = useRef<{ x: number; y: number } | null>(null);
  const knob = useRef<HTMLDivElement>(null);
  const RADIUS = 52;

  const apply = (event: React.PointerEvent) => {
    if (!origin.current) return;
    const dx = event.clientX - origin.current.x;
    const dy = event.clientY - origin.current.y;
    const length = Math.hypot(dx, dy) || 1;
    const scale = Math.min(1, RADIUS / length);
    stick.current.x = (dx / Math.max(length, RADIUS)) * (length > RADIUS ? 1 : length / RADIUS);
    stick.current.y = (dy / Math.max(length, RADIUS)) * (length > RADIUS ? 1 : length / RADIUS);
    if (knob.current) {
      knob.current.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
    }
  };

  const release = () => {
    origin.current = null;
    stick.current.x = 0;
    stick.current.y = 0;
    if (knob.current) knob.current.style.transform = 'translate(0px, 0px)';
  };

  return (
    <div
      aria-label="Helm and throttle"
      className="pointer-events-auto absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 h-32 w-32 touch-none select-none rounded-full border border-[#3a4a40] bg-black/40"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        const box = event.currentTarget.getBoundingClientRect();
        origin.current = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        apply(event);
      }}
      onPointerMove={(event) => {
        if (origin.current) apply(event);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={knob}
        className="pointer-events-none absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#c9973f]/60 bg-[#1b2a22]/90"
      />
    </div>
  );
}
