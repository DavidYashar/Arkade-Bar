import { useEffect, useRef, useState } from 'react';
import { MuteButton } from '@/arcade/MuteButton';
import { paintChalkStrip, type ChalkRow } from './chalk';
import type { DartsState } from './useDarts';

/** The slate, flat, at the top of a phone: same chalk, same writing hand. */
function ChalkStrip({ rows, round, writing }: { rows: ChalkRow[]; round: number; writing: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    paintChalkStrip(ctx, canvas.width / 2, canvas.height / 2, rows, round, writing);
  }, [rows, round, writing]);
  return <canvas ref={ref} width={1520} height={440} className="block h-auto w-full" aria-hidden="true" />;
}

export function DartsHud({
  state,
  onLeave,
  onRestart,
}: {
  state: DartsState;
  onLeave: () => void;
  onRestart: () => void;
}) {
  const [coarse] = useState(() => typeof window !== 'undefined'
    && window.matchMedia('(pointer: coarse)').matches);
  const playing = state.phase === 'aiming' || state.phase === 'settled';
  const [writing, setWriting] = useState(1);

  // The chalk writes itself in when a round settles, as it does on the wall board.
  useEffect(() => {
    if (state.phase !== 'settled') {
      setWriting(1);
      return;
    }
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

  const rows: ChalkRow[] = state.rounds.map((value, index) => ({ index, value }));

  if (coarse) {
    return (
      <div className="pointer-events-none absolute inset-0 flex flex-col">
        <div className="absolute right-3 top-3 z-10 flex gap-2">
          <MuteButton />
          <button
            type="button"
            data-darts-ui
            onClick={onLeave}
            className="key-pill pointer-events-auto flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#3a4a40] bg-black/60 px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-[#b9c8bd]"
          >
            Stand up
          </button>
        </div>

        <div data-darts-ui className="pointer-events-auto absolute inset-x-3 top-16">
          <ChalkStrip rows={rows} round={state.round} writing={writing} />
        </div>

        {state.phase === 'summary' && (
          <div className="pointer-events-none absolute inset-0">
            <button
              type="button"
              data-darts-ui
              onClick={onRestart}
              style={{ left: 'var(--darts-board-x, 50%)', top: 'var(--darts-board-y, 50%)' }}
              className="darts-again pointer-events-auto absolute"
            >
              <span className="text-[11px] uppercase leading-none tracking-[0.14em]">Throw</span>
              <span className="mt-1 text-[11px] uppercase leading-none tracking-[0.14em]">again</span>
            </button>
          </div>
        )}

        <div className="mt-auto mb-[max(1rem,env(safe-area-inset-bottom))] flex items-end justify-between px-4">
          <p className="max-w-[46%] text-[9px] uppercase leading-relaxed tracking-[0.2em] text-[#8fa697]">
            drag on the board to aim
          </p>

          {/* Hold to draw the arm, release to throw: the board listens for space,
              and this key presses it. */}
          <button
            type="button"
            data-darts-throw
            aria-label="Hold to throw the dart"
            onContextMenu={(event) => event.preventDefault()}
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture?.(event.pointerId);
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
            }}
            onPointerUp={() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', bubbles: true }))}
            onPointerCancel={() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', bubbles: true }))}
            onLostPointerCapture={() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', bubbles: true }))}
            className="pointer-events-auto flex h-24 w-24 touch-none select-none flex-col items-center justify-center rounded-full border border-[#c9973f]/45 bg-black/55 text-[#f0e6cf] backdrop-blur-[2px] [@media(pointer:coarse)]:backdrop-blur-none active:border-[#c9973f] active:bg-black/80"
          >
            <span className="font-display text-[12px] uppercase tracking-[0.2em]">Hold</span>
            <span className="mt-0.5 text-[8px] uppercase tracking-[0.18em] text-[#8fa697]">
              release
            </span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4 sm:p-6">
      <div className="flex items-start justify-end gap-2">
        <MuteButton />
        <button
          type="button"
          data-darts-ui
          onClick={onLeave}
          className="key-pill pointer-events-auto rounded-full border border-[#3a4a40] bg-black/50 px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-[#b9c8bd] hover:border-[#c9973f]/60 hover:text-[#efe6d6]"
        >
          Stand up
        </button>
      </div>

      {playing && (
        <div className="absolute inset-x-0 bottom-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[10px] uppercase tracking-[0.22em] text-[#8fa697]">
          <span className="flex items-center gap-2">
            <span>Aim</span>
            <span className="tracking-[0.14em] text-[#c8d4ca]">move the mouse over the board</span>
          </span>
          <span className="flex items-center gap-2">
            <span>Throw</span>
            <span className="tracking-[0.14em] text-[#c8d4ca]">hold space or left click, then release</span>
          </span>
        </div>
      )}

      {state.phase === 'summary' && (
        <div className="pointer-events-none absolute inset-0">
          <button
            type="button"
            onClick={onRestart}
            style={{ left: 'var(--darts-board-x, 50%)', top: 'var(--darts-board-y, 50%)' }}
            className="darts-again pointer-events-auto absolute"
          >
            <span className="text-[11px] uppercase leading-none tracking-[0.14em]">Throw</span>
            <span className="mt-1 text-[11px] uppercase leading-none tracking-[0.14em]">again</span>
          </button>
        </div>
      )}
    </div>
  );
}
