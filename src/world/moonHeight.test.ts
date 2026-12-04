import { describe, expect, it } from "vitest";
import {
  albedoAt, groundFrom, heightAt, HEIGHT_LIFT, MOON_HEIGHT_BAND, readHeights,
} from "./moonHeight";

/** A small field with one hill, in metres, for reading between samples. */
const grid = { minX: 0, minZ: 0, step: 1, width: 4, height: 4 };

function hilly(): Int16Array {
  const heights = new Int16Array(grid.width * grid.height);
  heights[grid.width * 2 + 2] = 4000;

  return heights;
}

describe("how high the ground is", () => {
  it("gives the sample's own height at the middle of its cell", () => {
    // Lifted threefold, and one unit is ten kilometres.
    expect(heightAt(hilly(), 2.5, 2.5, grid)).toBeCloseTo((4000 * HEIGHT_LIFT) / 10_000, 6);
  });

  it("reads between samples rather than from the nearest one", () => {
    // Halfway off the hill is halfway down it. Nearest would make the floor
    // a staircase a jelly trips over.
    const halfway = heightAt(hilly(), 2, 2.5, grid);

    expect(halfway).toBeGreaterThan(0);
    expect(halfway).toBeCloseTo(heightAt(hilly(), 2.5, 2.5, grid) / 2, 6);
  });

  it("is flat outside the grid and for a point that is not one", () => {
    expect(heightAt(hilly(), 99, 0, grid)).toBe(0);
    expect(heightAt(hilly(), 0, -99, grid)).toBe(0);
    expect(heightAt(hilly(), Number.NaN, 0, grid)).toBe(0);
  });

  it("holds the edge rather than falling off it", () => {
    // Half a cell past the last sample is still inside the near side, and a
    // seam of zero at the rim of the map would be a cliff.
    expect(heightAt(hilly(), 3.4, 2.5, grid)).toBeGreaterThan(0);
  });
});

describe("how light the ground is", () => {
  it("runs from a dark mare to a bright highland, and never to black", () => {
    expect(albedoAt(MOON_HEIGHT_BAND.low)).toBeCloseTo(0.45, 6);
    expect(albedoAt(MOON_HEIGHT_BAND.high)).toBeCloseTo(1, 6);
    expect(albedoAt(0)).toBeGreaterThan(0.45);
  });

  it("holds the ends, so the deepest and the tallest are still ground", () => {
    expect(albedoAt(MOON_HEIGHT_BAND.low - 9000)).toBeCloseTo(0.45, 6);
    expect(albedoAt(MOON_HEIGHT_BAND.high + 9000)).toBeCloseTo(1, 6);
  });
});

describe("the grid out of its bytes", () => {
  it("refuses bytes that are not the grid, rather than reading a wrong map", () => {
    expect(readHeights(new ArrayBuffer(8))).toBeNull();
    expect(groundFrom(new ArrayBuffer(8))).toBeNull();
  });

  it("reads a buffer that does not start on a two-byte boundary", () => {
    const small = { minX: 0, minZ: 0, step: 1, width: 2, height: 2 };
    const bytes = new Uint8Array(1 + 8);
    bytes.set([0x10, 0x27], 1);

    const heights = readHeights(bytes.buffer, 1, 8, small);

    expect(heights?.[0]).toBe(10_000);
  });
});
