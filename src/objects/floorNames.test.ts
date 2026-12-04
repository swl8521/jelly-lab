import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { drapedOver, NAME_SIZE } from "./floorNames";

/** A crater rim: flat, then a wall, then flat again. */
const rim = (x: number) => Math.max(0, Math.min(1, x - 2));

describe("a name laid over the ground", () => {
  it("clears the ground under every part of it, not just under its middle", () => {
    const geometry = drapedOver({ x: 2.5, z: 0 }, 6, NAME_SIZE, 0.125, rim);
    const positions = geometry.getAttribute("position");

    for (let i = 0; i < positions.count; i++) {
      // The ground right under this corner.
      expect(positions.getY(i) - rim(positions.getX(i))).toBeCloseTo(0.125, 6);
    }
  });

  it("covers the rectangle the name is written on", () => {
    const geometry = drapedOver({ x: 10, z: -4 }, 8, NAME_SIZE, 0.1);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox as THREE.Box3;

    expect(box.min.x).toBeCloseTo(6, 6);
    expect(box.max.x).toBeCloseTo(14, 6);
    expect(box.min.z).toBeCloseTo(-4 - NAME_SIZE / 2, 6);
    expect(box.max.z).toBeCloseTo(-4 + NAME_SIZE / 2, 6);
  });

  it("reads northward, the way the map does", () => {
    const geometry = drapedOver({ x: 0, z: 0 }, 4, NAME_SIZE, 0.1);
    const positions = geometry.getAttribute("position");
    const uvs = geometry.getAttribute("uv");

    // The top of the picture goes to the north edge, which is the low z.
    let northern = 0;
    for (let i = 1; i < positions.count; i++) {
      if (positions.getZ(i) < positions.getZ(northern)) northern = i;
    }
    expect(uvs.getY(northern)).toBeCloseTo(1, 6);
  });

  it("faces upward, so a name is not lit from under the floor", () => {
    const geometry = drapedOver({ x: 2.5, z: 0 }, 6, NAME_SIZE, 0.125, rim);
    geometry.computeVertexNormals();

    const normals = geometry.getAttribute("normal");
    for (let i = 0; i < normals.count; i++) expect(normals.getY(i)).toBeGreaterThan(0);
  });

  it("stays flat where there is no ground to follow", () => {
    const positions = drapedOver({ x: 0, z: 0 }, 4, NAME_SIZE, 0.1).getAttribute("position");

    for (let i = 0; i < positions.count; i++) expect(positions.getY(i)).toBeCloseTo(0.1, 6);
  });
});
