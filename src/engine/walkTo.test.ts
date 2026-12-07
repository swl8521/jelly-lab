import { describe, expect, it } from "vitest";
import { ARRIVED, groundHit, walkPush } from "./walkTo";
import { MOON_SPHERE_RADIUS } from "../world/moon";

const FLAT = () => MOON_SPHERE_RADIUS;

/** Standing where the equator meets the prime meridian: up is +z there. */
const HOME = { x: 0, y: 0, z: MOON_SPHERE_RADIUS };

describe("walking to a spot", () => {
  it("should answer east and south where the walker stands", () => {
    // At the home room, +x is east and -y is south: the north the frame
    // builds is `up x east`, which points at the near pole.
    const east = walkPush(HOME, { x: 5, y: 0, z: MOON_SPHERE_RADIUS });
    expect(east?.x).toBeCloseTo(1, 12);
    expect(east?.z).toBeCloseTo(0, 12);

    const west = walkPush(HOME, { x: -5, y: 0, z: MOON_SPHERE_RADIUS });
    expect(west?.x).toBeCloseTo(-1, 12);
    expect(west?.z).toBeCloseTo(0, 12);

    const south = walkPush(HOME, { x: 0, y: -5, z: MOON_SPHERE_RADIUS });
    expect(south?.x).toBeCloseTo(0, 12);
    expect(south?.z).toBeCloseTo(1, 12);

    const corner = walkPush(HOME, { x: 5, y: -5, z: MOON_SPHERE_RADIUS });
    expect(corner?.x).toBeCloseTo(Math.SQRT1_2, 12);
    expect(corner?.z).toBeCloseTo(Math.SQRT1_2, 12);
  });

  it("should ignore the climb and answer the way along the ground", () => {
    // Twenty units up and five east is still east. Getting up there is the
    // solver's business, not the push's.
    const up = walkPush(HOME, { x: 5, y: 0, z: MOON_SPHERE_RADIUS + 20 });

    expect(up?.x).toBeCloseTo(1, 12);
    expect(up?.z).toBeCloseTo(0, 12);
  });

  it("should stop once it is standing on the spot", () => {
    expect(walkPush(HOME, HOME)).toBeNull();
    expect(walkPush(HOME, { ...HOME, x: ARRIVED * 0.9 })).toBeNull();
    expect(walkPush(HOME, { ...HOME, x: ARRIVED * 1.1 })).not.toBeNull();
    // Straight up is nowhere to walk, however far up it is.
    expect(walkPush(HOME, { x: 0, y: 0, z: MOON_SPHERE_RADIUS + 50 })).toBeNull();
  });
});

describe("finding the ground under a ray", () => {
  const eye = { x: 0, y: 0, z: MOON_SPHERE_RADIUS + 10 };

  it("should meet the ball on the near side", () => {
    const hit = groundHit(eye, { x: 0, y: 0, z: -1 }, FLAT);

    expect(hit?.x).toBeCloseTo(0, 9);
    expect(hit?.z).toBeCloseTo(MOON_SPHERE_RADIUS, 6);
  });

  it("should follow the ground's own height", () => {
    const hill = (x: number, y: number, z: number) => (
      x / Math.hypot(x, y, z) > 0.001 ? MOON_SPHERE_RADIUS + 6 : MOON_SPHERE_RADIUS
    );
    const flat = groundHit(eye, { x: 1, y: 0, z: -1 }, FLAT);
    const raised = groundHit(eye, { x: 1, y: 0, z: -1 }, hill);

    // Higher ground is met sooner, so the spot is nearer the eye and shorter
    // of the way out east.
    expect(flat).not.toBeNull();
    expect(raised).not.toBeNull();
    expect(Math.hypot(raised!.x, raised!.y, raised!.z))
      .toBeGreaterThan(Math.hypot(flat!.x, flat!.y, flat!.z));
    expect(raised!.x).toBeLessThan(flat!.x);
  });

  it("should answer nothing for the sky and nothing behind the eye", () => {
    // Up and away: the ray never comes down.
    expect(groundHit(eye, { x: 0, y: 0, z: 1 }, FLAT)).toBeNull();
    // Over the horizon, missing the ball entirely.
    expect(groundHit(eye, { x: 1, y: 0, z: 0 }, FLAT)).toBeNull();
    // Not a direction at all.
    expect(groundHit(eye, { x: 0, y: 0, z: 0 }, FLAT)).toBeNull();
  });
});
