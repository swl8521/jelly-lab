import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { MOON_SPHERE_RADIUS, latLonOf } from "../world/moon";
import { DEMO_JELLY_CENTERS } from "../physics/createDemoSimulation";
import { above } from "./roundTesting";

/**
 * A Moon with a hill and a hollow eight units deep.
 *
 * The ground climbs towards 90 degrees east and falls away towards 90 west,
 * which no real Moon does so steeply - that is the point. A test that cannot
 * tell the ground from the nominal radius proves nothing about following it.
 */
const hillside = (x: number, _y: number, z: number) =>
  MOON_SPHERE_RADIUS + 8 * Math.sin(Math.atan2(x, z));

/** How high the ground is where this point is, as the room reads it. */
const groundUnder = (at: { x: number; y: number; z: number }) =>
  hillside(at.x, at.y, at.z);

/** How far off the ground a point is. */
const clearance = (at: { x: number; y: number; z: number }) =>
  Math.hypot(at.x, at.y, at.z) - groundUnder(at);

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

/** A world with a jelly standing where the ground is high, or where it is low. */
function on(side: "hill" | "hollow"): SharedWorld {
  const world = new SharedWorld({ ground: hillside });
  const lon = side === "hill" ? 85 : -85;

  world.setView("one", above(0, lon, 2));
  world.addJelly("one");
  for (let step = 0; step < 90; step++) world.advance(1 / 60);

  return world;
}

describe("a room whose floor is the Moon's own shape", () => {
  it("puts a newcomer down standing on the ground, not inside the hill", () => {
    const world = new SharedWorld({ ground: hillside });
    world.setView("one", above(0, 85, 2));

    expect(world.addJelly("one")).not.toBeNull();

    const [jelly] = middles(world);
    // Clear of the ground where it stands, not of a smooth ball: put down at
    // the nominal radius it would have begun eight units inside the hill,
    // and a jelly that starts inside the floor is thrown out of it.
    expect(clearance(jelly)).toBeGreaterThan(0);
    // The drop height the lab uses, measured from the ground it stands over
    // rather than from the nominal radius. Exactly it: a newcomer is lifted
    // clear of the floor, not placed on it.
    expect(clearance(jelly)).toBeCloseTo(DEMO_JELLY_CENTERS[0].y, 6);
    // And the hill really is a hill, or this proves nothing.
    expect(groundUnder(jelly) - MOON_SPHERE_RADIUS).toBeGreaterThan(5);
  });

  it("leaves a jelly on the hillside rather than dropping it through", () => {
    const world = new SharedWorld({ ground: hillside });
    world.setView("one", above(0, 85, 2));
    world.addJelly("one");
    const before = latLonOf(...Object.values(middles(world)[0]) as [number, number, number]);

    for (let step = 0; step < 120; step++) world.advance(1 / 60);
    const after = middles(world)[0];

    expect(clearance(after)).toBeGreaterThan(-0.5);
    expect(clearance(after)).toBeLessThan(2);
    // It may slide a little along the slope; it does not slide a room.
    const place = latLonOf(after.x, after.y, after.z);
    expect(Math.abs(place.lon - before.lon)).toBeLessThan(4);
  });

  it("lays the morsels on the ground, whatever height the ground is", () => {
    const world = on("hill");

    const pieces = world.snapshot().pieces;
    expect(pieces.length).toBeGreaterThan(0);
    for (const piece of pieces) {
      // On the ground, by its own radius: a morsel is a ball lying on it.
      expect(clearance(piece), `${piece.id}`).toBeGreaterThan(0);
      expect(clearance(piece), `${piece.id}`).toBeLessThan(1);
    }
  });

  it("lets a jelly standing on the hill jump", () => {
    // Measured from the ground underfoot. From the nominal radius, a jelly
    // on a highland is eight units up and could never jump again.
    expect(on("hill").jump("one")).toBe(true);
  });

  it("takes hold of a jelly standing in the hollow", () => {
    const world = on("hollow");
    const jelly = middles(world)[0];

    // A click on a jelly below the nominal surface is a click on a jelly,
    // not a point outside the world.
    expect(Math.hypot(jelly.x, jelly.y, jelly.z)).toBeLessThan(MOON_SPHERE_RADIUS);
    expect(world.beginGrab("one", jelly)).toBe(true);
  });

  it("holds a drag to the ground under the pointer, not to the nominal radius", () => {
    const world = on("hollow");
    const jelly = middles(world)[0];

    expect(world.beginGrab("one", jelly)).toBe(true);
    // Dragged far below the ground, the way a low camera makes a pointer do.
    const down = { x: jelly.x * 0.2, y: jelly.y * 0.2, z: jelly.z * 0.2 };
    expect(world.moveGrab("one", down)).toBe(true);

    for (let step = 0; step < 30; step++) world.advance(1 / 60);
    // Pulled down to the ground of the hollow rather than stopped at the
    // nominal radius, which is where a smooth ball would have held it -
    // eight units in the air.
    expect(Math.hypot(...Object.values(middles(world)[0]) as number[]))
      .toBeLessThan(MOON_SPHERE_RADIUS - 5);
  });
});
