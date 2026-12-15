import { FIELD, ORIGINAL_HALF_WIDTH } from "./playfield";

// The underside of the opened rails seats on the cabinet rim.
export const ROYAL_SEAT_LIFT = .042;
export const ROYAL_FRAME_WIDTH = (FIELD.width + .075) * 1.5;
export const ROYAL_FIELD_WIDTH = ROYAL_FRAME_WIDTH - .075;
export const ROYAL_LEFT = FIELD.centerZ + ROYAL_FIELD_WIDTH / 2;
export const ROYAL_RIGHT = FIELD.centerZ - ROYAL_FIELD_WIDTH / 2;

export const SHOOTER_DIVIDER_Z = -.211;
export const PLAY_CENTER_Z = (ORIGINAL_HALF_WIDTH - .012 + SHOOTER_DIVIDER_Z + .008) / 2;
export const FLIPPER_X = .34;
export const FLIPPER_HALF_SPACING = .112;

// The outside contour stays fixed. The mounts branch inward at the narrow end.
export const ROYAL_SIDE_PATHS = [
  [[FIELD.head, ROYAL_LEFT], [-.18, ROYAL_LEFT], [.23, FIELD.left], [FIELD.foot, FIELD.left]],
  [[FIELD.head, ROYAL_RIGHT], [-.18, ROYAL_RIGHT], [.23, FIELD.right], [FIELD.foot, FIELD.right]],
] as const;

// The matching outer spans are raised so the shooter can pass beneath the right mount.
const MOUNT_X = .23;
const MOUNT_REACH = FIELD.left - PLAY_CENTER_Z;
const CLEAR_SPAN = .10;
const JOIN_X = MOUNT_X + (FLIPPER_X - MOUNT_X) * CLEAR_SPAN / (MOUNT_REACH - FLIPPER_HALF_SPACING);

export const ROYAL_FLIPPER_MOUNTS = ([1, -1] as const).map((side) => ({
  outer: [MOUNT_X, PLAY_CENTER_Z + side * MOUNT_REACH],
  join: [JOIN_X, PLAY_CENTER_Z + side * (MOUNT_REACH - CLEAR_SPAN)],
  pivot: [FLIPPER_X, PLAY_CENTER_Z + side * FLIPPER_HALF_SPACING],
} as const));

/** The two head targets: left and right of the middle, with the centre left open. */
export const ROYAL_TARGETS = [-.225, .225].map((offset) => FIELD.centerZ + offset);
export const ROYAL_TARGET_X = FIELD.head + .045;
/** How far up the table the two arches sit. */
export const ROYAL_ARCH_LIFT = .075;
export const ROYAL_GUIDES = [
  { x: FIELD.head + .23 - ROYAL_ARCH_LIFT, z: ROYAL_LEFT - .12, angle: -.28 },
  { x: FIELD.head + .23 - ROYAL_ARCH_LIFT, z: ROYAL_RIGHT + .12, angle: .28 },
];

/**
 * The launch lane down the left edge: an open channel on the deck, the frame wall as its
 * outer rail and the royal rail as its inner one, with the ball seated at the foot.
 */
export const ROYAL_TUNNEL = {
  /** Spring seat, where the ball waits to be fired. */
  seat: .445,
  /** Head end, where the royal rail's taper turns the ball into the field. */
  x0: -.06,
  /** Centre of the channel across the deck. */
  centre: ROYAL_LEFT - .036,
  /** Clear width of the channel. */
  width: .044,
  /** Height of the channel's inner lip. */
  lip: .008,
};

/** Where the ball sits between balls, on the left instead of the old right lane. */
export const ROYAL_LOADED = { x: .445, z: ROYAL_TUNNEL.centre };

/**
 * The mouth in the left rail that the launch lane fires through. Without it the lane is
 * a dead end: the taper reflects the ball straight back down.
 */
export const ROYAL_MOUTH = { x0: -.11, x1: .02 };

