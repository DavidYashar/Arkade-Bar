/**
 * Sound effects for the parlour table.
 *
 * Played as plain <audio> elements rather than through a Web Audio graph. The pinball
 * cabinet does the same and it is the reason its sound always works: an AudioContext can
 * stay suspended for the whole visit if the browser decides the page has not had a real
 * gesture yet, while a media element is allowed to start the moment the first click
 * happens — and it is the same engine that plays the jukebox.
 */

const STORAGE_KEY = 'arkade-bar:muted';

const SAMPLES: Record<string, string> = {
  slide: '/sound/card-slide.mp3',
  pawn: '/sound/pawn-move.mp3',
  deal: '/sound/deal.mp3',
  place: '/sound/place.mp3',
  tap: '/sound/tap.mp3',
};

const elements = new Map<string, HTMLAudioElement>();
/** Elements waiting to be reused, so a fast run of sounds does not cut each other off. */
const spare = new Map<string, HTMLAudioElement[]>();

export function isMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // a private window can refuse storage; the switch still works for this visit
  }
}

function elementFor(name: string): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  const url = SAMPLES[name];
  if (!url) return null;

  let element = elements.get(name);
  if (!element) {
    element = new Audio(url);
    element.preload = 'auto';
    elements.set(name, element);
  }
  return element;
}

/** Browsers allow audio after a gesture; warming the elements costs nothing. */
let primed: Set<string> | null = null;
export function unlockSfx(): void {
  primed ??= new Set();
  for (const name of Object.keys(SAMPLES)) {
    const element = elementFor(name);
    if (!element || primed.has(name)) continue;
    primed.add(name);
    // A muted play forces the browser to fetch and decode the sample straight away, so
    // the first real card does not arrive silent and late while the file loads.
    try {
      element.muted = true;
      element.currentTime = 0;
      const started = element.play();
      const done = () => {
        element.pause();
        element.currentTime = 0;
        element.muted = false;
      };
      if (started && typeof started.then === 'function') {
        started.then(done).catch(() => {
          element.muted = false;
          primed?.delete(name);
        });
      } else {
        done();
      }
    } catch {
      primed.delete(name);
    }
  }
}

/** Everything is local and small: resolving means the files are requested. */
export async function prepareSfx(): Promise<void> {
  unlockSfx();
}

export function play(name: 'slide' | 'pawn' | 'deal' | 'place' | 'tap', gain = 1): void {
  if (isMuted()) return;
  if (typeof window === 'undefined') return;

  const base = elementFor(name);
  if (!base) return;

  // Use the loaded element itself when nothing is waiting: a clone starts empty and has
  // to fetch and decode the file again, which is what delayed the very first card.
  const voice = spare.get(name)?.pop() ?? base;
  voice.volume = Math.max(0, Math.min(1, gain));
  voice.currentTime = 0;

  const keep = () => {
    const pool = spare.get(name) ?? [];
    if (pool.length < 4 && !pool.includes(voice)) pool.push(voice);
    spare.set(name, pool);
  };

  try {
    const started = voice.play();
    if (started && typeof started.then === 'function') {
      started.then(keep).catch(() => {
        // the browser refused before a gesture; the next click will allow it
        keep();
      });
    } else {
      keep();
    }
  } catch {
    keep();
  }
}

if (typeof window !== 'undefined') {
  // a tiny probe so the sound can be checked from the console: __audio()
  (window as unknown as { __audio?: () => unknown }).__audio = () => ({
    muted: isMuted(),
    loaded: [...elements.keys()],
    queued: [...spare.keys()].map((name) => `${name}:${spare.get(name)!.length}`),
  });
  // warm the samples after the page has settled
  window.setTimeout(() => unlockSfx(), 400);
}

export const playSlide = (gain = 0.7) => play('slide', gain);
export const playPawn = (gain = 0.7) => play('pawn', gain);
export const playDeal = (gain = 0.7) => play('deal', gain);
export const playPlace = (gain = 0.6) => play('place', gain);
export const playTap = (gain = 0.5) => play('tap', gain);
