/**
 * The river, painted rather than computed.
 *
 * Everything here is 2D canvas: two bank bands, the water between them, foam at the
 * edges and the islands. No WebGL surface and no per-frame compositing, which is what
 * makes it cheap on a phone. The geometry still comes from the same rows and projection
 * the rest of the game uses, so the river bends exactly as it did.
 */
import { islandsBetween, islandBanks, riverAt } from './river';
import { bankAt, type RiverRow } from './riverbankView';

type Point = [number, number];
type Project = (x: number, depth: number, height?: number) => Point;

function bounds(points: Point[]): [number, number, number, number] {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

/** Soft light streaks for the surface, made once. */
let crest: HTMLCanvasElement | null = null;

function crestTile(): HTMLCanvasElement {
  if (crest) return crest;
  const tile = document.createElement('canvas');
  tile.width = 256;
  tile.height = 256;
  const c = tile.getContext('2d')!;
  c.clearRect(0, 0, 256, 256);
  c.lineCap = 'round';
  for (let i = 0; i < 26; i += 1) {
    const x = ((i * 97) % 256) + 8;
    const y = (i * 61) % 256;
    const length = 18 + (i * 37) % 46;
    c.strokeStyle = i % 3 === 0 ? 'rgba(226,246,240,0.5)' : 'rgba(200,232,226,0.28)';
    c.lineWidth = i % 4 === 0 ? 2.2 : 1.2;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + 6, y + length / 2, x + 2, y + length);
    c.stroke();
  }
  crest = tile;
  return tile;
}

/**
 * Paint the surface texture as if it lay on the ground.
 *
 * Each band of rows samples the texture at the world distance of that band, so a feature
 * moves at the same speed as the bank beside it: fast near the camera, slow at the
 * horizon. A flat phase would move at one speed for the whole screen, which is what made
 * the grass outrun the water.
 */
function drawSurface(ctx: CanvasRenderingContext2D, project: Project, rows: RiverRow[],
  tile: HTMLCanvasElement, width: number, perPixel: number, alpha: number) {
  const tileWidth = tile.width;
  const tileHeight = tile.height;
  const step = 4;
  ctx.save();
  ctx.globalAlpha = alpha;
  for (let i = 0; i + step < rows.length; i += step) {
    const far = rows[i]!;
    const near = rows[i + step]!;
    const yTop = project(far.river.center, far.depth)[1];
    const yBottom = project(near.river.center, near.depth)[1];
    if (yBottom - yTop < 0.4) continue;
    const span = (far.z - near.z) * perPixel;
    if (span < 0.5) continue;
    let source = ((-(far.z * perPixel)) % tileHeight + tileHeight) % tileHeight;
    let remaining = span;
    let destY = yTop;
    while (remaining > 0.25) {
      const take = Math.min(tileHeight - source, remaining);
      const destHeight = (take / span) * (yBottom - yTop);
      for (let x = -tileWidth; x < width + tileWidth; x += tileWidth) {
        ctx.drawImage(tile, 0, source, tileWidth, take, x, destY, tileWidth, destHeight);
      }
      destY += destHeight;
      remaining -= take;
      source = 0;
    }
  }
  ctx.restore();
}

