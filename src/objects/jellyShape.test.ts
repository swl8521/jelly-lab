import { describe, expect, it } from "vitest";
import {
  BALL_RADIUS, type JellyShape, readShapePreference, shapedVertex, writeShapePreference,
} from "./jellyShape";

/** Corners, face middles and a point of the rounded edge between them. */
const surface = [
  { x: 0.5, y: 0, z: 0 },
  { x: 0, y: -0.5, z: 0 },
  { x: 0.45, y: 0.45, z: 0.45 },
  { x: 0.5, y: 0.4, z: -0.2 },
  { x: -0.3, y: 0.5, z: 0.1 },
];

describe("the shape a jelly is drawn as", () => {
  it("draws the Moon as a complete sphere including its lower half", () => {
    for (const at of surface) {
      const to = shapedVertex("moon", at.x, at.y, at.z);
      expect(Math.hypot(to.x, to.y, to.z)).toBeCloseTo(BALL_RADIUS, 10);
      expect(to).toEqual(shapedVertex("ball", at.x, at.y, at.z));
    }
    expect(shapedVertex("moon", 0, 0.5, 0)).toEqual({ x: 0, y: 0.5, z: 0 });
    expect(shapedVertex("moon", 0, -0.5, 0)).toEqual({ x: 0, y: -0.5, z: 0 });
  });
  it("leaves the box alone", () => {
    for (const at of surface) expect(shapedVertex("box", at.x, at.y, at.z)).toEqual(at);
  });

  it("puts every vertex of the ball the same distance from the middle", () => {
    for (const at of surface) {
      const to = shapedVertex("ball", at.x, at.y, at.z);

      expect(Math.hypot(to.x, to.y, to.z)).toBeCloseTo(BALL_RADIUS, 10);
    }
  });

  it("keeps each vertex on its own side of the middle", () => {
    // The ball is the box's surface pushed out from the middle, so the
    // mesh keeps every triangle it had: nothing crosses over anything.
    for (const at of surface) {
      const to = shapedVertex("ball", at.x, at.y, at.z);
      const along = to.x * at.x + to.y * at.y + to.z * at.z;

      expect(along).toBeGreaterThan(0);
    }
  });

  it("fits inside the lattice, touching it at the middle of each face", () => {
    // The lattice is the unit box, and the floor is where its underside
    // is: a ball any wider would hang in the air at rest, and any
    // narrower would sink into the ground.
    const under = shapedVertex("ball", 0, -0.5, 0);

    expect(under.y).toBeCloseTo(-0.5, 10);

    for (const at of surface) {
      const to = shapedVertex("ball", at.x, at.y, at.z);

      for (const along of [to.x, to.y, to.z]) {
        expect(Math.abs(along)).toBeLessThanOrEqual(0.5 + 1e-12);
      }
    }
  });

  it("stays put at the middle, where there is no direction to push out", () => {
    // Nothing on a box's surface is at its middle, so this never happens -
    // but a zero would come back as a not-a-number and take the mesh with it.
    expect(shapedVertex("ball", 0, 0, 0)).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe("remembering the shape", () => {
  function store(start: Record<string, string> = {}) {
    const held = { ...start };

    return {
      getItem: (key: string) => held[key] ?? null,
      setItem: (key: string, value: string) => { held[key] = value; },
      held,
    };
  }

  it("starts with the Moon sphere", () => {
    expect(readShapePreference(store())).toBe("moon");
  });

  it("comes back as it was left", () => {
    for (const shape of ["moon", "ball", "box"] as JellyShape[]) {
      const kept = store();

      writeShapePreference(shape, kept);
      expect(readShapePreference(kept)).toBe(shape);
    }
  });

  it("shrugs at a storage that will not have it", () => {
    // A private window throws rather than storing. That is a reason to
    // carry on with the usual shape, not to take the page down.
    const broken = {
      getItem() { throw new Error("denied"); },
      setItem() { throw new Error("denied"); },
    };

    expect(readShapePreference(broken)).toBe("moon");
    expect(() => writeShapePreference("ball", broken)).not.toThrow();
  });
});
