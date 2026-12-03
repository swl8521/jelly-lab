import { describe, expect, it } from "vitest";
import {
  AOI_CELL_SIZE,
  cellKeyOf,
  cellOf,
  cellsWithinInterest,
  distanceToCell,
  hasLeftCell,
  isWithinInterest,
} from "./aoi";
import { DEFAULT_INTEREST_RADIUS } from "../physics/WorldBounds";

describe("rounding a viewpoint to a cell", () => {
  it("gives everyone in the same square the same key", () => {
    const edge = AOI_CELL_SIZE / 2 - 0.001;

    // The middle square is laid out around the origin, not from it, so the
    // world's first room is centred on where its first jellies stand.
    expect(cellKeyOf(0, 0)).toBe(cellKeyOf(edge, edge));
    expect(cellKeyOf(0, 0)).toBe(cellKeyOf(-edge, -edge));
    expect(cellKeyOf(0, 0)).not.toBe(cellKeyOf(AOI_CELL_SIZE, 0));
    expect(cellOf(cellKeyOf(0, 0)).minX).toBe(-AOI_CELL_SIZE / 2);
  });

  it("puts a client with nothing placed in the middle of the world", () => {
    expect(cellKeyOf(Number.NaN, Number.NaN)).toBe(cellKeyOf(0, 0));
  });

  it("goes back to the square it came from", () => {
    const cell = cellOf(cellKeyOf(20, -5));

    expect(cell.minX).toBeLessThanOrEqual(20);
    expect(cell.maxX).toBeGreaterThan(20);
    expect(cell.minZ).toBeLessThanOrEqual(-5);
    expect(cell.maxZ).toBeGreaterThan(-5);
    expect(() => cellOf("nonsense")).toThrow();
  });
});

describe("what a cell is interested in", () => {
  const cell = cellOf(cellKeyOf(0, 0));

  it("measures from the cell, not from a point inside it", () => {
    expect(distanceToCell(cell, cell.minX + 1, cell.minZ + 1)).toBe(0);
    expect(distanceToCell(cell, cell.maxX + 3, cell.minZ + 1)).toBeCloseTo(3, 9);
  });

  it("takes in what is near and leaves out what is far", () => {
    expect(isWithinInterest(cell, cell.maxX + DEFAULT_INTEREST_RADIUS - 0.1, 0, DEFAULT_INTEREST_RADIUS)).toBe(true);
    expect(isWithinInterest(cell, cell.maxX + DEFAULT_INTEREST_RADIUS + 0.1, 0, DEFAULT_INTEREST_RADIUS)).toBe(false);
    expect(isWithinInterest(cell, Number.NaN, 0, DEFAULT_INTEREST_RADIUS)).toBe(false);
  });

  it("covers the whole of the default room from anywhere in it", () => {
    // The room is 14 across, so a jelly in one corner must be sent to someone
    // in the other: the room has to behave exactly as it did.
    const corner = cellOf(cellKeyOf(-7, -7));

    expect(isWithinInterest(corner, 7, 7, DEFAULT_INTEREST_RADIUS)).toBe(true);
  });
});

describe("telling the room a viewer has moved", () => {
  it("says so on the first look, before anything has been reported", () => {
    expect(hasLeftCell(null, { x: 0, z: 0 })).toBe(true);
  });

  it("stays quiet while the camera drifts inside one region", () => {
    expect(hasLeftCell({ x: 1, z: 1 }, { x: 2, z: 2 })).toBe(false);
  });

  it("speaks up when the camera crosses into another region", () => {
    expect(hasLeftCell({ x: 1, z: 1 }, { x: 1 + AOI_CELL_SIZE, z: 1 })).toBe(true);
    expect(hasLeftCell({ x: 1, z: 1 }, { x: 1, z: 1 - AOI_CELL_SIZE })).toBe(true);
  });

  it("says nothing about a camera that has gone nowhere real", () => {
    // Worth refusing here rather than sending the room a point it will only
    // refuse itself.
    expect(hasLeftCell({ x: 1, z: 1 }, { x: Number.NaN, z: 0 })).toBe(false);
    expect(hasLeftCell(null, { x: Number.POSITIVE_INFINITY, z: 0 })).toBe(false);
  });
});

describe("the ground a watcher can see", () => {
  it("is the cell it stands in, and the ones its sight reaches", () => {
    const here = cellKeyOf(0, 0);

    expect(cellsWithinInterest(here, 0)).toEqual([here]);
    // Sight of one cell's width reaches the neighbours but not the corners
    // beyond them.
    expect(cellsWithinInterest(here, AOI_CELL_SIZE).length).toBeGreaterThan(1);
    expect(cellsWithinInterest(here, AOI_CELL_SIZE))
      .toContain(cellKeyOf(AOI_CELL_SIZE, 0));
  });

  it("grows with sight and holds no duplicates", () => {
    const here = cellKeyOf(0, 0);
    const near = cellsWithinInterest(here, AOI_CELL_SIZE);
    const far = cellsWithinInterest(here, AOI_CELL_SIZE * 3);

    expect(far.length).toBeGreaterThan(near.length);
    expect(new Set(far).size).toBe(far.length);
    for (const key of near) expect(far).toContain(key);
  });

  it("is the cell alone when sight is nonsense", () => {
    const here = cellKeyOf(0, 0);

    expect(cellsWithinInterest(here, Number.NaN)).toEqual([here]);
    expect(cellsWithinInterest(here, -1)).toEqual([here]);
  });
});
