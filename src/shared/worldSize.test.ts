import { describe, expect, it } from "vitest";
import { SharedWorld, isSharedSnapshot } from "./SharedWorld";
import {
  DEFAULT_SHARED_ROOM_BOUNDS,
  DEFAULT_WORLD_BOUNDS,
  DEFAULT_WORLD_HALF_EXTENT,
  SHARED_ROOM_HALF_EXTENT,
  MAX_WORLD_HALF_EXTENT,
  createWorldBounds,
} from "../physics/WorldBounds";

/** A room with one jelly in it, owned by `token`. */
function roomWith(token: string, bounds = DEFAULT_WORLD_BOUNDS): SharedWorld {
  const world = new SharedWorld({ bounds, random: () => 0.5 });
  world.addJelly(token);
  return world;
}

describe("a room that knows its own size", () => {
  it("is wider than the lab's arena unless it is told otherwise", () => {
    const world = new SharedWorld();

    // A room is not the lab's table. Sixteen jellies have to stand apart in
    // it, and what a step costs is how many of them a shove wakes.
    expect(world.bounds).toEqual(DEFAULT_SHARED_ROOM_BOUNDS);
    expect(world.snapshot().halfExtent).toBe(SHARED_ROOM_HALF_EXTENT);
    expect(SHARED_ROOM_HALF_EXTENT).toBeGreaterThan(DEFAULT_WORLD_HALF_EXTENT);
    expect(DEFAULT_WORLD_BOUNDS.halfExtent).toBe(DEFAULT_WORLD_HALF_EXTENT);
  });

  it("tells the viewer the size it is running", () => {
    const world = new SharedWorld({ bounds: createWorldBounds(30) });

    expect(world.snapshot().halfExtent).toBe(30);
  });

  it("keeps jellies inside the walls it was given", () => {
    const world = new SharedWorld({ bounds: createWorldBounds(3), random: () => 0.5 });
    world.addJelly("mine");

    // Shoved hard and for long enough to cross a room this small.
    for (let i = 0; i < 600; i++) {
      world.push("mine", 1, 1);
      world.advance(1 / 60);
    }

    for (const body of world.snapshot().bodies) {
      for (let i = 0; i < body.positions.length; i += 3) {
        expect(Math.abs(body.positions[i])).toBeLessThanOrEqual(3.001);
        expect(Math.abs(body.positions[i + 2])).toBeLessThanOrEqual(3.001);
      }
    }
  });

  it("judges a grab by its own size, not by a constant", () => {
    const small = roomWith("mine", createWorldBounds(3));
    const large = roomWith("mine", createWorldBounds(30));

    // Inside the arena the room used to assume, but outside this room.
    const point = { x: 5, y: 1, z: 0 };

    expect(small.beginGrab("mine", point)).toBe(false);
    expect(large.beginGrab("mine", point)).toBe(true);
  });

  it("scatters its morsels inside itself", () => {
    const world = new SharedWorld({ bounds: createWorldBounds(4) });

    for (const piece of world.snapshot().pieces) {
      expect(Math.abs(piece.x)).toBeLessThanOrEqual(4);
      expect(Math.abs(piece.z)).toBeLessThanOrEqual(4);
    }
  });
});

describe("checking a snapshot against the world it claims", () => {
  it("accepts a room that does not say its size, as a server from before did", () => {
    const snapshot = new SharedWorld().snapshot();
    delete snapshot.halfExtent;

    expect(isSharedSnapshot(snapshot)).toBe(true);
  });

  it("accepts the coordinates a larger room really has", () => {
    const snapshot = new SharedWorld({ bounds: createWorldBounds(900) }).snapshot();
    snapshot.bodies = [
      {
        id: "far", owner: 1, color: null, scale: 1, fed: 0,
        // Past the 1000 a small room allows, well inside a world this wide.
        positions: Array.from({ length: 192 }, () => 1500),
      },
    ];

    expect(isSharedSnapshot(snapshot)).toBe(true);

    // The same body in the small room it claims to be would be nonsense.
    expect(isSharedSnapshot({ ...snapshot, halfExtent: 7 })).toBe(false);
  });

  it("refuses a size this build will not draw", () => {
    const snapshot = new SharedWorld().snapshot();

    expect(isSharedSnapshot({ ...snapshot, halfExtent: 0 })).toBe(false);
    expect(isSharedSnapshot({ ...snapshot, halfExtent: -1 })).toBe(false);
    expect(isSharedSnapshot({ ...snapshot, halfExtent: MAX_WORLD_HALF_EXTENT + 1 })).toBe(false);
    expect(isSharedSnapshot({ ...snapshot, halfExtent: "big" })).toBe(false);
  });
});
