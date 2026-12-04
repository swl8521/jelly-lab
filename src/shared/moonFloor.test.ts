import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";

/**
 * A room whose floor is a hillside: the ground rises a unit for every unit
 * east. Steeper than the Moon ever is, which is the point - a test that
 * cannot tell the ground from zero proves nothing.
 */
const slope = (x: number) => x;

/** Where each jelly's middle is. */
function middles(world: SharedWorld): { x: number; y: number; z: number }[] {
  return world.snapshot().bodies.map((body) => {
    const middle = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < body.positions.length; i += 3) {
      middle.x += body.positions[i];
      middle.y += body.positions[i + 1];
      middle.z += body.positions[i + 2];
    }
    const points = body.positions.length / 3;

    return { x: middle.x / points, y: middle.y / points, z: middle.z / points };
  });
}

describe("a room whose floor is the ground", () => {
  it("puts a newcomer down standing on the ground, not under or above it", () => {
    const world = new SharedWorld({ ground: slope });
    world.setView("east", { x: 12, z: 0 });
    world.addJelly("east");

    const flat = new SharedWorld();
    flat.setView("east", { x: 12, z: 0 });
    flat.addJelly("east");

    const [jelly] = middles(world);
    // The same height above the ground that a flat room starts one at, with
    // the hillside added. Put down at zero it would have begun ten units
    // inside the hill, and a jelly that starts inside the floor is thrown
    // out of it.
    expect(jelly.y - slope(jelly.x)).toBeCloseTo(middles(flat)[0].y, 6);
  });

  it("leaves a jelly where it is put rather than dropping it down a hillside", () => {
    const world = new SharedWorld({ ground: slope });
    world.setView("east", { x: 12, z: 0 });
    world.addJelly("east");
    const before = middles(world)[0];

    for (let step = 0; step < 60; step++) world.advance(1 / 60);
    const after = middles(world)[0];

    // It slides a little - that hillside is 45 degrees - but it does not
    // fall through the ground, and it does not land on a floor at zero.
    expect(after.y).toBeGreaterThan(1);
    expect(after.y).toBeGreaterThan(slope(after.x) - 1);
    expect(Math.abs(after.x - before.x)).toBeLessThan(4);
  });

  it("lays the morsels on the ground", () => {
    const world = new SharedWorld({ ground: slope });

    const pieces = world.snapshot().pieces;
    expect(pieces.length).toBeGreaterThan(0);
    for (const piece of pieces) {
      // On the ground, by its own radius: a morsel is a ball lying on it.
      expect(piece.y - slope(piece.x)).toBeGreaterThan(0);
      expect(piece.y - slope(piece.x)).toBeLessThan(1);
    }
  });

  it("lets a jelly standing high up jump", () => {
    const high = new SharedWorld({ ground: slope });
    high.setView("east", { x: 12, z: 0 });
    high.addJelly("east");
    for (let step = 0; step < 60; step++) high.advance(1 / 60);

    // Measured from the ground underfoot. From zero, a jelly on a highland
    // is ten units up and could never jump again.
    expect(high.jump("east")).toBe(true);
  });

  it("takes hold of a jelly standing in a hollow", () => {
    const world = new SharedWorld({ ground: slope });
    world.setView("west", { x: -12, z: 0 });
    world.addJelly("west");
    for (let step = 0; step < 60; step++) world.advance(1 / 60);

    const jelly = middles(world)[0];
    // A click on a jelly below the datum is a click on a jelly, not a point
    // outside the world.
    expect(jelly.y).toBeLessThan(0);
    expect(world.beginGrab("west", jelly)).toBe(true);
  });

  it("holds a drag to the ground under the pointer, not to zero", () => {
    const world = new SharedWorld({ ground: slope });
    world.setView("west", { x: -12, z: 0 });
    world.addJelly("west");
    for (let step = 0; step < 60; step++) world.advance(1 / 60);

    const jelly = middles(world)[0];
    expect(world.beginGrab("west", jelly)).toBe(true);
    // Dragged far below the ground, the way a low camera makes a pointer do.
    expect(world.moveGrab("west", { x: -10, y: -50, z: 0 })).toBe(true);

    for (let step = 0; step < 30; step++) world.advance(1 / 60);
    // Pulled down to the ground of the hollow rather than stopped at zero,
    // which is where a flat floor would have held it - ten units in the air.
    expect(middles(world)[0].y).toBeLessThan(-5);
  });
});
