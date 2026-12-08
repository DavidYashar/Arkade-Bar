/**
 * Ball skin: a blue sphere with a denser, marbled pattern.
 *
 * The point of the pattern is motion. A flat colour hides rotation completely; a
 * surface with varied density makes the spin legible, so a rolling ball looks like it
 * is rolling rather than sliding.
 */

import * as THREE from "three";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeBallTexture(size = 1024): THREE.CanvasTexture {
  const random = rng(0xba11);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  // Base, with the colour density rising toward the centre of the sheet.
  const base = ctx.createLinearGradient(0, 0, size, size);
  base.addColorStop(0, "#17427a");
  base.addColorStop(0.5, "#2f7fd8");
  base.addColorStop(1, "#123a6b");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Marbled bands: darker where the marble is dense.
  for (let i = 0; i < 26; i++) {
    const y = random() * size;
    const amp = 18 + random() * 46;
    const thickness = 6 + random() * 26;
    ctx.strokeStyle = `rgba(10, 40, 80, ${0.10 + random() * 0.22})`;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 16) {
      const yy = y + Math.sin((x / size) * Math.PI * 2 * (1 + random() * 0.02)) * amp;
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }

  // Lighter veins, for contrast in the other direction.
  for (let i = 0; i < 14; i++) {
    const y = random() * size;
    ctx.strokeStyle = `rgba(160, 210, 255, ${0.05 + random() * 0.12})`;
    ctx.lineWidth = 2 + random() * 6;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 20) {
      const yy = y + Math.sin((x / size) * Math.PI * (1 + random())) * (10 + random() * 30);
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }

  // A few specks, so rotation is readable even at a glance.
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = `rgba(190, 225, 255, ${0.05 + random() * 0.16})`;
    const r = 1 + random() * 3;
    ctx.beginPath();
    ctx.arc(random() * size, random() * size, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 1);
  texture.anisotropy = 4;
  return texture;
}

/**
 * A soft round contact shadow. Real lamp shadows are too diffuse on a bright cloth to
 * read at gameplay distance, so the ball carries its own, drawn flat on the felt.
 */
export function makeShadowTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const r = size / 2;
  const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
  // Broad dark core with a soft edge, like a real ball shadow on cloth.
  grad.addColorStop(0.00, "rgba(0,0,0,0.93)");
  grad.addColorStop(0.42, "rgba(0,0,0,0.89)");
  grad.addColorStop(0.62, "rgba(0,0,0,0.58)");
  grad.addColorStop(0.80, "rgba(0,0,0,0.26)");
  grad.addColorStop(0.92, "rgba(0,0,0,0.08)");
  grad.addColorStop(1.00, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
/**
 * A soft round glow, for the orb's halo and the comet trail behind it. White at the
 * core and gone by the rim, so additive blending leaves no square edge.
 */
export function makeGlowTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const r = size / 2;
  const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0.00, "rgba(255,255,255,1)");
  grad.addColorStop(0.22, "rgba(190,235,255,0.85)");
  grad.addColorStop(0.55, "rgba(90,170,255,0.32)");
  grad.addColorStop(1.00, "rgba(40,110,220,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
/**
 * The oil slick: patches of black that leave the marble showing through, so a stained
 * ball still reads as the same ball. Transparent everywhere the slick is not.
 */
export function makeOilTexture(size = 512): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);

  let seed = 0x9e3779b9;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 34; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const r = 12 + random() * 52;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, "rgba(6,7,9,0.96)");
    grad.addColorStop(0.6, "rgba(10,12,16,0.72)");
    grad.addColorStop(1, "rgba(10,12,16,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Thin runs between the patches, so the coat looks poured rather than spotted.
  for (let i = 0; i < 16; i += 1) {
    ctx.strokeStyle = "rgba(8,9,12,0.55)";
    ctx.lineWidth = 3 + random() * 9;
    ctx.beginPath();
    let x = random() * size;
    let y = random() * size;
    ctx.moveTo(x, y);
    for (let s = 0; s < 6; s += 1) {
      x += (random() - 0.5) * size * 0.35;
      y += (random() - 0.5) * size * 0.35;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}