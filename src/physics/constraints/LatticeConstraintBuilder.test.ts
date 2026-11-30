import { describe, expect, it } from "vitest";
import { LatticeConstraintBuilder } from "./LatticeConstraintBuilder";
import { ParticleLattice } from "../ParticleLattice";
import { PhysicsWorld } from "../PhysicsWorld";
import { Vector3 } from "../math/Vector3";

describe("LatticeConstraintBuilder", () => {
  describe("constraint count", () => {
    it.each([
      [2, 12],
      [3, 54],
      [4, 144],
      [5, 300],
    ])(
      "should generate %i resolution lattice with %i constraints",
      (resolution, expectedCount) => {
        const lattice = new ParticleLattice(resolution);

        const constraints =
          LatticeConstraintBuilder.createStructuralConstraints(
            lattice,
          );

        expect(constraints).toHaveLength(expectedCount);
      },
    );
  });

  describe("connectivity", () => {
    it("should connect particles along the X axis", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      const a = lattice.getParticle(0, 0, 0);
      const b = lattice.getParticle(1, 0, 0);

      expect(
        constraints.some(
          (constraint) =>
            constraint.particleA === a &&
            constraint.particleB === b,
        ),
      ).toBe(true);
    });

    it("should connect particles along the Y axis", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      const a = lattice.getParticle(0, 0, 0);
      const b = lattice.getParticle(0, 1, 0);

      expect(
        constraints.some(
          (constraint) =>
            constraint.particleA === a &&
            constraint.particleB === b,
        ),
      ).toBe(true);
    });

    it("should connect particles along the Z axis", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      const a = lattice.getParticle(0, 0, 0);
      const b = lattice.getParticle(0, 0, 1);

      expect(
        constraints.some(
          (constraint) =>
            constraint.particleA === a &&
            constraint.particleB === b,
        ),
      ).toBe(true);
    });

    it("should only connect directly adjacent particles", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      const epsilon = 1e-8;

      for (const constraint of constraints) {
        const a = constraint.particleA.position;
        const b = constraint.particleB.position;

        const differences = [
          Math.abs(b.x - a.x),
          Math.abs(b.y - a.y),
          Math.abs(b.z - a.z),
        ];

        const changedAxes = differences.filter(
          (difference) => difference > epsilon,
        );

        expect(changedAxes).toHaveLength(1);

        expect(changedAxes[0]).toBeCloseTo(lattice.spacing);
      }
    });

    it("should not generate duplicate particle connections", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      const particles = lattice.getParticles();
      const connections = new Set<string>();

      for (const constraint of constraints) {
        const indexA = particles.indexOf(
          constraint.particleA,
        );

        const indexB = particles.indexOf(
          constraint.particleB,
        );

        expect(indexA).toBeGreaterThanOrEqual(0);
        expect(indexB).toBeGreaterThanOrEqual(0);
        expect(indexA).not.toBe(indexB);

        const key = `${Math.min(indexA, indexB)}-${Math.max(indexA, indexB)}`;

        expect(connections.has(key)).toBe(false);

        connections.add(key);
      }

      expect(connections.size).toBe(constraints.length);
    });
  });

  describe("rest length", () => {
    it("should use lattice spacing as rest length", () => {
      const lattice = new ParticleLattice(4, 1);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      for (const constraint of constraints) {
        expect(constraint.restLength).toBeCloseTo(
          lattice.spacing,
        );
      }
    });

    it("should calculate rest length for custom lattice size", () => {
      const lattice = new ParticleLattice(5, 2);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      expect(lattice.spacing).toBeCloseTo(0.5);

      for (const constraint of constraints) {
        expect(constraint.restLength).toBeCloseTo(0.5);
      }
    });
  });

  describe("stiffness", () => {
    it("should use default stiffness of 1", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      for (const constraint of constraints) {
        expect(constraint.stiffness).toBe(1);
      }
    });

    it("should apply custom stiffness to all constraints", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
          0.5,
        );

      for (const constraint of constraints) {
        expect(constraint.stiffness).toBe(0.5);
      }
    });

    it.each([-0.1, 1.1, NaN, Infinity, -Infinity])(
      "should reject invalid stiffness: %s",
      (stiffness) => {
        const lattice = new ParticleLattice(4);

        expect(() =>
          LatticeConstraintBuilder.createStructuralConstraints(
            lattice,
            stiffness,
          ),
        ).toThrow("Stiffness must be between 0 and 1");
      },
    );
  });

  describe("physics world integration", () => {
    it("should register all lattice particles and constraints", () => {
      const world = new PhysicsWorld();
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      for (const particle of lattice.getParticles()) {
        world.addParticle(particle);
      }

      for (const constraint of constraints) {
        world.addConstraint(constraint);
      }

      expect(world.particleCount).toBe(64);
      expect(world.constraintCount).toBe(144);
    });

    it("should preserve lattice structure during free fall", () => {
      const world = new PhysicsWorld();

      const lattice = new ParticleLattice(
        4,
        1,
        new Vector3(0, 3, 0),
      );

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      for (const particle of lattice.getParticles()) {
        world.addParticle(particle);
      }

      for (const constraint of constraints) {
        world.addConstraint(constraint);
      }

      const initialY = lattice.getParticle(0, 0, 0).position.y;

      for (let i = 0; i < 60; i++) {
        world.step(1 / 60);
      }

      expect(
        lattice.getParticle(0, 0, 0).position.y,
      ).toBeLessThan(initialY);

      for (const constraint of constraints) {
        const distance = constraint.particleB.position
          .clone()
          .sub(constraint.particleA.position)
          .length();

        expect(distance).toBeCloseTo(
          constraint.restLength,
        );
      }
    });
  });
});