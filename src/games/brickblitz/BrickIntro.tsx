/**
 * The card shown when the player first walks up to Brick Blitz. The table waits for it
 * to be dismissed with the glass X in the corner.
 */
export function BrickIntro({ onClose }: { onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/72 p-4">
      <section
        aria-label="Brick Blitz rules"
        className="relative w-[min(48rem,calc(100vw-2rem))] overflow-hidden rounded-[6px] border-[3px] border-[#6d7a80] bg-[#1c1512] text-[#efe6d6] shadow-[0_26px_60px_#000000cc,inset_0_0_40px_#00000088]"
        style={{
          backgroundImage:
            'linear-gradient(180deg, #2a201b 0%, #1a1310 60%, #120d0b 100%), repeating-linear-gradient(0deg, #00000033 0 2px, transparent 2px 46px), repeating-linear-gradient(90deg, #ffffff08 0 2px, transparent 2px 92px)',
        }}
      >
        <button
          type="button"
          aria-label="Close and play"
          onClick={onClose}
          className="absolute right-3 top-3 z-10 grid size-10 place-items-center rounded-[4px] border border-[#b6d5d9]/60 bg-[#35525a] text-xl leading-none text-[#e8f4f5] shadow-[0_3px_0_#17282d] hover:bg-[#41646e] focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {'\u00d7'}
        </button>

        <div className="relative px-7 pb-6 pt-5 sm:px-9">
          <h2 className="endwall-iron text-[clamp(30px,6vw,46px)]">Brick Blitz</h2>
          <p className="mt-1 font-display text-[10px] uppercase tracking-[0.3em] text-[#c9973f]/80">
            House rules
          </p>

          <ul className="mt-4 space-y-2 border-t border-[#c9973f]/30 pt-3 font-display text-sm leading-relaxed text-[#eadfca]">
            <li>
              <b>Slide the mouse left and right</b> — or drag on a touch screen — to move the
              handler at the foot of the felt. The ball rebounds off it; let it get past and
              the ball is lost.
            </li>
            <li>
              Break bricks for points: clay 10, glass 15, stone 25, keg 40, gold 50, iron 60.
              Stone takes two hits and iron three.
            </li>
            <li>
              A <b>keg</b> blows up the bricks beside it, an <b>oil</b> brick slows the ball,
              and the glowing <b>aura</b> brick breaks the whole wall.
            </li>
            <li>Rows keep coming down — the more you smash, the faster the next arrives.</li>
            <li>
              You have <b>five balls</b>. A miss costs one life: half a second later the countdown
              runs 3 — 2 — 1 and the next ball is served. Lose all five and the wall shows your
              score.
            </li>
            <li>Clear every brick to win the run.</li>
          </ul>
          <p className="mt-4 text-right font-display text-[10px] uppercase tracking-[0.24em] text-[#c9973f]/70">
            Close the card to play
          </p>
        </div>
      </section>
    </div>
  );
}
