import { useEffect, useRef } from 'react';

const ROWS = 11;
const BRICKS_PER_ROW = 11;

/**
 * The end of a run, presented as the wall itself: masonry, cast iron lettering,
 * and a glass brick set into it for the way back in.
 *
 * The panel is built from the same material the game is about, so the result
 * reads as part of the table rather than a dialog laid over it. The glass is the
 * only glass on the screen, which is what makes it the thing to press.
 */
export function EndWall({ won, score, onRestart }: { won: boolean; score: number; onRestart: () => void }) {
  const panel = useRef<HTMLDivElement>(null);

  // Keyboard players land inside the panel. Focus goes to the wall itself, so
  // one Tab reaches the brick without the brick wearing a ring it was not given.
  useEffect(() => {
    panel.current?.focus();
  }, []);

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/72 px-4">
      <div className="endwall-tilt">
        <div
          className="endwall"
          ref={panel}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="endwall-title"
        >
          <div className="endwall-masonry" aria-hidden="true">
            {Array.from({ length: ROWS }, (_, row) => (
              <div className="endwall-row" key={row}>
                {Array.from({ length: BRICKS_PER_ROW }, (_, brick) => (
                  <span
                    className="endwall-brick"
                    key={brick}
                    data-shade={(row * 7 + brick * 3) % 5}
                  />
                ))}
              </div>
            ))}
          </div>

          {!won && (
            <>
              <svg
                className="endwall-crack"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path d="M54 -2 L48 12 L55 21 L45 33 L53 42 L46 56 L56 65 L49 80 L55 102" />
                <path d="M53 42 L71 49 L80 62" />
                <path d="M48 12 L29 19 L20 33" />
                <path d="M46 56 L28 63 L18 76" />
              </svg>
              <div className="endwall-dust" aria-hidden="true">
                {Array.from({ length: 14 }, (_, i) => (
                  <span
                    key={i}
                    style={{
                      left: `${(i * 37) % 100}%`,
                      animationDelay: `${(i % 7) * 0.34}s`,
                      animationDuration: `${2.1 + (i % 5) * 0.36}s`,
                    }}
                  />
                ))}
              </div>
            </>
          )}

          <div className="endwall-face">
            <h2 className="endwall-iron" id="endwall-title">
              {won ? 'You win' : 'You lose'}
            </h2>
            <p className="endwall-score">
              Score <strong>{score.toLocaleString()}</strong>
            </p>
            <button type="button" className="endwall-glass" onClick={onRestart}>
              Play again
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
