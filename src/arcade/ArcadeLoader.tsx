import { useEffect, useState } from 'react';

const CHAR_MS = 22;
const HOLD_MS = 600;
const GAP_MS = 140;
const READ_MS = 260;
const FADE_MS = 240;
const SLOW_MS = 15000;

/**
 * The waiting line, revealed by one moving shutter rather than by a timer.
 *
 * The bar's scene mounts as a single long block of work, and while it runs
 * nothing on the main thread moves. A timer-driven typer froze for seconds and
 * then dumped a dozen letters at once, and so did per-letter opacity animations:
 * measured with fifty milliseconds of freedom every six seconds, the line still
 * crawled five letters at a time.
 *
 * A transform on one element is the one thing this browser hands to the
 * compositor, so the shutter keeps moving through a dead main thread. The text
 * is monospaced and the shutter steps one character cell at a time, which is
 * exactly the rhythm the timer used to produce.
 */
export function ArcadeLoader({ text, ready, onDone }: {
  text: string;
  ready: boolean;
  onDone: () => void;
}) {
  const [fading, setFading] = useState(false);
  const [slow, setSlow] = useState(false);

  const count = Math.max(1, Array.from(text).length);
  const typingMs = count * CHAR_MS;
  const cycleMs = typingMs + HOLD_MS + GAP_MS;
  const typedPct = (typingMs / cycleMs) * 100;
  const heldPct = ((typingMs + HOLD_MS) / cycleMs) * 100;
  const name = `arcade-wipe-${count}`;

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setFading(true), READ_MS);
    return () => window.clearTimeout(timer);
  }, [ready]);

  useEffect(() => {
    if (!fading) return;
    const timer = window.setTimeout(onDone, FADE_MS);
    return () => window.clearTimeout(timer);
  }, [fading, onDone]);

  return (
    <div
      data-arcade-loader
      className={`absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#070d0a] transition-opacity ${
        fading ? 'opacity-0' : 'opacity-100'
      }`}
      style={{ transitionDuration: `${FADE_MS}ms` }}
    >
      <style>{`
        @keyframes ${name} {
          0% { transform: translateX(0); }
          ${typedPct.toFixed(3)}% { transform: translateX(100%); }
          ${heldPct.toFixed(3)}% { transform: translateX(100%); }
          ${(heldPct + 0.001).toFixed(3)}% { transform: translateX(0); }
          100% { transform: translateX(0); }
        }
        @keyframes arcade-caret {
          0%, 49% { opacity: 1; }
          50%, 100% { opacity: 0; }
        }
        .arcade-shutter {
          position: absolute;
          inset: 0;
          background: #070d0a;
          will-change: transform;
          animation: ${name} ${cycleMs}ms steps(${count}, end) infinite;
        }
        .arcade-caret {
          position: absolute;
          left: 0;
          top: 50%;
          transform: translateY(-50%);
          color: #c9973f;
          animation: arcade-caret 1s steps(1, end) infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .arcade-shutter { animation: none; transform: translateX(100%); }
          .arcade-caret { animation: none; opacity: 1; }
        }
      `}</style>
      <span className="sr-only" role="status">{text}{slow && !ready ? '. Still loading.' : ''}</span>
      <p
        aria-hidden="true"
        className="relative inline-block whitespace-pre px-6 font-mono text-[11px] uppercase tracking-[0.3em] text-[#d9c9a3] sm:text-[12px]"
      >
        {text}
        <span className="arcade-shutter">
          <span className="arcade-caret">|</span>
        </span>
      </p>
      {slow && !ready && (
        <button className="key-pill rounded-full border border-[#c9973f]/50 px-4 py-2 text-xs text-[#f0e6cf]"
          type="button" onClick={() => window.location.reload()}>
          Reload Arkade Bar
        </button>
      )}
    </div>
  );
}
