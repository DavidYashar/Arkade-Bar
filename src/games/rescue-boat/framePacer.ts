/** Keep the deadline's remainder instead of throwing away early browser frames. */
export class FramePacer {
  private next: number | null = null;
  private fps: 30 | 60 = 60;

  get rate(): 30 | 60 { return this.fps; }

  setRate(fps: 30 | 60) {
    if (fps === this.fps) return;
    this.fps = fps;
    this.reset();
  }

  reset() { this.next = null; }

  shouldDraw(now: number): boolean {
    const interval = 1000 / this.fps;
    // rAF timestamps are rounded; half a millisecond tolerates that jitter without
    // accepting the intervening callbacks of a 120/144 Hz display.
    const tolerance = 0.5;
    if (this.next === null) {
      this.next = now + interval;
      return true;
    }
    if (now + tolerance < this.next) return false;
    this.next += interval;
    // A stall must not trigger a burst of catch-up renders.
    if (this.next < now + tolerance) this.next = now + interval;
    return true;
  }
}
