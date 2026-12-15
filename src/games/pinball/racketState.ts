/**
 * The racket hand-off, written by the physics loop and read by the artwork each frame.
 * A plain object rather than React state, because it changes every frame.
 */
export const racketState = {
  /** Which racket swallowed the ball, or null when both are empty. */
  from: null as number | null,
  /** When it happened, in performance.now() milliseconds. */
  since: 0,
  /** How long the ball takes to sink, in seconds. */
  sink: 0.5,
  /** How long the far racket waits before it opens, in seconds. */
  hatch: 0.5,
};
