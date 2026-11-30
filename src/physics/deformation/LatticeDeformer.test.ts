import { describe, expect, it } from "vitest";
import { ParticleLattice } from "../ParticleLattice";
import { Vector3 } from "../math/Vector3";
import { LatticeDeformer } from "./LatticeDeformer";

describe("LatticeDeformer", () => {
  function createDeformer() {
    const lattice = new ParticleLattice(
      4,
      1,
      new Vector3(),
    );

    const deformer = new LatticeDeformer(lattice);

    return { lattice, deformer };
  }

  it("should interpolate corner positions", () => {
    const { deformer } = createDeformer();
    const target = new Vector3();

    deformer.interpolate(0, 0, 0, target);

    expect(target).toEqual(
      new Vector3(-0.5, -0.5, -0.5),
    );

    deformer.interpolate(1, 1, 1, target);

    expect(target).toEqual(
      new Vector3(0.5, 0.5, 0.5),
    );
  });

  it("should interpolate the center position", () => {
    const { deformer } = createDeformer();

    const result = deformer.interpolate(
      0.5,
      0.5,
      0.5,
      new Vector3(),
    );

    expect(result.x).toBeCloseTo(0);
    expect(result.y).toBeCloseTo(0);
    expect(result.z).toBeCloseTo(0);
  });

  it("should produce weights that sum to one", () => {
    const { deformer } = createDeformer();

    const binding = deformer.createBinding(
      0.23,
      0.47,
      0.81,
    );

    const sum = binding.weights.reduce(
      (total, weight) => total + weight,
      0,
    );

    expect(binding.particles).toHaveLength(8);
    expect(binding.weights).toHaveLength(8);
    expect(sum).toBeCloseTo(1, 10);
  });

  it("should match direct interpolation", () => {
    const { lattice, deformer } = createDeformer();

    lattice.getParticle(1, 1, 2).position.y += 0.4;
    lattice.getParticle(0, 2, 3).position.x -= 0.2;

    const u = 0.23;
    const v = 0.47;
    const w = 0.81;

    const direct = deformer.interpolate(
      u, v, w, new Vector3(),
    );

    const binding = deformer.createBinding(u, v, w);

    const bound = deformer.evaluateBinding(
      binding,
      new Vector3(),
    );

    expect(bound.x).toBeCloseTo(direct.x, 10);
    expect(bound.y).toBeCloseTo(direct.y, 10);
    expect(bound.z).toBeCloseTo(direct.z, 10);
  });

  it("should reflect particle movement after binding", () => {
    const { lattice, deformer } = createDeformer();

    const binding = deformer.createBinding(
      0.5, 0.5, 0.5,
    );

    const target = new Vector3();

    deformer.evaluateBinding(binding, target);

    expect(target.y).toBeCloseTo(0);

    lattice.getParticle(1, 1, 1).position.y += 1;

    deformer.evaluateBinding(binding, target);

    expect(target.y).toBeCloseTo(0.125, 10);
  });
});