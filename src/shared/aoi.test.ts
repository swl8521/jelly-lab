import { describe, expect, it } from "vitest";
import {
  AOI_CELL_SIZE,
  cellKeyOf,
  cellOf,
  distanceToCell,
  isWithinInterest,
} from "./aoi";
import { DEFAULT_INTEREST_RADIUS } from "../physics/WorldBounds";

describe("rounding a viewpoint to a cell", () => {
  it("gives everyone in the same square the same key", () => {
    expect(cellKeyOf(0, 0)).toBe(cellKeyOf(AOI_CELL_SIZE - 0.001, AOI_CELL_SIZE - 0.001));
    expect(cellKeyOf(0, 0)).not.toBe(cellKeyOf(AOI_CELL_SIZE, 0));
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
