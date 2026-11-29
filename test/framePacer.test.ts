import { describe, expect, it } from 'vitest';

import { FramePacer } from '../src/games/rescue-boat/framePacer';

describe('game frame pacing', () => {
  it.each([60, 59.94, 90, 120, 144])('keeps approximately 60 draws per second at %s Hz', (refresh) => {
    const pacer = new FramePacer();
    let draws = 0;
    for (let i = 0; i < refresh * 10; i++) {
      // Match the browser's rounded timestamps, including intervals below 16.67 ms.
      if (pacer.shouldDraw(Math.round(i * 10000 / refresh) / 10)) draws++;
    }
    expect(draws).toBeGreaterThanOrEqual(598);
    expect(draws).toBeLessThanOrEqual(602);
  });

  it('renders every available callback on a slow display', () => {
    const pacer = new FramePacer();
    for (let i = 0; i < 120; i++) expect(pacer.shouldDraw(i * 1000 / 30)).toBe(true);
  });

  it('keeps a stable 30 fps fallback on a 60 Hz display', () => {
    const pacer = new FramePacer();
    pacer.setRate(30);
    let draws = 0;
    for (let i = 0; i < 600; i++) {
      if (pacer.shouldDraw(Math.round(i * 10000 / 60) / 10)) draws++;
    }
    expect(draws).toBe(300);
  });

  it('resumes after a stall without catch-up frames', () => {
    const pacer = new FramePacer();
    expect(pacer.shouldDraw(0)).toBe(true);
    expect(pacer.shouldDraw(1000)).toBe(true);
    expect(pacer.shouldDraw(1001)).toBe(false);
    expect(pacer.shouldDraw(1016.6)).toBe(true);
  });

  it('resets the deadline when resuming or changing rate', () => {
    const pacer = new FramePacer();
    pacer.shouldDraw(0);
    pacer.setRate(30);
    expect(pacer.shouldDraw(1)).toBe(true);
    expect(pacer.shouldDraw(17)).toBe(false);
    pacer.setRate(60);
    expect(pacer.shouldDraw(18)).toBe(true);
    pacer.reset();
    expect(pacer.shouldDraw(19)).toBe(true);
  });
});
