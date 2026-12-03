import { describe, expect, it } from "vitest";
import {
  DEFAULT_WORLD_BOUNDS,
  DEFAULT_WORLD_HALF_EXTENT,
  MAX_WORLD_HALF_EXTENT,
  MIN_COORDINATE_LIMIT,
  coordinateLimitFor,
  createWorldBounds,
  isInsideWorld,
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
