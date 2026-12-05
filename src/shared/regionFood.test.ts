import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { SPHERE_CELL_SIZE } from "./sphereCells";
import { spherePartition } from "./partition";
import { MORSELS_PER_ROOM, MORSEL_TIERS } from "./Rooms";
import { above } from "./roundTesting";

const rooms = spherePartition();

/** How far the nearest morsel is from where this client is looking. */
function nearestMorsel(world: SharedWorld, at: { x: number; y: number; z: number }): number {
  const seen = [...world.snapshotsByCell([rooms.keyOf(at)]).values()][0];
  if (seen.pieces.length === 0) return Number.POSITIVE_INFINITY;

  return Math.min(...seen.pieces.map(
    (piece) => Math.hypot(piece.x - at.x, piece.y - at.y, piece.z - at.z),
  ));
}

/**
 * Rolls the same numbers every time, but still different ones each roll.
 *
 * These tests ask how far the nearest morsel is, and the morsels are
 * scattered at random. Left to `Math.random` the question has no fixed
 * answer: most runs the nearest is a pace or two away and now and then it
 * is not, so the suite failed every so often for no reason anybody changed.
 * A fixed roll of 0.5 would be worse - every morsel would land on the same
 * spot, and the test would pass without meaning anything.
 */
function rolling(): () => number {
  let seed = 20_261_204;

  return () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;

    return seed / 2_147_483_648;
  };
}

/** A world with one client looking at this place on the Moon. */
function roomLookingAt(at: { x: number; y: number; z: number }): SharedWorld {
  const world = new SharedWorld({ random: rolling() });

  world.setView("mine", at);
  world.setWatchedCells([rooms.keyOf(at)]);

  return world;
}

describe("food on a floor nobody could cross", () => {
  /** Two places on the Moon, a third of the way round from each other. */
  const here = above(0, 0, 2);
  const faraway = above(40, -120, 2);

  it("stays within reach of whoever is looking", () => {
    // A fixed number of morsels spread over the whole floor is what this
    // replaced: over the whole Moon that would be hundreds of paces between
    // one morsel and the next, with a jelly one pace wide.
    //
    // Twice a room's width rather than one, because a room near a pole is
    // wider than a room at the equator. How many columns a band is cut into
    // is settled by the latitude at its middle, so a band's equatorward edge
    // is up to about 1.7 times wider than its nominal sixteen - measured at
    // 80 degrees south, where the nearest morsel comes out at 20 units.
    for (const at of [here, faraway, above(-80, 170, 2)]) {
      const world = roomLookingAt(at);

      expect(nearestMorsel(world, at)).toBeLessThan(2 * SPHERE_CELL_SIZE);
      // And in the room being looked at, whatever shape that room is.
      expect(rooms.distanceTo(rooms.keyOf(at), at)).toBe(0);
    }
  });

  it("is not put out where nobody is looking", () => {
    const world = roomLookingAt(here);

    // Nobody is there to see it, and a jelly left there is not stepping
    // either, so it is not eating while nobody looks.
    expect(nearestMorsel(world, faraway)).toBe(Number.POSITIVE_INFINITY);
  });

  it("follows a client that moves its view, and lets the old ground go", () => {
    const world = roomLookingAt(here);
    const held = world.snapshot().pieces.length;

    world.setView("mine", faraway);
    world.setWatchedCells([rooms.keyOf(faraway)]);

    expect(nearestMorsel(world, faraway)).toBeLessThan(SPHERE_CELL_SIZE);
    expect(nearestMorsel(world, here)).toBe(Number.POSITIVE_INFINITY);
    // The list does not grow with everywhere anyone has ever been: one
    // room's worth is out at a time, whatever that room happens to hold.
    expect(world.snapshot().pieces.length).toBeLessThanOrEqual(MORSELS_PER_ROOM.most);
    expect(held).toBeLessThanOrEqual(MORSELS_PER_ROOM.most);
  });

  it("keeps all of it inside the room it belongs to", () => {
    // There is no wall to keep it off any more - every part of a ball can be
    // walked to - but a room's floor is still that room's.
    const world = roomLookingAt(faraway);
    const key = rooms.keyOf(faraway);

    const pieces = [...world.snapshotsByCell([key]).values()][0].pieces;
    expect(pieces.length).toBeGreaterThan(0);
    for (const piece of pieces) {
      expect(rooms.distanceTo(key, piece), `${piece.id}`).toBe(0);
    }
  });

  it("puts out what the room holds, between one and twenty", () => {
    for (let attempt = 0; attempt < 20; attempt++) {
      const world = roomLookingAt(here);
      const held = world.snapshot().pieces.length;

      expect(held).toBeGreaterThanOrEqual(MORSELS_PER_ROOM.least);
      expect(held).toBeLessThanOrEqual(MORSELS_PER_ROOM.most);
    }
  });

  it("is worth a multiple of the smallest, up to fourfold", () => {
    const world = roomLookingAt(here);

    for (const piece of world.snapshot().pieces) {
      expect(piece.tier).toBeGreaterThanOrEqual(1);
      expect(piece.tier).toBeLessThanOrEqual(MORSEL_TIERS);
      expect(Number.isInteger(piece.tier)).toBe(true);
    }
  });

  it("stocks the rooms its jellies are in when nobody has said who is watching", () => {
    // It used to scatter food over its whole floor instead. A ball's whole
    // floor is the Moon, and stocking 1,478 rooms would be twenty thousand
    // morsels nobody can see. Where somebody is, is where the food is.
    const untold = new SharedWorld({ random: rolling() });

    expect(untold.snapshot().pieces).toEqual([]);

    untold.addJelly("mine");

    expect(untold.snapshot().pieces.length).toBeGreaterThan(0);
  });
});
