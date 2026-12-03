import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";

/** Where the client's jelly currently is, so a pull has something to hold. */
function holdPoint(world: SharedWorld): { x: number; y: number; z: number } {
  const [body] = world.snapshot().bodies;
  return { x: body.positions[0], y: body.positions[1], z: body.positions[2] };
}

/**
 * True when the room is still holding this client's jelly up in the air.
 * A held jelly is drawn to the point it is held at; a let-go one falls.
 */
function isHeld(world: SharedWorld): boolean {
  for (let i = 0; i < 180; i++) world.advance(1 / 60);

  const positions = world.snapshot().bodies[0].positions;
  let height = 0;
  for (let i = 1; i < positions.length; i += 3) height += positions[i];

  return height / (positions.length / 3) > 1;
}

function roomWithJelly(): SharedWorld {
  const world = new SharedWorld({ random: () => 0.5 });
  world.addJelly("mine");
  return world;
}

describe("a pull that is let go of", () => {
  it("is not started again by its own last message", () => {
    const world = roomWithJelly();
    const point = { ...holdPoint(world), y: 3 };

    expect(world.beginGrab("mine", point, "drag-1")).toBe(true);
    expect(world.endGrab("mine", "drag-1")).toBe(true);

    // The move the client sent just before letting go, arriving just after.
    // Without a name for the pull this started a new one and the jelly hung
    // in the air with nobody holding it.
    expect(world.moveGrab("mine", point, "drag-1")).toBe(false);
    expect(world.beginGrab("mine", point, "drag-1")).toBe(false);
    expect(isHeld(world)).toBe(false);
  });

  it("does not stop the next pull from taking hold", () => {
    const world = roomWithJelly();
    const point = { ...holdPoint(world), y: 3 };

    world.beginGrab("mine", point, "drag-1");
    world.endGrab("mine", "drag-1");

    expect(world.beginGrab("mine", point, "drag-2")).toBe(true);
    expect(isHeld(world)).toBe(true);
  });

  it("is not released by the straggler of the pull before it", () => {
    const world = roomWithJelly();
    const point = { ...holdPoint(world), y: 3 };

    world.beginGrab("mine", point, "drag-1");
    world.endGrab("mine", "drag-1");
    world.beginGrab("mine", point, "drag-2");

    // A release of the earlier pull, arriving after the next one began.
    expect(world.endGrab("mine", "drag-1")).toBe(false);
    expect(isHeld(world)).toBe(true);

    // The pull that is actually held still answers.
    expect(world.moveGrab("mine", { ...point, y: 3.2 }, "drag-1")).toBe(false);
    expect(world.moveGrab("mine", { ...point, y: 3.2 }, "drag-2")).toBe(true);
    expect(world.endGrab("mine", "drag-2")).toBe(true);
  });

  it("still works for a client that names no pull at all", () => {
    const world = roomWithJelly();
    const point = { ...holdPoint(world), y: 3 };

    expect(world.beginGrab("mine", point)).toBe(true);
    expect(world.moveGrab("mine", point)).toBe(true);
    expect(world.endGrab("mine")).toBe(true);
    expect(isHeld(world)).toBe(false);
  });

  it("is why the name exists: without one a late move still takes hold", () => {
    const world = roomWithJelly();
    const point = { ...holdPoint(world), y: 3 };

    world.beginGrab("mine", point);
    world.endGrab("mine");

    // The server cannot tell this from the start of a new pull, which is the
    // bug the name fixes. A client from before it keeps the old behaviour
    // rather than losing the ability to drag at all.
    expect(world.moveGrab("mine", point) || world.beginGrab("mine", point)).toBe(true);
    expect(isHeld(world)).toBe(true);
  });

  it("forgets what a client let go of once the client is gone", () => {
    const world = roomWithJelly();
    const point = { ...holdPoint(world), y: 3 };

    world.beginGrab("mine", point, "drag-1");
    world.endGrab("mine", "drag-1");
    world.removeJellies("mine");

    world.addJelly("mine");
    expect(world.beginGrab("mine", { ...holdPoint(world), y: 3 }, "drag-1")).toBe(true);
  });
});
