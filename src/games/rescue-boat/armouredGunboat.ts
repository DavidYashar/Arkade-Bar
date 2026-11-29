export const GUNBOAT_HP = 3;
export const GUNBOAT_SCORE = 350;
export const GUNBOAT_BRIDGE_LEAD = 450;
export const GUNBOAT_CLEARANCE = 60;
export const GUNBOAT_BARREL_LENGTH = 58;
// Side/forward hull coordinates, shared by drawing and directional hit testing.
const HULL = [[-22, -44], [22, -44], [28, 16], [0, 54], [-28, 16]] as const;

export type Heading = { x: number; z: number };
type Point = { x: number; z: number };
type Hull = Point & { hullHeading?: Heading };

/** Trace the swept round against the actual hull; only the entry face decides armour. */
export function armouredHullHit(start: Point, end: Point, hull: Hull): { t: number; face: 'bow' | 'side' | 'stern' } | null {
  const heading = hull.hullHeading ?? { x: 0, z: -1 };
  const length = Math.hypot(heading.x, heading.z);
  const forward = length > 1e-6 ? { x: heading.x / length, z: heading.z / length } : { x: 0, z: -1 };
  const right = { x: -forward.z, z: forward.x };
  const local = (point: Point, axis: Heading) => (point.x - hull.x) * axis.x + (point.z - hull.z) * axis.z;
  const from = { x: local(start, right), y: local(start, forward) };
  const delta = { x: local(end, right) - from.x, y: local(end, forward) - from.y };
  let enter = 0, leave = 1;
  let face: 'bow' | 'side' | 'stern' = 'bow';
  for (let i = 0; i < HULL.length; i++) {
    const a = HULL[i]!, b = HULL[(i + 1) % HULL.length]!;
    const nx = b[1] - a[1], ny = a[0] - b[0];
    const distance = (from.x - a[0]) * nx + (from.y - a[1]) * ny;
    const rate = delta.x * nx + delta.y * ny;
    if (Math.abs(rate) < 1e-8) {
      if (distance > 1e-8) return null;
      continue;
    }
    const t = -distance / rate;
    if (rate < 0) {
      const entryFace = i === 0 ? 'stern' : i === 2 || i === 3 ? 'bow' : 'side';
      if (t > enter + 1e-8 || (Math.abs(t - enter) <= 1e-8 && entryFace === 'bow')) {
        enter = t;
        face = entryFace;
      }
    } else {
      leave = Math.min(leave, t);
    }
    if (enter > leave || leave < 0 || enter > 1) return null;
  }
  return { t: enter, face };
}

/** A simple bevelled steel hull, unmistakable bow plate and twin cannon barrels. */
export function drawArmouredGunboat(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number,
  hullAngle: number, gunAngle: number, boat: { hp: number; flash?: number; armourFlash?: number }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.rotate(hullAngle);
  ctx.strokeStyle = 'rgba(218,244,235,.4)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-15, -38); ctx.lineTo(-25, -72); ctx.moveTo(15, -38); ctx.lineTo(25, -72); ctx.stroke();
  ctx.fillStyle = 'rgba(8,20,23,.35)';
  ctx.beginPath(); ctx.ellipse(4, 8, 34, 48, 0, 0, Math.PI * 2); ctx.fill();
  const hull = ctx.createLinearGradient(-28, 0, 28, 0);
  hull.addColorStop(0, '#242f34'); hull.addColorStop(.35, '#87918b'); hull.addColorStop(1, '#35464a');
  ctx.fillStyle = hull; ctx.strokeStyle = '#15282d'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(HULL[0][0], HULL[0][1]);
  for (const point of HULL.slice(1)) ctx.lineTo(point[0], point[1]);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = boat.hp === 1 ? '#42463b' : '#52635a';
  ctx.fillRect(-19, -31, 38, 55);
  // Warm side rails and an exposed stern distinguish the weak faces from the plate.
  ctx.fillStyle = '#b6764d'; ctx.fillRect(-26, -22, 4, 37); ctx.fillRect(22, -22, 4, 37);
  ctx.fillStyle = '#d28a50'; ctx.fillRect(-16, -39, 32, 5);
  ctx.fillStyle = '#21383e'; ctx.fillRect(-12, -27, 24, 10);
  ctx.fillStyle = '#96b1ac'; ctx.fillRect(-10, -26, 8, 3); ctx.fillRect(2, -26, 8, 3);
  const plate = ctx.createLinearGradient(0, 16, 0, 54);
  plate.addColorStop(0, boat.armourFlash ? '#fff2bd' : '#bec6bf');
  plate.addColorStop(.4, '#839795'); plate.addColorStop(1, '#35494d');
  ctx.fillStyle = plate;
  ctx.beginPath(); ctx.moveTo(-28, 16); ctx.lineTo(28, 16); ctx.lineTo(0, 54); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#d5bb75'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-24, 21); ctx.lineTo(0, 48); ctx.lineTo(24, 21); ctx.stroke();
  ctx.strokeStyle = '#536b6a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, 18); ctx.lineTo(0, 52); ctx.stroke();
  ctx.fillStyle = '#e0e2ce'; for (const px of [-17, 17]) { ctx.beginPath(); ctx.arc(px, 24, 2, 0, Math.PI * 2); ctx.fill(); }
  if (boat.armourFlash) {
    ctx.strokeStyle = '#ffdf94'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-4, 50); ctx.lineTo(-15, 64); ctx.moveTo(4, 50); ctx.lineTo(15, 64); ctx.stroke();
  }
  ctx.restore();

  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.rotate(gunAngle);
  ctx.fillStyle = '#263a3c'; ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#88988d'; ctx.beginPath(); ctx.arc(-2, -2, 11, 0, Math.PI * 2); ctx.fill();
  for (const px of [-10, 10]) {
    ctx.fillStyle = '#1e3034'; ctx.fillRect(px - 3, 3, 6, GUNBOAT_BARREL_LENGTH - 3);
    ctx.fillStyle = '#a7b5ab'; ctx.fillRect(px - 1, 5, 2, GUNBOAT_BARREL_LENGTH - 9);
    ctx.fillStyle = '#13292e'; ctx.fillRect(px - 4, GUNBOAT_BARREL_LENGTH - 4, 8, 6);
    if (boat.flash) {
      ctx.fillStyle = '#ffe3a0'; ctx.beginPath(); ctx.ellipse(px, GUNBOAT_BARREL_LENGTH + 7, 5, 9, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}
