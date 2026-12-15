/**
 * The card shown when the player sits at the Rescue Boat cabinet: what the ride is and
 * what kills. The world behind it waits until the X is pressed.
 */
export function RescueIntro({ onClose }: { onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/72 p-4">
      <section
        aria-label="Rescue Boat rules"
        className="relative w-[min(48rem,calc(100vw-2rem))] overflow-hidden rounded-xl border-[3px] border-[#c9973f]/70 bg-[#24180f] text-[#f0e6cf] shadow-[0_26px_60px_#000000cc,inset_0_0_40px_#00000088]"
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 0%, #c8362b38, transparent 55%), radial-gradient(ellipse at 50% 100%, #2f5d7a44, transparent 60%)',
        }}
      >
        <button
          type="button"
          aria-label="Close and play"
          onClick={onClose}
          className="absolute right-3 top-3 z-10 grid size-10 place-items-center rounded-full border border-[#c9973f]/60 bg-[#3a1e12] text-xl leading-none text-[#f6e9d2] hover:bg-[#4b2618] focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {'\u00d7'}
        </button>

        <div className="relative px-7 pb-6 pt-5 sm:px-9">
          <h2
            className="text-3xl uppercase tracking-[0.08em] text-[#f6c46b]"
            style={{ fontFamily: "'Arial Black', Impact, system-ui, sans-serif" }}
          >
            Rescue Boat
          </h2>
          <p
            className="mt-1 text-[10px] uppercase tracking-[0.3em] text-[#c9973f]/80"
            style={{ fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, monospace" }}
          >
            The Narrows · House rules
          </p>

          <ul
            className="mt-4 space-y-2 border-t border-[#c9973f]/30 pt-3 text-[13px] leading-[1.55] text-[#eadfca]"
            style={{ fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, monospace" }}
          >
            <li>
              You are at the helm of a rescue boat running up the canyon to the beach. Reach the
              beach and the run is won; distance itself scores too.
            </li>
            <li>
              <b>Steer</b> with ← → or A / D, set the <b>throttle</b> with ↑ ↓ or W / S, and
              <b> fire</b> with Space or J. On a touch screen the left stick steers and throttles,
              and the red button fires.
            </li>
            <li>
              <b>Fuel never stops draining</b> — faster the harder you push. Fly over the fuel tanks
              on the banks to refill (+30 fuel, +25 points).
            </li>
            <li>
              <b>Every bridge is shut</b> until you shoot it open — reach one still standing and you
              crash into it.
            </li>
            <li>
              Tanks, helicopters, patrol boats, cannons, armoured gunboats and drifting mines all
              shoot back. Destroy them for points; the armoured gunboat takes several hits.
            </li>
            <li>
              A hit or an empty tank costs one of your <b>three lives</b>. A moment later you are
              back in the air. The banks are a wall, not a hazard: they only cost speed.
            </li>
            <li>Lose all three lives and the glass shows your score; the best score of the night is kept.</li>
          </ul>
          <p
            className="mt-4 text-right text-[10px] uppercase tracking-[0.24em] text-[#c9973f]/70"
            style={{ fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, monospace" }}
          >
            Close the card to launch
          </p>
        </div>
      </section>
    </div>
  );
}
