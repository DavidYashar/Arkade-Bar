/**
 * Every glow in the game, baked once.
 *
 * A radial gradient is expensive to build and fill, and an explosion builds several of
 * them per frame. These are painted into small canvases on first use and then drawn as
 * images, which is one blit each.
 */
export type GlowKind = 'fire' | 'ember' | 'bullet' | 'flash';

const sprites = new Map<GlowKind, HTMLCanvasElement>();

const size = 128;

function sprite(kind: GlowKind): HTMLCanvasElement {
  const found = sprites.get(kind);
  if (found) return found;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
  if (kind === 'fire') {
    gradient.addColorStop(0, 'rgba(255, 255, 236, 1)');
    gradient.addColorStop(.35, 'rgba(255, 196, 92, .8)');
    gradient.addColorStop(.72, 'rgba(255, 96, 34, .42)');
    gradient.addColorStop(1, 'rgba(120, 32, 12, 0)');
  } else if (kind === 'ember') {
    gradient.addColorStop(0, 'rgba(255, 226, 170, 1)');
    gradient.addColorStop(.45, 'rgba(255, 150, 70, .8)');
    gradient.addColorStop(1, 'rgba(255, 90, 30, 0)');
  } else if (kind === 'bullet') {
    gradient.addColorStop(0, 'rgba(255, 176, 96, .55)');
    gradient.addColorStop(.5, 'rgba(255, 132, 52, .28)');
    gradient.addColorStop(1, 'rgba(255, 110, 40, 0)');
  } else {
    gradient.addColorStop(0, 'rgba(255, 255, 246, 1)');
    gradient.addColorStop(.5, 'rgba(255, 240, 200, .6)');
    gradient.addColorStop(1, 'rgba(255, 220, 160, 0)');
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  sprites.set(kind, canvas);
  return canvas;
}

/** Draw one glow centred on a point. Returns the radius actually covered. */
export function paintGlow(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number,
  kind: GlowKind, alpha = 1) {
  if (radius <= 0 || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.drawImage(sprite(kind), x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}
