import { useEffect, useRef, useState } from 'react';
import { useTexture } from '@react-three/drei';

const ROLL_MS = 420;

/** The physical roll lies lengthwise against the table rail. */
export function ScrollSpindle() {
  const walnut = useTexture('/textures/floor-walnut.webp');

  return (
    <group rotation={[0, 0, Math.PI / 2]}>
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[.024, .024, .83, 32]} />
        <meshStandardMaterial map={walnut} color="#8a5633" roughness={.42} />
      </mesh>
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[.031, .031, .82, 64, 1, true, -.48, Math.PI * 2 - .34]} />
        <meshStandardMaterial color="#d4b783" roughness={.92} />
      </mesh>
      {/* The inner sleeve is visible through the feed slot in the outer roll. */}
      <mesh receiveShadow>
        <cylinderGeometry args={[.027, .027, .80, 40]} />
        <meshStandardMaterial color="#4a3220" roughness={.92} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[0, side * .373, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[.035, .035, .024, 32]} />
            <meshStandardMaterial color="#b68a43" metalness={.78} roughness={.31} />
          </mesh>
          <mesh position={[0, side * .425, 0]} castShadow>
            <sphereGeometry args={[.03, 20, 12]} />
            <meshStandardMaterial map={walnut} color="#80502c" roughness={.38} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

type ScrollPageProps = {
  page: 'rules' | 'win' | 'lose';
  home: number;
  captures: number;
  homeGoal: number;
  captureGoal: number;
  onClose: () => void;
};

export function MatchScroll({ page, ...props }: Omit<ScrollPageProps, 'page'> & { page: ScrollPageProps['page'] | null }) {
  return (
    <div
      className="pointer-events-none relative w-[min(52rem,calc(100vw_-_2rem))] -translate-y-1/2"
      style={{ height: 'calc(var(--scroll-h, 20rem) + 12rem)' }}
    >
      {page && <ScrollPage key={page} page={page} {...props} />}
    </div>
  );
}

function ScrollPage({ page, home, captures, homeGoal, captureGoal, onClose }: ScrollPageProps) {
  const [open, setOpen] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<number | null>(null);
  const title = page === 'rules' ? 'House Rules' : page === 'win' ? 'You Are the Winner' : 'You Are the Loser';

  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        setOpen(true);
        closeButton.current?.focus({ preventScroll: true });
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    };
  }, []);

  function close() {
    if (closeTimer.current !== null) return;
    setOpen(false);
    closeTimer.current = window.setTimeout(onClose, ROLL_MS);
  }

  return (
      <section
      aria-label={title}
      className={`pointer-events-auto h-full overflow-y-auto rounded-md border border-[#ae8149] bg-[#ecdbb4] px-7 py-6 font-serif text-[#39261a] shadow-[0_12px_28px_#170d09b3] transition-[clip-path] ease-in-out motion-reduce:transition-none ${
        page === 'rules' ? '' : 'flex flex-col items-center justify-center text-center'
      }`}
      style={{
        clipPath: open ? 'inset(0 0% 0 0 round 6px)' : 'inset(0 100% 0 0 round 6px)',
        transitionDuration: `${ROLL_MS}ms`,
        backgroundImage: [
          'linear-gradient(90deg, #57311862, #c59b5460 2%, transparent 8%, #fff9df65 48%, #ac773d52)',
          'radial-gradient(ellipse at 65% 34%, #fff4d3 18%, transparent 72%)',
          'repeating-linear-gradient(96deg, #5c361307 0 1px, transparent 1px 4px)',
          'repeating-linear-gradient(5deg, #80582a08 0 1px, transparent 1px 5px)',
        ].join(', '),
        boxShadow: 'inset 0 0 0 3px #c69a5660, inset 0 0 25px #8b572c44, 0 12px 28px #170d09b3',
      }}
    >
      <button
        ref={closeButton}
        type="button"
        aria-label="Close scroll"
        onClick={close}
        className="absolute right-2 top-2 grid size-9 place-items-center rounded-full border border-[#86602e] bg-[#caa668] text-xl leading-none hover:bg-[#e1c48b] focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        ×
      </button>
      {page === 'rules' ? (
        <>
          <h2 className="mb-3 pr-8 text-3xl font-bold">House Rules</h2>
          <div
            className="space-y-2 border-t border-[#ae8149]/60 pt-3 text-[13px] leading-[1.55]"
            style={{ fontFamily: "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif" }}
          >
            <p>
              Two games share one table: blackjack on the felt, checkers on the oak. Every
              hand you play on the cards buys a move on the board.
            </p>
            <ul className="space-y-2">
              <li>Hit draws a card, Stand keeps your total, and going over 21 busts the hand. The higher total wins; equal totals are a draw.</li>
              <li>You have 30 seconds a turn for the card play and the checker move together. The clock above the table counts it down: run out while deciding and the hand stands itself, run out owing a move and the move is burnt.</li>
              <li>The two numbers beside the gold divider are the hand totals: the dealer's above, yours below.</li>
              <li>The panels at the top and bottom of the board show the race of each side: four gold lamps for checkers home, four red lamps for captures. Top is the dealer, bottom is yours.</li>
              <li>The dealer plays for itself — it draws when the shoe favours it, and stands when it is ahead.</li>
              <li>Win a hand and you move one brown checker; lose it and the dealer moves an ivory one. A draw moves nothing.</li>
              <li>Checkers move one square straight or diagonally forward. Landing on an opposing checker captures it.</li>
              <li>The first side to have {homeGoal} checkers home or {captureGoal} captured wins the match — either one takes it.</li>
              <li>Close the scroll to deal the first hand.</li>
            </ul>
          </div>
        </>
      ) : (
        <>
          <h2 className={`text-5xl font-bold tracking-tight ${page === 'win' ? 'text-[#225534]' : 'text-[#86352c]'}`}>
            {title}
          </h2>
          <p className="mt-4 max-w-xl text-base">
            {page === 'win'
              ? 'You got four checkers home or four captures first.'
              : 'The dealer got four checkers home or four captures first.'}
          </p>
          <div className="mt-6 w-full max-w-xl border-t border-[#ae8149]/60 pt-4">
            <p className="text-xs uppercase tracking-widest">Your final score</p>
            <dl className="mt-3 grid grid-cols-2 gap-8">
              <div><dt className="text-sm">Home</dt><dd className="text-4xl font-bold">{home}/{homeGoal}</dd></div>
              <div><dt className="text-sm">Captures</dt><dd className="text-4xl font-bold">{captures}/{captureGoal}</dd></div>
            </dl>
          </div>
        </>
      )}
    </section>
  );
}
