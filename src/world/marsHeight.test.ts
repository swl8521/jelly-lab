import { describe, expect, it } from "vitest";
import { globeShell, groundPatch } from "../objects/MoonGlobe";
import { marsTerrain } from "./marsHeight";
import { towards } from "./moon";

describe("Mars topography", () => {
  it("interpolates across the prime meridian and converges at the poles", () => {
    const bytes = new ArrayBuffer(16);
    const cells = new DataView(bytes);
    [100, 200, 300, 500, -100, -200, -300, -500].forEach((value, i) =>
      cells.setInt16(2 * i, value));
    const terrain = marsTerrain(bytes, 4, 2);
    const radius = (lat: number, lon: number) => {
      const { x, y, z } = towards(lat, lon);
      return terrain.sampleRadius(x, y, z);
    };
    expect(radius(45, 0) - terrain.baseRadius).toBeCloseTo(0.09);
    expect(radius(45, -0.001)).toBeCloseTo(radius(45, 0.001), 5);
    expect(radius(90, 0)).toBeCloseTo(radius(90, 45), 10);
    expect(radius(-90, -45)).toBeCloseTo(radius(-90, 125), 10);
  });

  it("uses the same sampled radius for the local patch and distant globe", () => {
    const bytes = new ArrayBuffer(8);
    const cells = new DataView(bytes);
    [19000, 20000, 21000, 20300].forEach((value, i) => cells.setInt16(2 * i, value));
    const terrain = marsTerrain(bytes, 2, 2);
    const centre = towards(0, 0);
    const radius = terrain.sampleRadius(centre.x, centre.y, centre.z);
    expect(radius).toBeGreaterThan(terrain.baseRadius + 5);
    const patch = groundPatch(centre, 10, 3, null, undefined, 8, terrain);
    const shell = globeShell(8, null, undefined, 0, terrain);
    expect(patch.positions[(1 * patch.columns + 1) * 3 + 2]).toBeCloseTo(radius, 3);
    expect(shell.positions[(2 * shell.columns + 4) * 3 + 2]).toBeCloseTo(radius, 3);
  });

  it("restores each compressed row without carrying the previous row's height across", () => {
    const bytes = new ArrayBuffer(8);
    const cells = new DataView(bytes);
    [100, -600, -700, 900].forEach((value, index) => cells.setInt16(index * 2, value));
    const terrain = marsTerrain(bytes, 2, 2, true);
    expect(terrain.sampleRadius(0, 1, 0) - terrain.baseRadius).toBeCloseTo(-0.06);
    expect(terrain.sampleRadius(0, -1, 0) - terrain.baseRadius).toBeCloseTo(-0.075);
  });
});
