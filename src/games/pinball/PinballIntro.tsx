import resultPortraitUrl from './jester-game-over.webp';

/**
 * The card shown when the player first sits at Neon Pinball. The game does not start
 * until it is dismissed with the X in the corner.
 */
export function PinballIntro({ onClose }: { onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
      <section
        aria-label="Pinball rules"
        className="relative w-[min(44rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border-[3px] border-[#e5878b]/70 bg-[#16070c]/95 text-[#fff3e9] shadow-[0_24px_60px_#000000cc,inset_0_0_40px_#5a0f1e66]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(ellipse at 50% 0%, #7a1c2a66, transparent 60%), radial-gradient(ellipse at 50% 100%, #3a5a8a33, transparent 60%)',
          }}
        />
        <button
          type="button"
          aria-label="Close and play"
          onClick={onClose}
          className="absolute right-3 top-3 z-10 grid size-10 place-items-center rounded-full border border-[#ff858b]/60 bg-[#2a0d14] text-xl leading-none text-[#ffd9d4] hover:bg-[#43141e] focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {'\u00d7'}
        </button>

        <div className="relative px-7 pb-6 pt-5">
          <h2 className="pinball-result-title text-3xl uppercase tracking-[0.12em] text-[#ff858b]">Neon Pinball</h2>
          <p className="mt-1 text-[11px] uppercase tracking-[0.3em] text-[#ffd9b8]/70">House rules</p>

          <div className="relative mx-auto my-3 size-[210px] shrink-0 select-none">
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

          <ul className="font-display space-y-2 border-t border-[#e5878b]/30 pt-3 text-sm leading-relaxed text-[#f7e6de]">
            <li>Hold <b>Space</b> to charge the plunger and release to launch the ball. On touch, use the SHOOT key.</li>
            <li><b>A</b> and <b>D</b>, or the arrow keys, swing the flippers.</li>
            <li>
              Every bumper, target and loop scores. Reach <b>2,000 points</b> and the table flips to the
              Royal Carnival board for the rest of the run.
            </li>
            <li>Five balls a run. Score what you can before they drain.</li>
          </ul>
          <p className="mt-4 text-right text-[11px] uppercase tracking-[0.2em] text-[#ffd9b8]/60">Close the card to play</p>
        </div>
      </section>
    </div>
  );
}