function hash(z: number, salt: number): number {
  const value = Math.sin(z * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function grassGradient(ctx: CanvasRenderingContext2D, top: number, bottom: number) {
  const grass = ctx.createLinearGradient(0, top, 0, bottom);
  grass.addColorStop(0, '#8cb964');
  grass.addColorStop(.5, '#6fa253');
  grass.addColorStop(1, '#5a8b45');
  return grass;
}

function grassTuft(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, pick: number) {
  ctx.fillStyle = pick > .7 ? 'rgba(158, 198, 118, 0.5)' : 'rgba(70, 112, 56, 0.42)';
  for (let blade = -1; blade <= 1; blade++) {
    const lean = blade * size * .55;
    ctx.beginPath();
    ctx.moveTo(x + lean, y - size * 1.7);
    ctx.lineTo(x + lean - size * .24, y + size * .1);
    ctx.lineTo(x + lean + size * .24, y + size * .1);
    ctx.closePath();
    ctx.fill();
  }
}

function bankBand(ctx: CanvasRenderingContext2D, side: -1 | 1, rows: RiverRow[], width: number,
  project: Project, distance: number, range: number) {
  const inner: Point[] = [];
  const outer: Point[] = [];
  for (const row of rows) {
    const shore = row.river.center + side * row.river.half;
    const bank = bankAt(row.z, side, shore);
    inner.push(project(shore, row.depth));
    outer.push(project(shore + side * bank.width, row.depth, bank.rise));
  }
  const edge = side < 0 ? -24 : width + 24;
  const rim: Point[] = rows.map((row) => [edge, project(row.river.center, row.depth)[1]]);
  const top = rim[0]![1];
  const bottom = rim[rim.length - 1]![1];

  // Far ground is lighter: three bands read as distance with no texture at all.
  const grass = grassGradient(ctx, top, bottom);
  ctx.beginPath();
  ctx.moveTo(outer[0]![0], outer[0]![1]);
  for (const point of outer) ctx.lineTo(point[0], point[1]);
  for (let i = rim.length - 1; i >= 0; i -= 1) ctx.lineTo(rim[i]![0], rim[i]![1]);
  ctx.closePath();
  ctx.fillStyle = grass;
  ctx.fill();

  // Keep all decoration inside this bank's grass polygon.
  ctx.save();
  ctx.clip();

  // Fixed world cells give each patch a persistent position and appearance.
  // Include offscreen centers so large patches enter without suddenly appearing.
  const patchSpacing = 220;
  const firstPatch = Math.floor((distance - range * .4) / patchSpacing);
  const lastPatch = Math.ceil((distance + range * 1.4) / patchSpacing);
  for (let cell = lastPatch; cell >= firstPatch; cell--) {
    for (let lane = 0; lane < 2; lane++) {
      const salt = side + lane * 71;
      const z = (cell + .15 + hash(cell, salt + 40) * .7) * patchSpacing;
      const depth = (z - distance) / range;
      const river = riverAt(z);
      const shore = river.center + side * river.half;
      const bank = bankAt(z, side, shore);
      const pick = hash(cell, salt + 41);
      const x = shore + side * (bank.width + 60 + lane * 210 + pick * 130);
      const point = project(x, depth, bank.rise);
      const worldScale = project(1, depth)[0] - project(0, depth)[0];
      const radius = 130 + hash(cell, salt + 42) * 100;
      const halfLength = radius * .65;
      const radiusY = Math.abs(project(x, depth - halfLength / range, bank.rise)[1]
        - project(x, depth + halfLength / range, bank.rise)[1]) / 2;
      ctx.fillStyle = pick > .5 ? 'rgba(200, 228, 150, 0.085)' : 'rgba(74, 116, 62, 0.07)';
      ctx.beginPath();
      ctx.ellipse(point[0], point[1], radius * worldScale, radiusY, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // A tuft belongs to a fixed cell/lane, never to a camera-relative row. Only its
  // projection changes as the boat advances: nearer tufts move and grow faster.
  const tuftSpacing = 85;
  const firstTuft = Math.floor((distance - range * .25) / tuftSpacing);
  const lastTuft = Math.ceil((distance + range * 1.1) / tuftSpacing);
  for (let cell = lastTuft; cell >= firstTuft; cell--) {
    for (let lane = 0; lane < 4; lane++) {
      const salt = side + lane * 37;
      const z = (cell + .15 + hash(cell, salt + 7) * .7) * tuftSpacing;
      const depth = (z - distance) / range;
      const river = riverAt(z);
      const shore = river.center + side * river.half;
      const bank = bankAt(z, side, shore);
      const worldScale = project(1, depth)[0] - project(0, depth)[0];
      const size = (6 + hash(cell, salt + 13) * 6) * worldScale;
      const pick = hash(cell, salt + 5);
      const inland = bank.width + 26 + lane * 96 + pick * 64;
      const point = project(shore + side * inland, depth, bank.rise + 3);
      if (size < 1.6 || point[0] + size < -24 || point[0] - size > width + 24
        || point[1] + size < top || point[1] - size * 1.7 > bottom) continue;
      grassTuft(ctx, point[0], point[1], size, pick);
    }
  }
  ctx.restore();

  // The beach: flat sand, wet line where it meets the water, soft edge into the grass.
  ctx.beginPath();
  ctx.moveTo(inner[0]![0], inner[0]![1]);
  for (const point of inner) ctx.lineTo(point[0], point[1]);
  for (let i = outer.length - 1; i >= 0; i -= 1) ctx.lineTo(outer[i]![0], outer[i]![1]);
  ctx.closePath();
  ctx.fillStyle = '#e6d2a6';
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = 'rgba(205, 185, 143, 0.9)';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(outer[0]![0], outer[0]![1]);
  for (const point of outer) ctx.lineTo(point[0], point[1]);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(120, 158, 150, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(inner[0]![0], inner[0]![1]);
  for (const point of inner) ctx.lineTo(point[0], point[1]);
  ctx.stroke();
  ctx.restore();
}

function islands(ctx: CanvasRenderingContext2D, distance: number, range: number, rows: RiverRow[], project: Project) {
  const near = distance - range * .25;
  const far = distance + range * 1.1;
  const top = project(0, rows[0]!.depth)[1];
  const bottom = project(0, rows[rows.length - 1]!.depth)[1];
  const outline = (left: Point[], right: Point[]) => {
    ctx.beginPath();
    ctx.moveTo(left[0]![0], left[0]![1]);
    for (const point of left) ctx.lineTo(point[0], point[1]);
    for (let i = right.length - 1; i >= 0; i -= 1) ctx.lineTo(right[i]![0], right[i]![1]);
    ctx.closePath();
  };
  const contour = (start: number, end: number, at: (z: number) => { left: number; right: number }) => {
    const first = Math.max(start, near), last = Math.min(end, far);
    if (last <= first) return null;
    const samples = [first];
    for (let i = 1; i < 64; i++) {
      const z = start + (end - start) * i / 64;
      if (z > first && z < last) samples.push(z);
    }
    samples.push(last);
    const left: Point[] = [], right: Point[] = [];
    for (const z of samples) {
      const banks = at(z), depth = (z - distance) / range;
      left.push(project(banks.left, depth));
      right.push(project(banks.right, depth));
    }
    return { left, right };
  };
  for (const island of islandsBetween(near, far)) {
    const shore = contour(island.start, island.end, (z) => islandBanks(island, z));
    if (!shore) continue;
    // Use the exact collision shoreline, with the same sand and wet edge as the banks.
    outline(shore.left, shore.right);
    ctx.fillStyle = '#e6d2a6';
    ctx.fill();
    ctx.save();
    ctx.strokeStyle = 'rgba(120, 158, 150, 0.55)';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    const cap = Math.min(40, (island.end - island.start) * .16);
    const start = island.start + cap, end = island.end - cap;
    const coreAt = (z: number) => {
      const banks = islandBanks(island, z);
      const t = Math.min(1, Math.max(0, (z - start) / (end - start)));
      const taper = (4 * t * (1 - t)) ** .4;
      const beach = Math.min((banks.right - banks.left) * .30, 18 + hash(island.shape.seed, 28) * 8);
      const half = Math.max(0, (banks.right - banks.left) / 2 - beach) * taper;
      const center = (banks.left + banks.right) / 2;
      return { left: center - half, right: center + half };
    };
    const core = contour(start, end, coreAt);
    if (!core) continue;
    outline(core.left, core.right);
    ctx.fillStyle = grassGradient(ctx, top, bottom);
    ctx.fill();
    ctx.save();
    ctx.strokeStyle = 'rgba(205, 185, 143, 0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.clip();
    // Decoration is fixed in world space, using the same field washes and tufts.
    for (let cell = Math.floor(start / 140); cell <= Math.ceil(end / 140); cell++) {
      const salt = island.shape.seed + cell * 17;
      const z = (cell + .15 + hash(salt, 1) * .7) * 140;
      if (z < start || z > end || z < near || z > far) continue;
      const banks = coreAt(z), depth = (z - distance) / range;
      const x = banks.left + (banks.right - banks.left) * hash(salt, 2);
      const point = project(x, depth);
      const scale = project(1, depth)[0] - project(0, depth)[0];
      const radius = Math.min(island.breadth * .4, 24 + hash(salt, 3) * 48);
      const ry = Math.abs(project(x, depth - radius / range)[1] - project(x, depth + radius / range)[1]) / 2;
      ctx.fillStyle = hash(salt, 4) > .5 ? 'rgba(200, 228, 150, 0.085)' : 'rgba(74, 116, 62, 0.07)';
      ctx.beginPath();
      ctx.ellipse(point[0], point[1], radius * scale, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let cell = Math.floor(start / 80); cell <= Math.ceil(end / 80); cell++) {
      for (let lane = 0; lane < 4; lane++) {
        const salt = island.shape.seed + cell * 17 + lane * 37;
        const z = (cell + .15 + hash(salt, 5) * .7) * 80;
        if (z < start || z > end || z < near || z > far) continue;
        const banks = coreAt(z), depth = (z - distance) / range;
        const x = banks.left + (banks.right - banks.left) * (lane + .2 + hash(salt, 6) * .6) / 4;
        const point = project(x, depth);
        const scale = project(1, depth)[0] - project(0, depth)[0];
        grassTuft(ctx, point[0], point[1], (6 + hash(salt, 7) * 6) * scale, hash(salt, 8));
      }
    }
    ctx.restore();
  }
}

/** The whole river in 2D, in paint order. */
export function drawRiver2d(ctx: CanvasRenderingContext2D, distance: number, range: number,
  width: number, height: number, project: Project, rows: RiverRow[], time: number,
  finishDepth?: number) {
  const left = rows.map((row) => project(row.river.center - row.river.half, row.depth));
  const right = rows.map((row) => project(row.river.center + row.river.half, row.depth));
  const river = [...left, ...[...right].reverse()];
  const top = left[0]![1];
  const bottom = left[left.length - 1]![1];

  ctx.fillStyle = '#2f5c33';
  ctx.fillRect(0, 0, width, height);

  bankBand(ctx, -1, rows, width, project, distance, range);
  bankBand(ctx, 1, rows, width, project, distance, range);

  // water body
  ctx.beginPath();
  ctx.moveTo(river[0]![0], river[0]![1]);
  for (const point of river) ctx.lineTo(point[0], point[1]);
  ctx.closePath();
  ctx.save();
  ctx.clip();
  const body = ctx.createLinearGradient(0, top, 0, bottom);
  body.addColorStop(0, '#4c93a5');
  body.addColorStop(0.35, '#2f7d93');
  body.addColorStop(1, '#1d5c78');
  ctx.fillStyle = body;
  ctx.fillRect(0, top, width, bottom - top);
  drawSurface(ctx, project, rows, crestTile(), width, 1.15, 0.42);
  drawSurface(ctx, project, rows, crestTile(), width, 0.65, 0.2);
  ctx.restore();

  // foam at both banks
  ctx.save();
  ctx.strokeStyle = 'rgba(232,248,242,0.55)';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(left[0]![0], left[0]![1]);
  for (const point of left) ctx.lineTo(point[0], point[1]);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(right[0]![0], right[0]![1]);
  for (const point of right) ctx.lineTo(point[0], point[1]);
  ctx.stroke();
  ctx.restore();

  islands(ctx, distance, range, rows, project);

  // The river ends on a beach. Beyond the finish the water is gone and the whole
  // top of the frame is sand and grass, so the boat has somewhere to stop.
  if (finishDepth !== undefined && finishDepth < 1.15 && finishDepth > -0.35) {
    const yShore = project(0, finishDepth)[1];
    const yGrass = project(0, finishDepth + 0.085)[1];
    const yFar = -40;
    ctx.fillStyle = '#5a8b45';
    ctx.fillRect(0, yFar, width, Math.max(0, yGrass - yFar) + 2);
    ctx.fillStyle = '#e6d2a6';
    ctx.beginPath();
    ctx.moveTo(0, yGrass);
    ctx.lineTo(width, yGrass);
    ctx.lineTo(width, yShore);
    ctx.lineTo(0, yShore);
    ctx.closePath();
    ctx.fill();
    // a wet line where the beach meets the water
    ctx.strokeStyle = 'rgba(150, 190, 180, 0.7)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, yShore);
    ctx.lineTo(width, yShore);
    ctx.stroke();
    // foam breaking on the sand
    ctx.strokeStyle = 'rgba(240, 252, 250, 0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, yShore - 7);
    ctx.lineTo(width, yShore - 7);
    ctx.stroke();
    ctx.fillStyle = 'rgba(74, 116, 62, 0.18)';
    ctx.fillRect(0, yFar, width, Math.max(0, yGrass - yFar));
    // a few tufts on the far field, so the dry land is not a flat green slab
    const fieldHeight = Math.max(0, yGrass - yFar);
    if (fieldHeight > 24) {
      ctx.fillStyle = 'rgba(64, 104, 52, 0.5)';
      for (let i = 0; i < 26; i += 1) {
        const x = ((i * 137.5) % 1) * width;
        const y = yFar + ((i * 71.3) % 1) * fieldHeight + 8;
        const size = 3 + ((i * 31) % 4);
        ctx.beginPath();
        ctx.moveTo(x, y - size * 1.7);
        ctx.lineTo(x - size * 0.5, y);
        ctx.lineTo(x + size * 0.5, y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}
