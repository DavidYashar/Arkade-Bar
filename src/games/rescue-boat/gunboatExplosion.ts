import { paintGlow } from './glow';

export const GUNBOAT_EXPLOSION_LIFETIME = 2.2;
const random = (i: number) => {
  const n = Math.sin(i * 127.1 + 78.23) * 43758.5453;
  return n - Math.floor(n);
};

export function gunboatExplosionFrame(age: number) {
  if (!Number.isFinite(age) || age < 0 || age >= GUNBOAT_EXPLOSION_LIFETIME) return null;
  return {
    flash: Math.max(0, 1 - age / .13),
    hull: Math.max(0, 1 - age / .65),
    foam: Math.max(0, 1 - age / 1.6),
    smoke: Math.min(1, age / .2) * Math.max(0, 1 - age / GUNBOAT_EXPLOSION_LIFETIME),
    fragments: Array.from({ length: 12 }, (_, i) => {
      const angle = i * 2.39996;
      const speed = 75 + random(i) * 125;
      const up = 120 + random(i + 20) * 150;
      const flight = 2 * up / 650;
      const t = Math.min(age, flight);
      return { x: Math.cos(angle) * speed * t, y: Math.sin(angle) * speed * t * .28 - up * t + 325 * t * t,
        rotation: angle + t * (i % 2 ? 7 : -6), size: 4 + random(i + 40) * 6, impact: age - flight };
    }),
  };
}

let smokeSprite: HTMLCanvasElement | undefined;
function smoke() {
  if (smokeSprite) return smokeSprite;
  smokeSprite = document.createElement('canvas');
  smokeSprite.width = smokeSprite.height = 96;
  const ctx = smokeSprite.getContext('2d')!;
  const gradient = ctx.createRadialGradient(48, 48, 4, 48, 48, 48);
  gradient.addColorStop(0, 'rgba(39,43,40,.85)');
  gradient.addColorStop(.45, 'rgba(55,57,50,.7)');
  gradient.addColorStop(.8, 'rgba(81,82,72,.3)');
  gradient.addColorStop(1, 'rgba(95,96,82,0)');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 96, 96);
  return smokeSprite;
}

/** Heavy hull breakup, staggered ammunition flashes, and a lingering smoke column. */
export function drawGunboatExplosion(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, age: number) {
  const frame = gunboatExplosionFrame(age);
  if (!frame || scale <= 0) return;
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.lineCap = 'round';
  // The blast spreads across the water while the fire climbs above the hull.
  if (frame.foam > 0) {
    ctx.strokeStyle = `rgba(218,239,226,${frame.foam * .65})`; ctx.lineWidth = 2 + frame.foam * 3;
    const radius = 25 + 160 * (1 - Math.exp(-age * 3));
    for (let i = 0; i < 9; i++) {
      ctx.beginPath(); ctx.ellipse(0, 8, radius, radius * .29, 0, i * .7, i * .7 + .4); ctx.stroke();
    }
  }
  // A split, scorched hull remains visible briefly beneath the blast.
  if (frame.hull > 0) {
    ctx.save(); ctx.globalAlpha *= frame.hull;
    for (const side of [-1, 1]) {
      ctx.save(); ctx.translate(side * age * 27, age * 25); ctx.rotate(side * age * .8);
      ctx.fillStyle = '#29342d'; ctx.strokeStyle = '#b2a377'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(side * 3, -46); ctx.lineTo(side * 27, -19);
      ctx.lineTo(side * 24, 34); ctx.lineTo(side * 4, 36); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
  // Soft smoke is cached once; no per-frame gradients or blur filters.
  const sprite = smoke();
  for (let i = 0; i < 8; i++) {
    const elapsed = Math.max(0, age - i * .045);
    const radius = 18 + elapsed * (24 + random(i + 60) * 13);
    const px = Math.sin(i * 2.4) * (10 + elapsed * 15) + elapsed * 18;
    const py = -12 - elapsed * (35 + i * 9);
    ctx.save(); ctx.globalAlpha *= frame.smoke * .85;
    ctx.drawImage(sprite, px - radius, py - radius, radius * 2, radius * 2); ctx.restore();
  }
  for (let i = 0; i < 5; i++) {
    const delay = [0, .06, .12, .25, .38][i] ?? 0;
    const elapsed = age - delay;
    if (elapsed < 0 || elapsed > .55) continue;
    const heat = (1 - elapsed / .55) ** 1.5;
    const px = Math.sin(i * 4.1) * (18 + elapsed * 25);
    const py = -8 - elapsed * (75 + i * 14);
    paintGlow(ctx, px, py, 20 + Math.sin(elapsed / .55 * Math.PI) * 42, 'fire', heat);
    paintGlow(ctx, px, py, 10 + elapsed * 16, 'flash', heat * .7);
  }
  if (frame.flash > 0) {
    paintGlow(ctx, 0, -8, 85, 'flash', frame.flash);
    ctx.save(); ctx.globalAlpha *= frame.flash; ctx.scale(1, .2);
    paintGlow(ctx, 0, 0, 160, 'flash', .7); ctx.restore();
  }
  for (const piece of frame.fragments) {
    if (piece.impact >= 0) {
      const fade = Math.max(0, 1 - piece.impact / .25);
      if (!fade) continue;
      ctx.strokeStyle = `rgba(227,246,237,${fade * .7})`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(piece.x, piece.y + 8, 2 + piece.impact * 32, 1 + piece.impact * 10, 0, 0, Math.PI * 2); ctx.stroke();
      continue;
    }
    ctx.save(); ctx.translate(piece.x, piece.y); ctx.rotate(piece.rotation);
    ctx.fillStyle = '#3e4b3a'; ctx.strokeStyle = '#c2b68d'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-piece.size, -piece.size * .4); ctx.lineTo(piece.size * .8, -piece.size * .6);
    ctx.lineTo(piece.size, piece.size * .4); ctx.lineTo(-piece.size * .65, piece.size * .55); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (age < .35) paintGlow(ctx, -piece.size, 0, piece.size * 2, 'ember', 1 - age / .35);
    ctx.restore();
  }
  ctx.restore();
}
