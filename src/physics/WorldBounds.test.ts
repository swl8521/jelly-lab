import { describe, expect, it } from "vitest";
import {
  DEFAULT_WORLD_BOUNDS,
  DEFAULT_WORLD_HALF_EXTENT,
  MAX_WORLD_HALF_EXTENT,
  MIN_COORDINATE_LIMIT,
  coordinateLimitFor,
  createWorldBounds,
  isInsideWorld,
  clampIntoWorld,
} from "./WorldBounds";

describe("world bounds", () => {
  it("defaults to the arena the room has always had", () => {
    expect(DEFAULT_WORLD_BOUNDS.halfExtent).toBe(DEFAULT_WORLD_HALF_EXTENT);
    expect(DEFAULT_WORLD_BOUNDS.walls).toBe(true);
    expect(DEFAULT_WORLD_BOUNDS.ceiling).toBe(DEFAULT_WORLD_HALF_EXTENT);
    // The limit the snapshot check has always used.
    expect(DEFAULT_WORLD_BOUNDS.coordinateLimit).toBe(MIN_COORDINATE_LIMIT);
  });

  it("keeps the coordinate limit clear of the world as the world grows", () => {
    expect(coordinateLimitFor(7)).toBe(MIN_COORDINATE_LIMIT);
    expect(coordinateLimitFor(900)).toBe(1800);
    expect(createWorldBounds(900).coordinateLimit).toBe(1800);
  });

  it("lets a large world drop its walls", () => {
    const open = createWorldBounds(1000, { walls: false });

    expect(open.walls).toBe(false);
    expect(open.halfExtent).toBe(1000);
  });

  it("refuses a size it cannot stand behind", () => {
    expect(() => createWorldBounds(0)).toThrow();
    expect(() => createWorldBounds(-1)).toThrow();
    expect(() => createWorldBounds(Number.NaN)).toThrow();
    expect(() => createWorldBounds(MAX_WORLD_HALF_EXTENT + 1)).toThrow();
    expect(() => createWorldBounds(7, { ceiling: 0 })).toThrow();
    // A limit inside the world would refuse the world's own coordinates.
    expect(() => createWorldBounds(7, { coordinateLimit: 3 })).toThrow();
  });

  it("accepts a point inside and refuses one outside", () => {
    const bounds = createWorldBounds(7);

    expect(isInsideWorld(bounds, { x: 0, y: 1, z: 0 })).toBe(true);
    expect(isInsideWorld(bounds, { x: 7, y: 7, z: -7 })).toBe(true);
    expect(isInsideWorld(bounds, { x: 7.01, y: 1, z: 0 })).toBe(false);
    expect(isInsideWorld(bounds, { x: 0, y: -0.01, z: 0 })).toBe(false);
    expect(isInsideWorld(bounds, { x: 0, y: 7.01, z: 0 })).toBe(false);
    expect(isInsideWorld(bounds, { x: Number.NaN, y: 1, z: 0 })).toBe(false);
    expect(isInsideWorld(bounds, { x: 0, y: 1, z: Infinity })).toBe(false);
  });

  it("follows the world it was given, not a constant", () => {
    const small = createWorldBounds(2);
    const large = createWorldBounds(100);

    expect(isInsideWorld(small, { x: 5, y: 1, z: 0 })).toBe(false);
    expect(isInsideWorld(large, { x: 5, y: 1, z: 0 })).toBe(true);
    expect(isInsideWorld(large, { x: 0, y: 99, z: 0 })).toBe(true);
  });
});

describe("holding a point to the world", () => {
  const bounds = createWorldBounds(10, { ceiling: 6 });

  it("leaves a point that is already inside alone", () => {
    expect(clampIntoWorld(bounds, { x: 1, y: 2, z: 3 })).toEqual({ x: 1, y: 2, z: 3 });
  });

  it("holds a point under the floor at the floor", () => {
    expect(clampIntoWorld(bounds, { x: 1, y: -5, z: 3 })).toEqual({ x: 1, y: 0, z: 3 });
  });

  it("keeps the sideways part of a reach under the floor", () => {
    // The whole point: a drag that asks for somewhere below the floor is
    // still asking to move sideways, and used to be thrown away entire.
    expect(clampIntoWorld(bounds, { x: 7, y: -9, z: -4 })).toEqual({ x: 7, y: 0, z: -4 });
  });

  it("holds a point above the ceiling at the ceiling", () => {
    expect(clampIntoWorld(bounds, { x: 0, y: 99, z: 0 })?.y).toBe(6);
  });

  it("holds a point past the walls at the walls", () => {
    expect(clampIntoWorld(bounds, { x: 99, y: 1, z: -99 }))
      .toEqual({ x: 10, y: 1, z: -10 });
  });

  it("refuses what is not a point at all", () => {
    for (const bad of [
      { x: NaN, y: 1, z: 1 }, { x: 1, y: Infinity, z: 1 }, { x: 1, y: 1, z: -Infinity },
    ]) expect(clampIntoWorld(bounds, bad)).toBeNull();
  });
});

describe("a world whose floor is the ground", () => {
  const bounds = createWorldBounds(10, { ceiling: 6 });
  /** A hollow in the west and a hill in the east. */
  const ground = (x: number) => x / 2;

  it("holds a reach to the ground underfoot rather than to zero", () => {
    // In the hollow a drag can go below zero, because the floor is down
    // there: stopping at zero left a jelly dangling over its own ground.
    expect(clampIntoWorld(bounds, { x: -8, y: -50, z: 0 }, ground)?.y).toBeCloseTo(-4, 6);
    // On the hill it stops higher than zero, for the same reason.
    expect(clampIntoWorld(bounds, { x: 8, y: -50, z: 0 }, ground)?.y).toBeCloseTo(4, 6);
  });

  it("reads the ground where the point is held, not where it was asked for", () => {
    // A pointer reaching past the wall would otherwise be given the height
    // of somewhere outside the world, which is nowhere.
    expect(clampIntoWorld(bounds, { x: 99, y: -50, z: 0 }, ground))
      .toEqual({ x: 10, y: 5, z: 0 });
  });

  it("counts a click in a hollow as being in the world", () => {
    const low = { x: -8, y: -4, z: 0 };

    expect(isInsideWorld(bounds, low)).toBe(false);
    expect(isInsideWorld(bounds, low, ground)).toBe(true);
    // Not a licence to click anywhere: a jelly width under the ground is as
    // far as the rounding and the body itself can account for.
    expect(isInsideWorld(bounds, { x: -8, y: -6, z: 0 }, ground)).toBe(false);
  });

  it("leaves a flat floor exactly as strict as it was", () => {
    expect(isInsideWorld(bounds, { x: 0, y: -0.5, z: 0 })).toBe(false);
    expect(clampIntoWorld(bounds, { x: 0, y: -0.5, z: 0 })?.y).toBe(0);
  });

  it("falls back to zero where the ground is not a number", () => {
    expect(clampIntoWorld(bounds, { x: 1, y: -5, z: 1 }, () => Number.NaN)?.y).toBe(0);
    expect(isInsideWorld(bounds, { x: 1, y: -0.5, z: 1 }, () => Number.NaN)).toBe(true);
  });
});
