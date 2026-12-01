import { describe, expect, it } from "vitest";
import { DistanceConstraint } from "./DistanceConstraint";
import { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";

describe("DistanceConstraint", () => {
  describe("initialization", () => {
    it("should store particle references", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      expect(constraint.particleA).toBe(a);
      expect(constraint.particleB).toBe(b);
    });

    it("should calculate rest length from initial positions", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(3, 4, 0));

      const constraint = new DistanceConstraint(a, b);

      expect(constraint.restLength).toBeCloseTo(5);
    });

    it("should initialize with default compliance", () => {
      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      expect(constraint.compliance).toBe(0);
    });

    it("should preserve rest length after particles move", () => {
      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      b.position.set(3, 0, 0);
      b.predictedPosition.set(3, 0, 0);

      expect(constraint.restLength).toBeCloseTo(1);
    });
  });

  describe("position correction", () => {
    it("should correct stretched particles", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      b.predictedPosition.set(2, 0, 0);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(0.5);
      expect(b.predictedPosition.x).toBeCloseTo(1.5);
    });

    it("should correct compressed particles", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      b.predictedPosition.set(0.5, 0, 0);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(-0.25);
      expect(b.predictedPosition.x).toBeCloseTo(0.75);
    });

    it("should not move particles at rest length", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(0);
      expect(b.predictedPosition.x).toBeCloseTo(1);
    });

    it("should correct distance in three dimensions", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 1, 1));

      const constraint = new DistanceConstraint(a, b);

      b.predictedPosition.set(2, 2, 2);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(0.5);
      expect(a.predictedPosition.y).toBeCloseTo(0.5);
      expect(a.predictedPosition.z).toBeCloseTo(0.5);

      expect(b.predictedPosition.x).toBeCloseTo(1.5);
      expect(b.predictedPosition.y).toBeCloseTo(1.5);
      expect(b.predictedPosition.z).toBeCloseTo(1.5);

      const distance = b.predictedPosition
        .clone()
        .sub(a.predictedPosition)
        .length();

      expect(distance).toBeCloseTo(constraint.restLength);
    });
  });

  describe("mass weighting", () => {
    it("should move lighter particles more than heavier particles", () => {
      const a = new Particle(new Vector3(0, 0, 0), 1);
      const b = new Particle(new Vector3(1, 0, 0), 2);

      const constraint = new DistanceConstraint(a, b);

      b.predictedPosition.set(2, 0, 0);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(2 / 3);
      expect(b.predictedPosition.x).toBeCloseTo(5 / 3);
    });

    it("should not move fixed particle A", () => {
      const a = new Particle(new Vector3(0, 0, 0), 0);
      const b = new Particle(new Vector3(1, 0, 0), 1);

      const constraint = new DistanceConstraint(a, b);

      b.predictedPosition.set(2, 0, 0);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(0);
      expect(b.predictedPosition.x).toBeCloseTo(1);
    });

    it("should not move fixed particle B", () => {
      const a = new Particle(new Vector3(0, 0, 0), 1);
      const b = new Particle(new Vector3(1, 0, 0), 0);

      const constraint = new DistanceConstraint(a, b);

      a.predictedPosition.set(-1, 0, 0);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(0);
      expect(b.predictedPosition.x).toBeCloseTo(1);
    });

    it("should not correct two fixed particles", () => {
      const a = new Particle(new Vector3(0, 0, 0), 0);
      const b = new Particle(new Vector3(1, 0, 0), 0);

      const constraint = new DistanceConstraint(a, b);

      b.predictedPosition.set(2, 0, 0);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(0);
      expect(b.predictedPosition.x).toBeCloseTo(2);
    });
  });

  describe("compliance", () => {
    it("should apply full correction with compliance 0", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b, 0);

      b.predictedPosition.set(2, 0, 0);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(0.5);
      expect(b.predictedPosition.x).toBeCloseTo(1.5);
    });

    it("should apply partial correction with nonzero compliance", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b, 2 / 3600);

      b.predictedPosition.set(2, 0, 0);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(0.25);
      expect(b.predictedPosition.x).toBeCloseTo(1.75);
    });

    it("should approach zero correction with very large compliance", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b, 1e6);

      b.predictedPosition.set(2, 0, 0);

      constraint.solve(1 / 60);

      expect(a.predictedPosition.x).toBeCloseTo(0);
      expect(b.predictedPosition.x).toBeCloseTo(2);
    });
  });

  describe("stability", () => {
    it("should handle overlapping particles without NaN", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      b.predictedPosition.copy(a.predictedPosition);

      constraint.solve(1 / 60);

      expect(a.predictedPosition).toEqual(new Vector3());
      expect(b.predictedPosition).toEqual(new Vector3());
    });

    it("should retain elastic deformation when solving repeatedly", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b, 2 / 3600);

      b.predictedPosition.set(2, 0, 0);

      for (let i = 0; i < 10; i++) {
        constraint.solve(1 / 60);
      }

      const distance = b.predictedPosition
        .clone()
        .sub(a.predictedPosition)
        .length();

      expect(distance).toBeCloseTo(1.5);
    });

    it("should only modify predicted positions", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      a.velocity.set(1, 2, 3);
      b.velocity.set(4, 5, 6);

      b.predictedPosition.set(2, 0, 0);

      constraint.solve(1 / 60);

      expect(a.position).toEqual(new Vector3(0, 0, 0));
      expect(b.position).toEqual(new Vector3(1, 0, 0));

      expect(a.previousPosition).toEqual(new Vector3(0, 0, 0));
      expect(b.previousPosition).toEqual(new Vector3(1, 0, 0));

      expect(a.velocity).toEqual(new Vector3(1, 2, 3));
      expect(b.velocity).toEqual(new Vector3(4, 5, 6));

      expect(a.predictedPosition.x).toBeCloseTo(0.5);
      expect(b.predictedPosition.x).toBeCloseTo(1.5);
    });
  });

  describe("validation", () => {
    it("should reject the same particle reference", () => {
      const particle = new Particle(new Vector3());

      expect(
        () => new DistanceConstraint(particle, particle),
      ).toThrow("Constraint requires two different particles");
    });

    it.each([-0.1, -1.1, NaN, Infinity, -Infinity])(
      "should reject invalid compliance: %s",
      (compliance) => {
        const a = new Particle(new Vector3());
        const b = new Particle(new Vector3(1, 0, 0));

        expect(
          () => new DistanceConstraint(a, b, compliance),
        ).toThrow("Compliance must be finite and non-negative");
      },
    );
  });

  describe("particle membership", () => {
    it("should contain particle A", () => {
      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      expect(constraint.containsParticle(a)).toBe(true);
    });

    it("should contain particle B", () => {
      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      expect(constraint.containsParticle(b)).toBe(true);
    });

    it("should not contain a different particle at the same position", () => {
      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));
      const c = new Particle(new Vector3());

      const constraint = new DistanceConstraint(a, b);

      expect(constraint.containsParticle(c)).toBe(false);
    });
  });
});
