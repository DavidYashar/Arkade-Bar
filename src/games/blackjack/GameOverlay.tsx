import { MuteButton } from '@/arcade/MuteButton';
import type { BlackjackState } from './useBlackjack';

const clock = (seconds: number) => {
  const s = Math.max(0, Math.ceil(seconds));
  return `${s} seconds`;
};

const LABEL: Record<string, string> = {
  blackjack: 'Blackjack',
  win: 'Win',
  lose: 'Loss',
  push: 'Draw',
};

const TONE: Record<string, string> = {
  blackjack: 'text-[#e8c877]',
  win: 'text-[#8ee6b0]',
  lose: 'text-[#e08a7a]',
  push: 'text-[#c8d4ca]',
};

export function GameOverlay({
  state,
  onAnswer,
  onLeave,
  onRestart,
}: {
  state: BlackjackState;
  onAnswer: (action: 'hit' | 'stand' | 'double') => void;
  onLeave: () => void;
  onRestart: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4 sm:p-6">
      <div className="flex items-start justify-end">
        <div className="flex items-center gap-4">
          <span className="sr-only" role="timer" aria-label="Time remaining">{clock(state.remaining)}</span>
          <MuteButton />
          <button
            type="button"
            onClick={onLeave}
            className="key-pill pointer-events-auto rounded-full border border-[#3a4a40] bg-black/50 px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-[#b9c8bd] hover:border-[#c9973f]/60 hover:text-[#efe6d6]"
          >
            Stand up
          </button>
        </div>
      </div>

      {state.phase === 'deciding' && (
        <div className="mx-auto flex w-full max-w-md justify-center gap-3">
          <button type="button" onClick={() => onAnswer('hit')} className="key key-cream pointer-events-auto">
            Hit
          </button>
          <button type="button" onClick={() => onAnswer('stand')} className="key key-ink pointer-events-auto">
            Stand
          </button>
        </div>
      )}


    </div>
  );
}
