/** Continuous river corridor shared by rendering, collision, and spawning. */
import { islandShape, islandShoreAt } from './islandShapes';

export const CRUISE = 330;
export const MAX_THROTTLE = 1.9;
export const RUN_SECONDS = 30 * 60;
export const FIRST_BRIDGE_Z = 2_600;
export const BRIDGE_SPACING = 3_800;
export const RIVER_LENGTH = CRUISE * MAX_THROTTLE * RUN_SECONDS + 1_500;

type Section = { start: number; end: number; center: number; nextCenter: number };
type WidthSection = { start: number; end: number; half: number; nextHalf: number };

function buildRoute() {
  // Varied meanders demand steering, with short straight bridge approaches.
  const route: Section[] = [];
  let z = 0;
  let center = 360;
  let lastWasStraight = false;
  let seed = 0x2f19b;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  function push(length: number, nextCenter = center) {
    if (length <= 0) return;
    route.push({ start: z, end: z + length, center, nextCenter });
    z += length;
    center = nextCenter;
  }

  // A brief launch area, then a varied sequence of bends and short reaches.
  push(300);

  for (let bridge = FIRST_BRIDGE_Z; z < RIVER_LENGTH; bridge += BRIDGE_SPACING) {
    const approach = bridge - 350;
    while (z < approach) {
      const remaining = approach - z;
      let length = 900 + random() * 1_800;
      // Absorb a small remainder instead of finishing with an abrupt tiny bend.
      if (remaining - length < 800) length = remaining;
      const straight: boolean = !lastWasStraight && z > 300 && random() < .14;
      let target = center;
      if (!straight) {
        let direction = random() < .5 ? -1 : 1;
        // Near an outer limit, turn back before the channel runs out of space.
        if ((direction < 0 && center < 150) || (direction > 0 && center > 570)) direction *= -1;
        const sweep = random() < .4 ? 90 + random() * 130 : 280 + random() * 310;
        // Mix sweeping arcs with sharper bends. Smootherstep's peak derivative
        // is 1.875; cap lateral demand below full-throttle steering capability.
        const sharp = random() < .35;
        const peakSlope = sharp ? .58 : .30 + random() * .16;
        const shift = Math.min(sweep, length * peakSlope / 1.875);
        target = Math.min(680, Math.max(40, center + direction * shift));
      }
      push(length, target);
      lastWasStraight = straight;
    }
    push(bridge + 450 - z);
  }
  return route;
}

const ROUTE = buildRoute();

function buildWidths(): WidthSection[] {
  const widths: WidthSection[] = [{ start: 0, end: 5_600, half: 210, nextHalf: 188 }];
  let z = 5_600;
  let half = 188;
  let seed = 0x193ac;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  while (z < RIVER_LENGTH) {
    // Width evolves over four to seven screens, independently of bend direction.
    const end = Math.min(RIVER_LENGTH, z + 6_000 + random() * 4_000);
    const occasionalReach = random() < .24;
    const nextHalf = occasionalReach ? 175 + random() * 60 : 190 + random() * 28;
    widths.push({ start: z, end, half, nextHalf });
    z = end;
    half = nextHalf;
  }
  return widths;
}

const WIDTHS = buildWidths();

export function riverAt(z: number) {
  let low = 0;
  let high = ROUTE.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (ROUTE[mid]!.end < z) low = mid + 1;
    else high = mid;
  }
  const section = ROUTE[low]!;
  const t = Math.min(1, Math.max(0, (z - section.start) / (section.end - section.start)));
  // Zero slope and curvature at each join make even sharp turns enter and exit
  // smoothly, including transitions into a straight bridge approach.
  const ease = t * t * t * (t * (t * 6 - 15) + 10);
  const center = section.center + (section.nextCenter - section.center) * ease;
  low = 0;
  high = WIDTHS.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (WIDTHS[mid]!.end < z) low = mid + 1;
    else high = mid;
  }
  const width = WIDTHS[low]!;
  const u = Math.min(1, Math.max(0, (z - width.start) / (width.end - width.start)));
  const half = width.half + (width.nextHalf - width.half) * u * u * (3 - 2 * u);
  return { center, half };
}

export type Island = {
  start: number;
  end: number;
  breadth: number;
  offset: number;
  height: number;
  shape: ReturnType<typeof islandShape>;
};

function buildIslands(): Island[] {
  let seed = 0x45d91;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const islands: Island[] = [];
  let cursor = 850 + random() * 450;
  while (cursor < RIVER_LENGTH - 1_200) {
    const kind = random();
    const want = kind < .25 ? 60 + random() * 55
      : kind < .5 ? 70 + random() * 60
        : kind < .75 ? 170 + random() * 110 : 170 + random() * 120;
    const length = kind < .25 ? 100 + random() * 150
      : kind < .5 ? 450 + random() * 550
        : kind < .75 ? 190 + random() * 240 : 600 + random() * 500;
    // Keep bridge approaches clear and never overlap two islands longitudinally.
    const bridge = FIRST_BRIDGE_Z + Math.max(0,
      Math.ceil((cursor - 650 - FIRST_BRIDGE_Z) / BRIDGE_SPACING)) * BRIDGE_SPACING;
    if (cursor + length >= bridge - 650) {
      cursor = bridge + 650 + random() * 450;
      continue;
    }
    let narrowest = Infinity;
    const samples = Math.ceil(length / 25);
    for (let i = 0; i <= samples; i++) {
      narrowest = Math.min(narrowest, riverAt(cursor + length * i / samples).half);
    }
    // Reserve at least 75 world units of water on each side, with extra room
    // for the small width variation between samples. Collision uses this shape too.
    const breadth = Math.min(want, 2 * (narrowest - 78));
    const offsetRoom = Math.max(0, (narrowest - breadth / 2 - 78) / narrowest);
    islands.push({
      start: cursor, end: cursor + length, breadth,
      offset: (random() * 2 - 1) * offsetRoom,
      height: 20 + random() * 20,
      shape: islandShape(Math.floor(random() * 1_000_000)),
    });
    cursor += length + 550 + random() * 1_250;
  }
  return islands;
}

const ISLANDS = buildIslands();

export function islandsBetween(start: number, end: number) {
  let low = 0;
  let high = ISLANDS.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (ISLANDS[mid]!.end < start) low = mid + 1;
    else high = mid;
  }
  const visible: Island[] = [];
  for (let i = low; i < ISLANDS.length && ISLANDS[i]!.start <= end; i++) visible.push(ISLANDS[i]!);
  return visible;
}

/** Where the island meets the water at one distance along it. */
export function islandBanks(island: Island, z: number) {
  const t = Math.min(1, Math.max(0, (z - island.start) / (island.end - island.start)));
  const { center, half } = riverAt(z);
  const middle = center + half * island.offset;
  const span = island.breadth / 2;

  const shore = islandShoreAt(island.shape, t);
  return { left: middle + shore.left * span, right: middle + shore.right * span };
}

export function flightLanesAt(z: number, clearance = 10) {
  const { center, half } = riverAt(z);
  const left = center - half + clearance;
  const right = center + half - clearance;
  const [island] = islandsBetween(z, z);
  if (!island) return [{ left, right }];
  const banks = islandBanks(island, z);
  return [{ left, right: banks.left - clearance }, { left: banks.right + clearance, right }];
}

export function closestLaneX(z: number, x: number) {
  const [first, second] = flightLanesAt(z);
  const a = Math.min(first!.right, Math.max(first!.left, x));
  if (!second) return a;
  const b = Math.min(second.right, Math.max(second.left, x));
  return Math.abs(x - a) <= Math.abs(x - b) ? a : b;
}
