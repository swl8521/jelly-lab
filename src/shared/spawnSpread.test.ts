import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { createWorldBounds, DEFAULT_SHARED_ROOM_BOUNDS } from "../physics/WorldBounds";

// How much food a floor holds is a room's business now, not a floor's:
// see regionFood.test.ts.

/** Where each jelly is standing. */
function placesIn(world: SharedWorld): { x: number; y: number; z: number }[] {
  return world.snapshot().bodies.map((body) => {
    const at = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < body.positions.length; i += 3) {
      at.x += body.positions[i];
      at.y += body.positions[i + 1];
      at.z += body.positions[i + 2];
    }
    const points = body.positions.length / 3;

    return { x: at.x / points, y: at.y / points, z: at.z / points };
  });
}

/**
 * How far each jelly is from whichever other jelly is closest to it.
 *
 * Straight-line distance, which over the few units a jelly is wide is the
 * distance along the ground of a 174-unit ball to within a thousandth.
 */
function nearestNeighbours(world: SharedWorld): number[] {
  const places = placesIn(world);

  return places.map((place, i) => Math.min(...places
    .filter((_, other) => other !== i)
    .map((other) => Math.hypot(
      other.x - place.x, other.y - place.y, other.z - place.z,
    ))));
}

function fill(world: SharedWorld, limit = 64): number {
  let added = 0;
  while (added < limit && world.addJelly(`client-${added}`) !== null) added++;
  return added;
}

describe("how close together a room puts people", () => {
  it("gives each arrival room to itself", () => {
    const world = new SharedWorld({ bounds: createWorldBounds(
      DEFAULT_SHARED_ROOM_BOUNDS.halfExtent, { walls: false, roomCapacity: 16 },
    ) });

    expect(fill(world)).toBe(16);

    // What a step costs is how many jellies are awake, and a jelly shoved by
    // its neighbour wakes it. So a room with space does not pack people in -
    // and the whole Moon is space. The arena's own eight starting places
    // were the one exception, and they are gone: the origin is the Moon's
    // centre, which is no place to stand.
    expect(nearestNeighbours(world).filter((distance) => distance < 2.5))
      .toHaveLength(0);
  });

  it("spreads them out from where the newcomer is looking", () => {
    const world = new SharedWorld({ random: () => 0.5 });

    world.addJelly("first");
    world.addJelly("second");

    const [first, second] = placesIn(world);
    const apart = Math.hypot(second.x - first.x, second.y - first.y, second.z - first.z);

    // At the breathing room the measurement asked for, not at arm's length.
    expect(apart).toBeGreaterThanOrEqual(2.9);
    expect(apart).toBeLessThan(6);
  });

  it("fills the room it actually runs, with room to spare", () => {
    const world = new SharedWorld();

    expect(fill(world)).toBe(DEFAULT_SHARED_ROOM_BOUNDS.roomCapacity);
    expect(nearestNeighbours(world).filter((distance) => distance < 2.5))
      .toHaveLength(0);
  });
});
