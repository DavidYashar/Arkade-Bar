import RAPIER from "@dimforge/rapier3d-compat";
import WALLS from "./table-walls.json";
import { FIELD, railX, railZ, TOP_ARCH_SEGMENTS, TOP_ARCH_THICKNESS, topArchPoint } from "./playfield";

import { ROYAL_FIELD_WIDTH, ROYAL_LEFT, ROYAL_MOUTH, ROYAL_RIGHT, ROYAL_SIDE_PATHS, ROYAL_FLIPPER_MOUNTS, SHOOTER_DIVIDER_Z, royalRailZ } from "./royalLayout";

export { SHOOTER_DIVIDER_Z } from "./royalLayout";
export const WALL_COLLIDER_HALF_HEIGHT = .045;

export function launchSpeed(charge: number) {
  return 2.05 + charge * 1.90;
}

export function addTableContainment(world: RAPIER.World, bedY: number, royal = false) {
  const head = FIELD.head;
  const length = FIELD.length;
  // The glass overlaps the taller collision rails without changing their artwork.
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(length / 2 + .03, .008, (royal ? ROYAL_FIELD_WIDTH : FIELD.width) / 2 + .03)
      .setTranslation(head + length / 2, bedY + .078, FIELD.centerZ)
      .setFriction(.03)
      .setRestitution(.24),
  );

  const addRail = (x0: number, z0: number, x1: number, z1: number, wallWidth: number) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const length = Math.hypot(dx, dz);
    const halfAngle = Math.atan2(-dz, dx) / 2;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(length / 2, WALL_COLLIDER_HALF_HEIGHT, wallWidth)
        .setTranslation((x0 + x1) / 2, bedY + WALL_COLLIDER_HALF_HEIGHT, (z0 + z1) / 2)
        .setRotation({ x: 0, y: Math.sin(halfAngle), z: 0, w: Math.cos(halfAngle) })
        .setFriction(.04)
        .setRestitution(.5),
    );
  };
  // The straight rails, rear stop, and divider precede the retired head curve.
  for (const [i, segment] of WALLS.segments.slice(0, 4).entries()) {
    if (royal && i !== 2) continue;
    addRail(railX(segment.x0), railZ(segment.z0), i < 2 ? head : railX(segment.x1),
      railZ(segment.z1), segment.halfWidth);
  }
  if (royal) {
    for (const [side, path] of ROYAL_SIDE_PATHS.entries()) {
      const offset = side === 1 ? -.012 : 0;
      for (let i = 1; i < path.length; i++) {
        const [x0, z0] = path[i - 1]!;
        const [x1, z1] = path[i]!;
        // The left taper is broken by the launch mouth, so a fired ball can cross it.
        // Only the piece past the mouth exists: the stub before it was removed from the
        // artwork, and leaving its collider behind made a ball fire into thin air.
        if (side === 0 && i === 2) {
          const mouth = ROYAL_MOUTH;
          addRail(mouth.x1, royalRailZ(mouth.x1) + offset, x1, z1 + offset, .009);
          continue;
        }
        addRail(x0, z0 + offset, x1, z1 + offset, .009);
      }
    }
    for (const { join: [x0, z0], pivot: [x1, z1] } of ROYAL_FLIPPER_MOUNTS) {
      // The arm's collider starts a little down from the join. At the join it pinched
      // against the sling plate's corner, and a ball caught in that zero-width gap
      // rattled between the two instead of rolling on.
      const dx = x1 - x0;
      const dz = z1 - z0;
      const span = Math.hypot(dx, dz) || 1;
      const trim = .025 / span;
      addRail(x0 + dx * trim, z0 + dz * trim, x1, z1, .007);
    }
    addRail(head + .008, ROYAL_RIGHT, head + .008, ROYAL_LEFT, .008);
    return;
  }
  for (let i = 0; i < TOP_ARCH_SEGMENTS; i++) {
    const [x0, z0] = topArchPoint(i);
    const [x1, z1] = topArchPoint(i + 1);
    const half = TOP_ARCH_THICKNESS / 2;
    addRail(x0 + half, z0, x1 + half, z1, half);
  }
}

/** Closes the mouth of the shooter lane once the whole ball has cleared it. */
export class ShooterGate {
  private readonly mouth?: RAPIER.Collider;
  private readonly clearZ: number;
  private phase: "climb" | "crossing" | "field" = "field";

  constructor(world: RAPIER.World, bedY: number, ballRadius: number, withDivider = true) {
    this.clearZ = SHOOTER_DIVIDER_Z + ballRadius + .008;
    if (!withDivider) return;
    const start = railX(-.391);
    const end = railX(-.285);
    this.mouth = world.createCollider(
      RAPIER.ColliderDesc.cuboid((end - start) / 2, WALL_COLLIDER_HALF_HEIGHT, .006)
        .setTranslation((start + end) / 2, bedY + WALL_COLLIDER_HALF_HEIGHT, SHOOTER_DIVIDER_Z)
        .setFriction(.04)
        .setRestitution(.5),
    );
  }

  get launching() {
    return this.phase !== "field";
  }

  open() {
    this.phase = "climb";
    this.mouth?.setEnabled(false);
  }

  close() {
    this.phase = "field";
    this.mouth?.setEnabled(true);
  }

  step(ball: RAPIER.RigidBody, dt = 1 / 240) {
    if (!this.launching) return;
    const { x, z } = ball.translation();
    const v = ball.linvel();
    // Steering earlier hits the divider. Wait for the ball to pass its tip.
    if (this.phase === "climb" && x <= -.308 && v.x < 0) {
      this.phase = "crossing";
    }
    if (this.phase !== "crossing") return;
    if (z >= this.clearZ) {
      this.close();
      return;
    }
    // Ease the turn over multiple physics steps while preserving the ball's speed.
    const angle = Math.atan2(v.z, -v.x);
    const turn = Math.min(14 * dt, Math.max(0, 1.33 - angle));
    const speed = Math.hypot(v.x, v.z);
    ball.setLinvel({ x: -speed * Math.cos(angle + turn), y: v.y, z: speed * Math.sin(angle + turn) }, true);
  }
}
