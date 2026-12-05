import { describe, expect, it } from "vitest";
import { ParticleLattice, towardsBall } from "./ParticleLattice";
import { Vector3 } from "./math/Vector3";

describe("rounding the lattice towards the ball it fits in", () => {
  it("leaves the grid alone at nothing", () => {
    expect(towardsBall(0.5, -0.5, 0.5, 0)).toEqual({ x: 0.5, y: -0.5, z: 0.5 });
  });

  it("puts a shell of the grid on a sphere at one", () => {
    // Each shell on its own sphere, so the inside is carried along with
    // the outside instead of being flattened into it.
    for (const at of [
      { x: 0.5, y: 0.5, z: 0.5 },
      { x: 0.5, y: -1 / 6, z: 1 / 6 },
      { x: -1 / 6, y: 1 / 6, z: 1 / 6 },
    ]) {
      const to = towardsBall(at.x, at.y, at.z, 1);
      const shell = Math.max(Math.abs(at.x), Math.abs(at.y), Math.abs(at.z));

      expect(Math.hypot(to.x, to.y, to.z)).toBeCloseTo(shell, 12);
    }
  });

  it("keeps the faces where they are and brings the corners in", () => {
    // The jelly stays a unit across however round it is - it sits on the
    // ground where it did, and fills the room it did.
    for (const roundness of [0.3, 0.5, 1]) {
      const face = towardsBall(0.5, 0, 0, roundness);
      expect(face).toEqual({ x: 0.5, y: 0, z: 0 });

      const corner = towardsBall(0.5, 0.5, 0.5, roundness);
      const away = Math.hypot(corner.x, corner.y, corner.z);

      expect(away).toBeLessThan(Math.sqrt(3) / 2);
      expect(away).toBeGreaterThanOrEqual(0.5);
    }
  });

  it("stays put at the middle, which has no direction to be pushed in", () => {
    expect(towardsBall(0, 0, 0, 1)).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("builds a lattice of it, about the centre it was given", () => {
    const round = new ParticleLattice(4, 1, new Vector3(2, 3, 0), 1, 0.5);
    const cube = new ParticleLattice(4, 1, new Vector3(2, 3, 0));

    expect(round.roundness).toBe(0.5);
    expect(cube.roundness).toBe(0);
    expect(round.getParticles()).toHaveLength(64);

    const middle = { x: 2, y: 3, z: 0 };
    const away = (lattice: ParticleLattice) => Math.hypot(
      lattice.getParticle(0, 0, 0).position.x - middle.x,
      lattice.getParticle(0, 0, 0).position.y - middle.y,
      lattice.getParticle(0, 0, 0).position.z - middle.z,
    );

    expect(away(round)).toBeLessThan(away(cube));
    // Half way from the cube's corner to the ball's surface.
    expect(away(round)).toBeCloseTo((Math.sqrt(3) / 2 + 0.5) / 2, 12);
  });

  it("refuses a roundness that is not a fraction", () => {
    for (const bad of [-0.1, 1.1, Number.NaN]) {
      expect(() => new ParticleLattice(4, 1, new Vector3(), 1, bad)).toThrow();
    }
  });
});
