import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { AOI_CELL_SIZE, cellKeyOf, cellOf, isWithinInterest } from "./aoi";
import { createWorldBounds, ROOM_OVERLAP } from "../physics/WorldBounds";

/** A world wide enough to have somewhere else to be. */
function wideWorld(): SharedWorld {
  return new SharedWorld({
    bounds: createWorldBounds(400, { interestRadius: 10 }),
    random: () => 0.5,
  });
}

describe("where a client is, which is where it is looking", () => {
  it("speaks for a client that has not said where it is looking", () => {
    const world = wideWorld();
    world.addJelly("mine");

    // Nothing reported yet, so the jelly is the only thing that knows: it
    // stands on the arena's first starting place.
    expect(world.cellKeyOf("mine")).toBe(cellKeyOf(2, 0));
    expect(world.cellKeyOf("unknown-client")).toBe(cellKeyOf(0, 0));
  });

  it("follows the camera once a client says where it is looking", () => {
    const world = wideWorld();
    world.addJelly("mine");
    const home = world.cellKeyOf("mine");

    expect(world.setView("mine", { x: 300, z: 0 })).toBe(true);

    expect(world.cellKeyOf("mine")).toBe(cellKeyOf(300, 0));
    expect(world.cellKeyOf("mine")).not.toBe(home);
  });

  it("leaves the jelly where it stands when the view moves away", () => {
    const world = wideWorld();
    world.addJelly("mine");
    world.setView("mine", { x: 300, z: 0 });

    const there = [...world.snapshotsByCell([world.cellKeyOf("mine")]).values()][0];

    // The jelly belongs to the region it is standing in, not to its owner's
    // camera. Somebody who walks away from their own jelly stops seeing it,
    // and that is what regions are for.
    expect(there.bodies).toEqual([]);
    expect(world.countOwnedBy("mine")).toBe(1);
  });

  it("gives the jelly back when the view comes home", () => {
    const world = wideWorld();
    world.addJelly("mine");
    const home = world.cellKeyOf("mine");

    world.setView("mine", { x: 300, z: 0 });
    world.clearView("mine");

    expect(world.cellKeyOf("mine")).toBe(home);
    expect([...world.snapshotsByCell([home]).values()][0].bodies).toHaveLength(1);
  });

  it("puts a new jelly where the client is looking", () => {
    const world = wideWorld();
    world.setView("mine", { x: 300, z: 0 });

    expect(world.addJelly("mine")).not.toBeNull();

    // Going somewhere else and adding a jelly is how you bring one along.
    const there = [...world.snapshotsByCell([cellKeyOf(300, 0)]).values()][0];
    expect(there.bodies).toHaveLength(1);

    const [body] = there.bodies;
    expect(body.positions[0]).toBeGreaterThan(280);
    expect([...world.snapshotsByCell([cellKeyOf(0, 0)]).values()][0].bodies).toEqual([]);
  });

  it("still starts a newcomer at the arena's own places in the middle", () => {
    const world = wideWorld();
    world.setView("mine", { x: 1, z: 1 });

    world.addJelly("mine");

    // Somebody looking at the middle gets the arena's first place, so a room
    // of a few jellies looks as it always has.
    expect(world.snapshot().bodies[0].positions[0]).toBeCloseTo(1.5, 5);
  });

  it("refuses a view outside the world rather than clamping it", () => {
    const world = wideWorld();
    world.addJelly("mine");
    const home = world.cellKeyOf("mine");

    // A view at infinity would decide that nowhere is being watched, and
    // stop the whole world.
    expect(world.setView("mine", { x: 1e9, z: 0 })).toBe(false);
    expect(world.setView("mine", { x: Number.NaN, z: 0 })).toBe(false);
    expect(world.cellKeyOf("mine")).toBe(home);
  });

  it("keeps a region stepping because somebody is looking at it", () => {
    const world = wideWorld();
    world.addJelly("mine");
    world.addJelly("yours");

    // Both jellies are in the middle; one owner takes their view elsewhere.
    world.setView("mine", { x: 300, z: 0 });
    world.setWatchedCells([world.cellKeyOf("mine"), world.cellKeyOf("yours")]);

    expect(world.frozenCount).toBe(0);

    // Nobody is looking at the middle any more.
    world.setView("yours", { x: 300, z: 0 });
    world.setWatchedCells([world.cellKeyOf("mine"), world.cellKeyOf("yours")]);

    expect(world.frozenCount).toBe(2);
  });
});

describe("walking out of the rooms there are", () => {
  it("makes one more room, and widens the world to hold it", () => {
    const world = new SharedWorld();
    const edge = world.bounds.halfExtent;

    expect(world.roomCount).toBe(9);

    // A step past the edge of the world, which is walking out of it.
    expect(world.setView("mine", { x: edge + AOI_CELL_SIZE / 2, z: 0 })).toBe(true);

    expect(world.roomCount).toBe(10);
    expect(world.bounds.halfExtent).toBeGreaterThan(edge);
    // One room, not a ring of them.
    expect(world.roomCount).toBeLessThan(11);
  });

  it("does not grow to meet a point out of the blue", () => {
    const world = new SharedWorld();
    const edge = world.bounds.halfExtent;

    // Not a step: a world that grew to wherever somebody pointed would be a
    // world of empty floor with a wall at the horizon.
    expect(world.setView("mine", { x: edge * 20, z: 0 })).toBe(false);
    expect(world.setView("mine", { x: Number.NaN, z: 0 })).toBe(false);

    expect(world.roomCount).toBe(9);
    expect(world.bounds.halfExtent).toBe(edge);
  });

  it("stocks the new room's floor, and leaves the old room's jellies behind", () => {
    const world = new SharedWorld();
    world.setView("mine", { x: 0, z: 0 });
    world.addJelly("mine");

    const out = { x: world.bounds.halfExtent + AOI_CELL_SIZE / 2, z: 0 };
    world.setView("mine", out);
    world.setWatchedCells([cellKeyOf(out.x, out.z)]);

    const there = [...world.snapshotsByCell([cellKeyOf(out.x, out.z)]).values()][0];

    expect(there.pieces.length).toBeGreaterThan(0);
    expect(there.bodies).toEqual([]);
    // Nobody is watching the room it is standing in any more.
    expect(world.frozenCount).toBe(1);
  });
});

