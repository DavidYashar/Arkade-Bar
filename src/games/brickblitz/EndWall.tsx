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
export function EndWall({ won, onRestart }: { won: boolean; onRestart: () => void }) {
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

          <div className="endwall-face">
            <h2 className="endwall-iron" id="endwall-title">
              {won ? 'You win' : 'You lose'}
            </h2>
            <button type="button" className="endwall-glass" onClick={onRestart}>
              Play again
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
