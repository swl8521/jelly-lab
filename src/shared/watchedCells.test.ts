import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { spherePartition } from "./partition";
import { HOME_ROOM, above } from "./roundTesting";

const rooms = spherePartition();

/**
 * A world where a watcher attends its own room and nothing else, which is
 * the case this is for: with a wider sight there is never an unattended part
 * of it near anybody.
 */
function wideWorld(): SharedWorld {
  return new SharedWorld({ random: () => 0.5 });
}

/** A room on the other side of the Moon. */
const faraway = rooms.keyOf(above(0, 150, 2));

/**
 * Where a jelly's first particle is, which is enough to see it move at all.
 *
 * A jelly is placed resting on the floor rather than dropped from a height,
 * so what a step shows is it settling: the test asks whether the number
 * changed, not which way.
 */
function heightOf(world: SharedWorld, owner: number): number {
  const body = world.snapshot().bodies.find((b) => b.owner === owner);
  if (!body) return NaN;

  // How far its first particle is from the Moon's centre. The point is only
  // that a stepping jelly's numbers change and a frozen one's do not, and on
  // a ball a single coordinate can stay put while the jelly moves.
  return Math.hypot(body.positions[0], body.positions[1], body.positions[2]);
}

describe("a part of the world nobody is in", () => {
  it("stops, while somebody watching their own part keeps it running", () => {
    // Two rooms rather than two jellies in one: jellies are placed within a
    // couple of metres of each other and a cell is 8 across, so in one room
    // there is no "somewhere else" to stand. Which distances count as near is
    // measured in interestArea.test.ts; this is about what stops.
    const away = wideWorld();
    away.addJelly("mine");
    const near = wideWorld();
    near.addJelly("mine");

    const start = heightOf(away, 1);
    expect(heightOf(near, 1)).toBe(start);

    away.setWatchedCells([faraway]);
    near.setWatchedCells([near.cellKeyOf("mine")]);
    away.advance(0.2);
    near.advance(0.2);

    expect(heightOf(away, 1)).toBe(start);
    expect(heightOf(near, 1)).not.toBe(start);
    expect(away.frozenCount).toBe(1);
    expect(near.frozenCount).toBe(0);
  });

  it("carries on from where it was once somebody arrives", () => {
    const world = wideWorld();
    world.addJelly("alone");
    const dropped = heightOf(world, 1);

    world.setWatchedCells([faraway]);
    world.advance(0.5);
    expect(heightOf(world, 1)).toBe(dropped);

    world.setWatchedCells([world.cellKeyOf("alone")]);
    world.advance(0.2);

    expect(heightOf(world, 1)).not.toBe(dropped);
    expect(world.frozenCount).toBe(0);
  });

  it("stops the whole room when nobody is connected at all", () => {
    const world = wideWorld();
    world.addJelly("leaving");
    const left = heightOf(world, 1);

    world.setWatchedCells([]);
    world.advance(1);

    expect(heightOf(world, 1)).toBe(left);
    expect(world.frozenCount).toBe(1);
  });

  it("keeps running in a room that was never told anything", () => {
    // The lab and most tests drive a room with no clients in it. Freezing is
    // something the transport asks for, not a default.
    const world = wideWorld();
    world.addJelly("nobody-asked");
    const dropped = heightOf(world, 1);

    world.advance(0.2);

    expect(heightOf(world, 1)).not.toBe(dropped);
    expect(world.frozenCount).toBe(0);
  });
});

describe("the default room", () => {
  it("runs the room somebody is in, and stops the ones nobody is in", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    for (let i = 0; i < 4; i++) world.addJelly(`client-${i}`);

    const before = [1, 2, 3, 4].map((owner) => heightOf(world, owner));

    // The arena's own starting places are all in the middle room, so one
    // watcher standing there attends every jelly in it.
    world.setWatchedCells([HOME_ROOM]);
    world.advance(0.2);

    expect(world.frozenCount).toBe(0);
    for (const owner of [1, 2, 3, 4]) {
      expect(heightOf(world, owner)).not.toBe(before[owner - 1]);
    }

    // A watcher in another room attends none of them: a room's sight is its
    // own floor and stops at the door.
    world.setWatchedCells([faraway]);

    expect(world.frozenCount).toBe(4);
  });
});

describe("holding a jelly", () => {
  it("thaws it, whatever the last round of cells said", () => {
    const world = wideWorld();
    world.addJelly("mine");
    world.setWatchedCells([faraway]);
    expect(world.frozenCount).toBe(1);

    const body = world.snapshot().bodies[0];
    const held = world.beginGrab("mine", {
      x: body.positions[0], y: body.positions[1], z: body.positions[2],
    });

    expect(held).toBe(true);
    expect(world.frozenCount).toBe(0);
  });
});
