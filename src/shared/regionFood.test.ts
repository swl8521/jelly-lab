import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { AOI_CELL_SIZE, cellKeyOf } from "./aoi";
import { createWorldBounds, SHARED_ROOM_HALF_EXTENT } from "../physics/WorldBounds";
import { MORSELS_PER_ROOM, MORSEL_TIERS } from "./Rooms";

/** How far the nearest morsel is from where this client is looking. */
function nearestMorsel(world: SharedWorld, at: { x: number; z: number }): number {
  const cell = cellKeyOf(at.x, at.z);
  const seen = [...world.snapshotsByCell([cell]).values()][0];
  if (seen.pieces.length === 0) return Number.POSITIVE_INFINITY;

  return Math.min(...seen.pieces.map((piece) => Math.hypot(piece.x - at.x, piece.z - at.z)));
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

/** A room of the given width with one client looking at `at`. */
function roomLookingAt(halfExtent: number, at: { x: number; z: number }): SharedWorld {
  const world = new SharedWorld({
    random: rolling(),
    bounds: createWorldBounds(halfExtent, { interestRadius: 0, nearRadius: 0 }),
  });
  world.setView("mine", at);
  world.setWatchedCells([cellKeyOf(at.x, at.z)]);
  return world;
}

describe("food in a world nobody could cross", () => {
  it("stays within reach however wide the world is", () => {
    // A fixed number of morsels spread over the whole world is what this
    // replaced: at a half extent of 2000 that was 577 paces between one
    // morsel and the next, with a jelly one pace wide.
    for (const halfExtent of [SHARED_ROOM_HALF_EXTENT, 200, 2000]) {
      const world = roomLookingAt(halfExtent, { x: 0, z: 0 });

      expect(nearestMorsel(world, { x: 0, z: 0 })).toBeLessThan(AOI_CELL_SIZE);
    }
  });

  it("is put out wherever somebody goes, not only at the middle", () => {
    const far = { x: 900, z: -600 };
    const world = roomLookingAt(2000, far);

    expect(nearestMorsel(world, far)).toBeLessThan(AOI_CELL_SIZE);
  });

  it("is not put out where nobody is looking", () => {
    const world = roomLookingAt(2000, { x: 0, z: 0 });

    // Nobody is there to see it, and a jelly left there is not stepping
    // either, so it is not eating while nobody looks.
    expect(nearestMorsel(world, { x: 900, z: -600 })).toBe(Number.POSITIVE_INFINITY);
  });

  it("follows a client that moves its view, and lets the old ground go", () => {
    const world = roomLookingAt(2000, { x: 0, z: 0 });
    const held = world.snapshot().pieces.length;

    world.setView("mine", { x: 900, z: -600 });
    world.setWatchedCells([cellKeyOf(900, -600)]);

    expect(nearestMorsel(world, { x: 900, z: -600 })).toBeLessThan(AOI_CELL_SIZE);
    expect(nearestMorsel(world, { x: 0, z: 0 })).toBe(Number.POSITIVE_INFINITY);
    // The list does not grow with everywhere anyone has ever been: one room's
    // worth is out at a time, whatever that room happens to hold.
    expect(world.snapshot().pieces.length).toBeLessThanOrEqual(MORSELS_PER_ROOM.most);
    expect(held).toBeLessThanOrEqual(MORSELS_PER_ROOM.most);
  });

  it("keeps none of it outside the wall, where nothing could eat it", () => {
    const halfExtent = 20;
    const world = roomLookingAt(halfExtent, { x: 18, z: 18 });

    for (const piece of world.snapshot().pieces) {
      expect(Math.abs(piece.x)).toBeLessThanOrEqual(halfExtent);
      expect(Math.abs(piece.z)).toBeLessThanOrEqual(halfExtent);
    }
    expect(world.snapshot().pieces.length).toBeGreaterThan(0);
  });

  it("puts out what the room holds, between one and twenty", () => {
    for (let attempt = 0; attempt < 20; attempt++) {
      const world = roomLookingAt(SHARED_ROOM_HALF_EXTENT, { x: 0, z: 0 });
      const held = world.snapshot().pieces.length;

      expect(held).toBeGreaterThanOrEqual(MORSELS_PER_ROOM.least);
      expect(held).toBeLessThanOrEqual(MORSELS_PER_ROOM.most);
    }
  });

  it("is worth a multiple of the smallest, up to fourfold", () => {
    const world = roomLookingAt(SHARED_ROOM_HALF_EXTENT, { x: 0, z: 0 });

    for (const piece of world.snapshot().pieces) {
      expect(piece.tier).toBeGreaterThanOrEqual(1);
      expect(piece.tier).toBeLessThanOrEqual(MORSEL_TIERS);
      expect(Number.isInteger(piece.tier)).toBe(true);
    }
  });

  it("stocks a room that has never heard who is watching, as it always did", () => {
    // The lab and the viewer-less tests run this way: no watchers, whole floor.
    const untold = new SharedWorld();

    expect(untold.snapshot().pieces.length).toBeGreaterThan(0);
  });
});
