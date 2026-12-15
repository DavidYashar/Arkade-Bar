export const ORIGINAL_HALF_WIDTH = .27;
export const ORIGINAL_HALF_LENGTH = .54;

// Extend away from the shooter lane and from the player end.
export const FIELD = {
  head: -.66,
  foot: ORIGINAL_HALF_LENGTH,
  left: .33,
  right: -ORIGINAL_HALF_WIDTH,
  width: .60,
  length: 1.20,
  centerX: -.06,
  centerZ: .03,
};

export function railX(x: number) {
  return x + Math.min(0, x + .31) * ((FIELD.length - ORIGINAL_HALF_LENGTH * 2) / .23);
}

export function railZ(z: number) {
  return z + Math.max(0, z - .20) * ((FIELD.width - ORIGINAL_HALF_WIDTH * 2) / .07);
}

export const TOP_ARCH_SEGMENTS = 48;
export const TOP_ARCH_THICKNESS = .012;

export function topArchPoint(index: number): [number, number] {
  const angle = index * Math.PI / TOP_ARCH_SEGMENTS;
  const across = (1 - Math.cos(angle)) / 2;
  return [FIELD.head + .27 - .245 * Math.sin(angle) + .028 * (across - .5),
    FIELD.left + (FIELD.right - FIELD.left) * across];
}