/** Height of the left rail at x: flat along the head, then a straight taper. */
export function royalRailZ(x: number) {
  if (x <= -.18) return ROYAL_LEFT;
  if (x >= .23) return FIELD.left;
  const t = (x + .18) / (.23 + .18);
  return ROYAL_LEFT + (FIELD.left - ROYAL_LEFT) * t;
}
/** How far each arch is drawn in off its guide, clear of the side frame. */
export const ARCH_INSET = .06;

/**
 * The two arch boosters: where they actually stand, how they are turned, and which
 * corner each one fires a ball at.
 */
/** The drawn radius of an arch: 0.095 modelled, scaled 1.5. */
export const ARCH_RADIUS = .1425;
export const ARCH_SPAN = 1;

export const ROYAL_ARCHES = ROYAL_GUIDES.map(({ x, z }, index) => {
  const dx = FIELD.centerX - x;
  const dz = FIELD.centerZ - z;
  const span = Math.hypot(dx, dz) || 1;
  const cx = x + (dx / span) * ARCH_INSET;
  const cz = z + (dz / span) * ARCH_INSET;
  const corner = { x: FIELD.head + .05 - ROYAL_ARCH_LIFT, z: index === 0 ? ROYAL_LEFT - .06 : ROYAL_RIGHT + .06 };
  const bx = corner.x - cx;
  const bz = corner.z - cz;
  const bl = Math.hypot(bx, bz) || 1;
  // Which end of the arc the ball should be carried to: the one nearer the corner.
  const endAt = (theta: number) => {
    const lx = Math.cos(theta) * ARCH_RADIUS;
    const lz = Math.sin(theta) * ARCH_RADIUS;
    const ex = cx + lx * Math.cos(aimAngle) + lz * Math.sin(aimAngle);
    const ez = cz - lx * Math.sin(aimAngle) + lz * Math.cos(aimAngle);
    return Math.hypot(ex - corner.x, ez - corner.z);
  };
  const aimAngle = Math.atan2(dx, dz) + Math.PI;
  const exit = endAt(Math.PI / 2 + 1) < endAt(Math.PI / 2 - 1) ? 1 : -1;
  return {
    x: cx,
    z: cz,
    aim: aimAngle,
    boostX: bx / bl,
    boostZ: bz / bl,
    exit,
  };
});
/**
 * The one-way gate at the mouth of the launch lane: a flap hinged at its top edge that a
 * fired ball pushes open, and that a ball coming back down the field cannot get through.
 */
export const ROYAL_GATE = {
  x: 0,
  z0: ROYAL_TUNNEL.centre - .030,
  z1: ROYAL_TUNNEL.centre + .030,
};
/**
 * The blue cover on the right of the upgraded deck. One record for both the artwork and
 * the collider, so the body can never drift from the mesh drawn on top of it.
 */
export const BLUE_PLATE = {
  x: .10,
  z: -.291,
  /** Sitting on the deck, not floating: world y is this plus the bed height. */
  y: .008,
  turn: 0.94 + Math.PI / 2 + Math.PI / 9 + Math.PI / 18,
  scale: .5,
  /** Modelled height, before the scale. */
  top: .080,
  /** The silhouette, in the plate's own shape space. */
  points: [[-.018, .128], [-.148, -.014], [.148, -.100]] as const,
};

/** The plate as a world-space prism: three corners, a bottom and a top height. */
export function bluePlatePrism(bed: number) {
  const { x, z, y, turn, scale, top, points } = BLUE_PLATE;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const corners = points.map(([sx, sy]) => {
    const lx = sx * scale;
    const lz = -sy * scale;
    return [x + lx * c + lz * s, z - lx * s + lz * c] as [number, number];
  });
  return {
    corners,
    bottom: bed + y,
    top: bed + y + top * scale,
  };
}

/** The right head target, which the plate fires a ball at. */
export const BLUE_PLATE_TARGET = { x: ROYAL_TARGET_X, z: ROYAL_TARGETS[1]! };