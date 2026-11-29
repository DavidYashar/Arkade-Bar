import { paintGlow } from './glow';

export const MINE_EXPLOSION_LIFETIME = 1.45;
const GRAVITY = 1_000;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const random = (index: number, salt: number) => {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

/** Deterministic ballistic spray: the same explosion never changes its particles between frames. */
export function mineExplosionFrame(age: number, seed = 0) {
  if (!Number.isFinite(age) || age < 0 || age >= MINE_EXPLOSION_LIFETIME) return null;
  const variant = ((Math.floor(seed) % 8) + 8) % 8;
  const t = age / MINE_EXPLOSION_LIFETIME;
  const jets = Array.from({ length: 7 }, (_, i) => {
    const fan = (i - 3) / 3;
    const elapsed = Math.max(0, age - random(i, variant + 1) * .035);
    const velocity = 430 + 170 * (1 - Math.abs(fan)) + random(i, variant + 2) * 35;
    const progress = clamp(elapsed / (2 * velocity / GRAVITY));
    return {
      x: fan * (75 + random(i, variant + 3) * 35) * elapsed,
      height: Math.max(0, velocity * elapsed - .5 * GRAVITY * elapsed * elapsed),
      width: (10 + random(i, variant + 4) * 10) * Math.sin(Math.PI * progress) ** .7,
      alpha: (1 - progress) ** .75,
    };
  });
  const particles = Array.from({ length: 34 }, (_, i) => {
    const debris = i >= 28;
    const theta = i * 2.39996 + random(i, variant + 5) * .5;
    const velocity = debris ? 180 + random(i, variant + 6) * 100 : 220 + random(i, variant + 6) * 230;
    const speed = debris ? 45 + random(i, variant + 7) * 55 : 70 + random(i, variant + 7) * 110;
    const flight = 2 * velocity / GRAVITY;
    const elapsed = Math.min(age, flight);
    const height = Math.max(0, velocity * elapsed - .5 * GRAVITY * elapsed * elapsed);
    return {
      x: Math.cos(theta) * speed * elapsed,
      y: Math.sin(theta) * speed * elapsed * .32 - height,
      velocityY: Math.sin(theta) * speed * .32 - velocity + GRAVITY * elapsed,
      size: debris ? 2 + random(i, variant + 8) * 2 : 1.4 + random(i, variant + 8) * 2.2,
      impactAge: age - flight,
      rotation: theta + age * (debris ? 9 : 0), debris,
    };
  });
  return {
    flash: Math.max(0, 1 - age / .14),
    foam: (1 - t) ** 1.5,
    radius: 10 + 125 * (1 - Math.exp(-age * 2.4)),
    jets, particles,
  };
}

let mist: HTMLCanvasElement | undefined;
function mistSprite() {
  if (mist) return mist;
  mist = document.createElement('canvas'); mist.width = mist.height = 96;
  const ctx = mist.getContext('2d')!;
  const light = ctx.createRadialGradient(48, 48, 2, 48, 48, 48);
  light.addColorStop(0, 'rgba(246,255,255,.8)');
  light.addColorStop(.35, 'rgba(212,242,247,.65)');
  light.addColorStop(.7, 'rgba(162,216,230,.22)');
  light.addColorStop(1, 'rgba(162,216,230,0)');
  ctx.fillStyle = light; ctx.fillRect(0, 0, 96, 96);
  return mist;
}

export function drawMineExplosion(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, age: number, seed: number) {
  const frame = mineExplosionFrame(age, seed);
  if (!frame || scale <= 0) return;
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.lineCap = 'round';
  // A small hot pressure flash gives the impact weight without a lingering fireball.
  if (frame.flash > 0) paintGlow(ctx, 0, 0, 34 + (1 - frame.flash) * 22, 'flash', frame.flash);
  ctx.fillStyle = `rgba(14,55,65,${frame.foam * .18})`;
  ctx.beginPath(); ctx.ellipse(0, 2, frame.radius * .65, frame.radius * .24, 0, 0, Math.PI * 2); ctx.fill();
  // Broken, irregular foam arcs instead of perfectly uniform concentric circles.
  for (let ring = 0; ring < 2; ring++) {
    const radius = frame.radius * (ring ? .72 : 1);
    for (let i = 0; i < 10; i++) {
      const angle = i * Math.PI / 5 + ring * .19;
      ctx.strokeStyle = `rgba(${ring ? '239,253,251' : '188,232,240'},${frame.foam * (ring ? .7 : .45)})`;
      ctx.lineWidth = (ring ? 2.5 : 1.5) + frame.foam * 2;
      ctx.beginPath(); ctx.ellipse(0, 0, radius, radius * .37, 0, angle, angle + .25 + random(i, ring) * .22); ctx.stroke();
    }
  }
  const puff = mistSprite();
  for (const jet of frame.jets) {
    if (jet.height < 1 || jet.width < .2) continue;
    ctx.fillStyle = `rgba(159,216,231,${jet.alpha * .32})`;
    ctx.beginPath(); ctx.moveTo(-jet.width * .4, 2);
    ctx.bezierCurveTo(jet.x * .2 - jet.width, -jet.height * .35, jet.x - jet.width, -jet.height * .85, jet.x, -jet.height);
    ctx.bezierCurveTo(jet.x + jet.width, -jet.height * .85, jet.x * .2 + jet.width, -jet.height * .35, jet.width * .4, 2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(241,254,255,${jet.alpha * .58})`; ctx.lineWidth = Math.max(1, jet.width * .2);
    ctx.beginPath(); ctx.moveTo(jet.x * .12, -3); ctx.quadraticCurveTo(jet.x * .3, -jet.height * .58, jet.x, -jet.height); ctx.stroke();
    ctx.save(); ctx.globalAlpha *= jet.alpha;
    const radius = jet.width * 1.7;
    ctx.drawImage(puff, jet.x - radius, -jet.height - radius * .6, radius * 2, radius * 1.4);
    ctx.drawImage(puff, jet.x - radius * 1.3, -jet.height + radius * .3, radius * 2.6, radius * 1.6);
    ctx.restore();
  }
  for (const particle of frame.particles) {
    if (particle.impactAge >= 0) {
      const fade = Math.max(0, 1 - particle.impactAge / .3);
      if (!fade) continue;
      ctx.strokeStyle = `rgba(220,248,248,${fade * .55})`; ctx.lineWidth = 1;
      const radius = 1 + particle.impactAge * 26;
      ctx.beginPath(); ctx.ellipse(particle.x, particle.y, radius, radius * .38, 0, 0, Math.PI * 1.65); ctx.stroke();
    } else if (particle.debris) {
      ctx.save(); ctx.translate(particle.x, particle.y); ctx.rotate(particle.rotation);
      ctx.fillStyle = '#304448'; ctx.fillRect(-particle.size, -particle.size * .4, particle.size * 2, particle.size);
      ctx.strokeStyle = 'rgba(200,216,201,.65)'; ctx.lineWidth = .8;
      ctx.beginPath(); ctx.moveTo(-particle.size, -particle.size * .4); ctx.lineTo(particle.size, -particle.size * .4); ctx.stroke(); ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(235,253,255,.85)'; ctx.lineWidth = particle.size;
      const tail = Math.max(-6, Math.min(6, particle.velocityY * .014));
      ctx.beginPath(); ctx.moveTo(particle.x, particle.y - tail); ctx.lineTo(particle.x, particle.y + tail * .3); ctx.stroke();
    }
  }
  ctx.restore();
}
