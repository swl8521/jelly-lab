import { describe, expect, it } from "vitest";
import { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";
import { GrabConstraint } from "./GrabConstraint";

describe("XPBD grab constraint", () => {
  it("distributes one surface constraint by squared interpolation weights and inverse masses", () => {
    const a = new Particle(new Vector3(), 1);
    const b = new Particle(new Vector3(1, 0, 0), 2);
    const grab = new GrabConstraint({ particles: [a, b], weights: [0.25, 0.75] }, new Vector3(0.75, 1, 0), 0);
    grab.beginStep();
    for (let i = 0; i < 10; i++) grab.solve(1 / 60);
    expect(a.predictedPosition.y).toBeCloseTo(0.25 / 0.34375, 12);
    expect(b.predictedPosition.y).toBeCloseTo(0.375 / 0.34375, 12);
    expect(a.predictedPosition.y * 0.25 + b.predictedPosition.y * 0.75).toBeCloseTo(1, 12);
    expect(grab.containsParticle(a)).toBe(true);
    expect(grab.containsParticle(b)).toBe(true);
  });

  it("merges repeated particle references and keeps fixed contributors still", () => {
    const a = new Particle(new Vector3(), 0);
    const b = new Particle(new Vector3(1, 0, 0));
    const grab = new GrabConstraint({ particles: [a, b, b], weights: [0.5, 0.25, 0.25] }, new Vector3(0.5, 1, 0), 0);
    grab.beginStep();
    grab.solve(1 / 60);
    expect(grab.binding.particles).toHaveLength(2);
    expect(a.predictedPosition).toEqual(a.position);
    expect(b.predictedPosition.y).toBeCloseTo(2, 12);
  });

  it.each([{ weights: [] }, { weights: [0] }, { weights: [-1] }, { weights: [NaN] }, { weights: [Infinity] }])("rejects unusable binding weights %j", ({ weights }) => {
    const particle = new Particle(new Vector3());
    expect(() => new GrabConstraint({ particles: [particle], weights }, new Vector3())).toThrow();
  });
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    it.each([1, 2])(`uses mass and compliance on every axis at dt=${dt}, mass=%s`, (mass) => {
      const particle = new Particle(new Vector3(), mass);
      const target = new Vector3(1, -2, 3);
      const compliance = 0.0001;
      const constraint = new GrabConstraint(particle, target, compliance);
      target.set(99, 99, 99); // Constraint owns a copy.
      constraint.beginStep();
      for (let i = 0; i < 10; i++) constraint.solve(dt);
      const fraction = 1 / (1 + mass * compliance / (dt * dt));
      expect(particle.predictedPosition.x).toBeCloseTo(fraction, 12);
      expect(particle.predictedPosition.y).toBeCloseTo(-2 * fraction, 12);
      expect(particle.predictedPosition.z).toBeCloseTo(3 * fraction, 12);
      const previousX = particle.predictedPosition.x;
      constraint.beginStep();
      constraint.solve(dt);
      expect(particle.predictedPosition.x).toBeGreaterThan(previousX);
      constraint.setTarget(new Vector3(-1, 0, 0));
      constraint.solve(dt);
      expect(particle.predictedPosition.x).toBeLessThan(previousX);
      expect(particle.position).toEqual(new Vector3());
    });
  }

  it("supports a hard target and leaves fixed particles unchanged", () => {
    const movable = new Particle(new Vector3());
    const fixed = new Particle(new Vector3(), 0);
    const target = new Vector3(1, 2, 3);
    for (const particle of [movable, fixed]) {
      const constraint = new GrabConstraint(particle, target, 0);
      constraint.beginStep();
      constraint.solve(1 / 60);
      expect(constraint.containsParticle(particle)).toBe(true);
    }
    expect(movable.predictedPosition).toEqual(target);
    expect(fixed.predictedPosition).toEqual(new Vector3());
  });

  it.each([-1, NaN, Infinity, -Infinity])("rejects invalid compliance %s", (compliance) => {
    expect(() => new GrabConstraint(new Particle(new Vector3()), new Vector3(), compliance))
      .toThrow("Compliance must be finite and non-negative");
  });

  it.each([0, -1, NaN, Infinity])("rejects invalid timestep %s", (dt) => {
    const constraint = new GrabConstraint(new Particle(new Vector3()), new Vector3());
    expect(() => constraint.solve(dt)).toThrow("Delta time must be a finite positive number");
  });
});
