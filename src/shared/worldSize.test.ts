import { describe, expect, it } from "vitest";
import { SharedWorld, isSharedSnapshot } from "./SharedWorld";
import {
  DEFAULT_SHARED_ROOM_BOUNDS,
  DEFAULT_WORLD_BOUNDS,
  DEFAULT_WORLD_HALF_EXTENT,
  MAX_WORLD_HALF_EXTENT,
  createWorldBounds,
} from "../physics/WorldBounds";
import { MOON_SPHERE_RADIUS } from "../world/moon";
import { above, bodyCentre, settle } from "./roundTesting";

describe("a room that knows its own size", () => {
  it("is the whole Moon, not the lab's arena", () => {
    const world = new SharedWorld();

    // The lab is one person's table and stays the size it was. A room is the
    // Moon: 173.74 units of radius, and the box the coordinates are checked
    // against is that plus the reach a drag has above it.
    expect(world.bounds.halfExtent).toBeGreaterThan(MOON_SPHERE_RADIUS);
    expect(world.bounds.walls).toBe(false);
    expect(world.snapshot().halfExtent).toBe(world.bounds.halfExtent);
    expect(DEFAULT_WORLD_BOUNDS.halfExtent).toBe(DEFAULT_WORLD_HALF_EXTENT);
    expect(world.bounds.halfExtent).toBeGreaterThan(DEFAULT_WORLD_HALF_EXTENT);
  });

  it("keeps the sight of a room, however wide the floor is", () => {
    // How far a client is sent is about rooms, not about how wide the world
    // is: a room and a hand's width past its boundary. Left to the defaults
    // a round world would send a room and a half each way, and every payload
    // would carry food and jellies from rooms nobody is looking at.
    const world = new SharedWorld();

    expect(world.bounds.interestRadius)
      .toBe(DEFAULT_SHARED_ROOM_BOUNDS.interestRadius);
    expect(world.bounds.nearRadius).toBe(DEFAULT_SHARED_ROOM_BOUNDS.nearRadius);
    expect(world.bounds.bodyRadius).toBe(DEFAULT_SHARED_ROOM_BOUNDS.bodyRadius);
  });

  it("tells the viewer the size it is running", () => {
    const world = new SharedWorld({ bounds: createWorldBounds(30) });

    expect(world.snapshot().halfExtent).toBe(30);
  });

  it("holds its jellies on the Moon with gravity rather than with walls", () => {
    // There is nothing to be inside of any more. A jelly shoved for ten
    // seconds goes a long way round the ball and stays on it.
    const world = new SharedWorld({ random: () => 0.5 });
    world.addJelly("mine");

    for (let i = 0; i < 600; i++) {
      world.push("mine", 1, 1);
      world.advance(1 / 60);
    }

    for (const body of world.snapshot().bodies) {
      for (let i = 0; i < body.positions.length; i += 3) {
        const far = Math.hypot(body.positions[i], body.positions[i + 1], body.positions[i + 2]);

        expect(far).toBeGreaterThan(MOON_SPHERE_RADIUS - 1);
        expect(far).toBeLessThan(MOON_SPHERE_RADIUS + 4);
      }
    }
  }, 20000);

  it("judges a grab by the ground, not by a box", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.addJelly("mine");
    settle(world, 1);

    // A click on the jelly is a click on the jelly. A click a few units off
    // the ground is a reach. The Moon's own centre is neither.
    const jelly = bodyCentre(world);
    expect(world.beginGrab("mine", jelly)).toBe(true);
    expect(world.beginGrab("mine", above(0, 0, 400))).toBe(false);
    expect(world.beginGrab("mine", { x: 0, y: 0, z: 0 })).toBe(false);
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