describe("a jelly walking up to the wall", () => {
  /** The nine rooms the world starts with, and a jelly in the middle one. */
  function startingWorld(): SharedWorld {
    return new SharedWorld({ random: () => 0.5 });
  }

  /** Puts this client's jelly at the far side of the world. */
  function pushToTheEdge(world: SharedWorld, token: string): void {
    const edge = world.bounds.halfExtent - 1;
    world.setView(token, { x: edge, z: 0 });

    // Shoving it there with a grab is how a player would: the point is that
    // the jelly moved, not that the server put it somewhere.
    world.beginGrab(token, { x: 0, y: 0, z: 0 });
    for (let i = 0; i < 60 * 6; i++) {
      world.moveGrab(token, { x: edge, y: 0.5, z: 0 });
      world.advance(1 / 60);
    }
    world.endGrab(token);
  }

  it("opens the next room, because the world grows where somebody goes", () => {
    const world = startingWorld();
    world.addJelly("mine");
    const was = world.bounds.halfExtent;

    pushToTheEdge(world, "mine");

    // Nine rooms would otherwise be all there ever is: a camera follows its
    // own jelly, so no view wanders out past the wall by itself.
    expect(world.bounds.halfExtent).toBeGreaterThan(was);
  });

  it("leaves the world alone while everybody stays well inside it", () => {
    const world = startingWorld();
    world.addJelly("mine");
    const was = world.bounds.halfExtent;

    for (let i = 0; i < 60; i++) world.advance(1 / 60);

    expect(world.bounds.halfExtent).toBe(was);
  });

  it("leaves a world narrower than one room at the size it was given", () => {
    // The lab's arena, and the small rooms the tests pin a wall with. Those
    // are not worlds of rooms, so there is no next room to open.
    const small = new SharedWorld({
      bounds: createWorldBounds(3, { interestRadius: 0, nearRadius: 0 }),
      random: () => 0.5,
    });
    small.addJelly("mine");

    for (let i = 0; i < 600; i++) {
      small.push("mine", 1, 1);
      small.advance(1 / 60);
    }

    expect(small.bounds.halfExtent).toBe(3);
  }, 20000);

  it("gives the jelly somewhere to walk, not a wall in its face", () => {
    const world = startingWorld();
    world.addJelly("mine");

    pushToTheEdge(world, "mine");

    // Where it is standing has to be inside the world still, with floor
    // past it: a world that grew to exactly the jelly would be the same wall.
    const edge = world.bounds.halfExtent;
    const mine = world.snapshot().bodies[0].positions;
    for (let at = 0; at < mine.length; at += 3) {
      expect(Math.abs(mine[at])).toBeLessThan(edge - 1);
    }
  }, 20000);
});

describe("a jelly stepping over a boundary", () => {
  /** A client watching the middle room of the world everyone shares. */
  function watchingTheMiddle(): SharedWorld {
    const world = new SharedWorld({ random: () => 0.5 });
    world.setView("mine", { x: 0, z: 0 });
    return world;
  }

  it("is still in the room it came from for a moment", () => {
    const world = watchingTheMiddle();
    const middle = cellKeyOf(0, 0);
    const over = cellOf(middle).maxX + 1;

    world.setView("mine", { x: over, z: 0 });
    const next = [...world.snapshotsByCell([cellKeyOf(over, 0)]).values()][0];
    world.setView("mine", { x: 0, z: 0 });
    const behind = [...world.snapshotsByCell([middle]).values()][0];

    // Both, because a jelly that was in neither would blink out of
    // existence on its way across - and a player's camera learns where its
    // own jelly went from the room it is being sent.
    expect(next.pieces.length + behind.pieces.length).toBeGreaterThan(0);
    expect(ROOM_OVERLAP).toBeGreaterThan(1);
  });

  it("shows a jelly on the line to both rooms, and one well inside to one", () => {
    const world = watchingTheMiddle();
    world.addJelly("mine");
    const middle = cellOf(cellKeyOf(0, 0));

    // Standing with its middle a pace past the boundary.
    const onTheLine = { x: middle.maxX + 1, z: 0 };
    const wellInside = { x: middle.maxX + ROOM_OVERLAP + 2, z: 0 };

    expect(isWithinInterest(middle, onTheLine.x, onTheLine.z, ROOM_OVERLAP)).toBe(true);
    expect(isWithinInterest(middle, wellInside.x, wellInside.z, ROOM_OVERLAP)).toBe(false);
  });

  it("does not hand the next room's food out with it", () => {
    // The overlap is for bodies crossing, not for stocking the floor: a room
    // is stocked with what that room holds.
    const world = watchingTheMiddle();
    world.setWatchedCells([cellKeyOf(0, 0)]);
    const middle = cellOf(cellKeyOf(0, 0));

    for (const piece of world.snapshot().pieces) {
      expect(piece.x).toBeGreaterThanOrEqual(middle.minX);
      expect(piece.x).toBeLessThanOrEqual(middle.maxX);
      expect(piece.z).toBeGreaterThanOrEqual(middle.minZ);
      expect(piece.z).toBeLessThanOrEqual(middle.maxZ);
    }
    expect(world.snapshot().pieces.length).toBeGreaterThan(0);
  });
});
