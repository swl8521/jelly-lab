import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { spherePartition } from "./partition";
import {
  DEFAULT_CELL_CAPACITY, DEFAULT_ROOM_CAPACITY, DEFAULT_SHARED_ROOM_BOUNDS,
  createWorldBounds,
} from "../physics/WorldBounds";

const rooms = spherePartition();

/** How many jellies ended up in each room. */
function byCell(world: SharedWorld): Map<string, number> {
  const counted = new Map<string, number>();

  for (const body of world.snapshot().bodies) {
    const at = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < body.positions.length; i += 3) {
      at.x += body.positions[i];
      at.y += body.positions[i + 1];
      at.z += body.positions[i + 2];
    }
    const points = body.positions.length / 3;
    const key = rooms.keyOf({
      x: at.x / points, y: at.y / points, z: at.z / points,
    });

    counted.set(key, (counted.get(key) ?? 0) + 1);
  }

  return counted;
}

/** Adds jellies, one client each, until the room refuses one. */
function fill(world: SharedWorld, limit = 200): number {
  let added = 0;
  while (added < limit && world.addJelly(`client-${added}`) !== null) added++;
  return added;
}

describe("how many jellies one place may hold", () => {
  it("puts the ones that do not fit in a room somewhere else", () => {
    const world = new SharedWorld({
      bounds: createWorldBounds(DEFAULT_SHARED_ROOM_BOUNDS.halfExtent, {
        walls: false, cellCapacity: 2, roomCapacity: 12,
      }),
    });

    expect(fill(world)).toBe(12);

    // The cap is about crowding, not about turning people away: a world with
    // room elsewhere puts them elsewhere.
    for (const held of byCell(world).values()) expect(held).toBeLessThanOrEqual(2);
    expect(byCell(world).size).toBeGreaterThan(1);
  });

  it("stops at the room's own capacity however widely it spreads", () => {
    const world = new SharedWorld({
      bounds: createWorldBounds(DEFAULT_SHARED_ROOM_BOUNDS.halfExtent, {
        walls: false, cellCapacity: 1, roomCapacity: 5,
      }),
    });

    expect(fill(world)).toBe(5);
    expect(world.addJelly("one-too-many")).toBeNull();
    // One to a room, and each of the five in a room of its own.
    expect(byCell(world).size).toBe(5);
  });
});

describe("the default room", () => {
  it("holds more than the eight it used to, and says where the limit comes from", () => {
    expect(DEFAULT_SHARED_ROOM_BOUNDS.roomCapacity).toBe(DEFAULT_ROOM_CAPACITY);
    expect(DEFAULT_SHARED_ROOM_BOUNDS.cellCapacity).toBe(DEFAULT_CELL_CAPACITY);
    // Both are what measurement allows rather than what the old slots did,
    // with a third of the step budget kept in hand.
    expect(DEFAULT_ROOM_CAPACITY).toBe(16);
    expect(DEFAULT_CELL_CAPACITY).toBe(16);

    const world = new SharedWorld({ random: () => 0.5 });

    expect(fill(world)).toBe(DEFAULT_ROOM_CAPACITY);
  });

  it("starts its first jellies in one room, so they can see each other", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    for (let i = 0; i < 8; i++) world.addJelly(`client-${i}`);

    // A newcomer with no view of its own is put in the middle of the home
    // room rather than at the crossing of the equator and the prime
    // meridian, which is a corner where four rooms meet: eight jellies put
    // down there would be split between them, and each would see only some
    // of the others.
    expect(byCell(world).size).toBe(1);
  });
});
