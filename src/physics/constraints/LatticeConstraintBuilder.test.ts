import { describe, expect, it } from "vitest";
import { LatticeConstraintBuilder } from "./LatticeConstraintBuilder";
import { ParticleLattice } from "../ParticleLattice";
import { PhysicsWorld } from "../PhysicsWorld";
import { Vector3 } from "../math/Vector3";
import type { VolumeConstraint } from "./VolumeConstraint";

function collectTetrahedronFaces(
  lattice: ParticleLattice,
  constraints: readonly VolumeConstraint[],
): Map<string, number> {
  const particles = lattice.getParticles();
  const faceCounts = new Map<string, number>();

  for (const constraint of constraints) {
    const a = particles.indexOf(constraint.particleA);
    const b = particles.indexOf(constraint.particleB);
    const c = particles.indexOf(constraint.particleC);
    const d = particles.indexOf(constraint.particleD);

    const faces = [
      [a, b, c],
      [a, b, d],
      [a, c, d],
      [b, c, d],
    ];

    for (const face of faces) {
      const key = face
        .sort((a, b) => a - b)
        .join(",");

      faceCounts.set(
        key,
        (faceCounts.get(key) ?? 0) + 1,
      );
    }
  }

  return faceCounts;
}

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

  describe("compliance", () => {
    it("should use default compliance of 0", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      for (const constraint of constraints) {
        expect(constraint.compliance).toBe(0);
      }
    });

    it("should apply custom compliance to all constraints", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
          0.5,
        );

      for (const constraint of constraints) {
        expect(constraint.compliance).toBe(0.5);
      }
    });

    it.each([-0.1, -1.1, NaN, Infinity, -Infinity])(
      "should reject invalid compliance: %s",
      (compliance) => {
        const lattice = new ParticleLattice(4);

        expect(() =>
          LatticeConstraintBuilder.createStructuralConstraints(
            lattice,
            compliance,
          ),
        ).toThrow("Compliance must be finite and non-negative");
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

  describe("constraint count", () => {
    it.each([
      [2, 16],
      [3, 104],
      [4, 324],
      [5, 736],
    ])(
      "should generate %i resolution lattice with %i shear constraints",
      (resolution, expectedCount) => {
        const lattice = new ParticleLattice(resolution);

        const constraints =
          LatticeConstraintBuilder.createShearConstraints(
            lattice,
          );

        expect(constraints).toHaveLength(expectedCount);
      },
    );
  });

  describe("connectivity", () => {
    it("should connect face diagonal particles", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createShearConstraints(
          lattice,
        );

      const a = lattice.getParticle(0, 0, 0);
      const b = lattice.getParticle(1, 1, 0);

      expect(
        constraints.some(
          (constraint) =>
            constraint.particleA === a &&
            constraint.particleB === b,
        ),
      ).toBe(true);
    });

    it("should connect body diagonal particles", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createShearConstraints(
          lattice,
        );

      const a = lattice.getParticle(0, 0, 0);
      const b = lattice.getParticle(1, 1, 1);

      expect(
        constraints.some(
          (constraint) =>
            constraint.particleA === a &&
            constraint.particleB === b,
        ),
      ).toBe(true);
    });

    it("should support negative diagonal offsets", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createShearConstraints(
          lattice,
        );

      const a = lattice.getParticle(0, 1, 1);
      const b = lattice.getParticle(1, 0, 0);

      expect(
        constraints.some(
          (constraint) =>
            constraint.particleA === a &&
            constraint.particleB === b,
        ),
      ).toBe(true);
    });

    it("should only connect adjacent diagonal particles", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createShearConstraints(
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

        expect(changedAxes.length).toBeGreaterThanOrEqual(2);
        expect(changedAxes.length).toBeLessThanOrEqual(3);

        for (const difference of changedAxes) {
          expect(difference).toBeCloseTo(lattice.spacing);
        }
      }
    });
  });

  describe("rest length", () => {
    it("should calculate correct face diagonal rest lengths", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createShearConstraints(
          lattice,
        );

      const expectedLength = lattice.spacing * Math.sqrt(2);

      const faceConstraints = constraints.filter(
        (constraint) =>
          Math.abs(
            constraint.restLength - expectedLength,
          ) < 1e-8,
      );

      expect(faceConstraints).toHaveLength(216);

      for (const constraint of faceConstraints) {
        expect(constraint.restLength).toBeCloseTo(
          expectedLength,
        );
      }
    });

    it("should calculate correct body diagonal rest lengths", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createShearConstraints(
          lattice,
        );

      const expectedLength = lattice.spacing * Math.sqrt(3);

      const bodyConstraints = constraints.filter(
        (constraint) =>
          Math.abs(
            constraint.restLength - expectedLength,
          ) < 1e-8,
      );

      expect(bodyConstraints).toHaveLength(108);

      for (const constraint of bodyConstraints) {
        expect(constraint.restLength).toBeCloseTo(
          expectedLength,
        );
      }
    });
  });

  describe("uniqueness", () => {
    it("should not generate duplicate shear connections", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createShearConstraints(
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

      expect(connections.size).toBe(324);
    });

    it("should not overlap with structural connections", () => {
      const lattice = new ParticleLattice(4);

      const structural =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
        );

      const shear =
        LatticeConstraintBuilder.createShearConstraints(
          lattice,
        );

      const particles = lattice.getParticles();
      const connections = new Set<string>();

      for (const constraint of [...structural, ...shear]) {
        const indexA = particles.indexOf(
          constraint.particleA,
        );

        const indexB = particles.indexOf(
          constraint.particleB,
        );

        const key = `${Math.min(indexA, indexB)}-${Math.max(indexA, indexB)}`;

        expect(connections.has(key)).toBe(false);

        connections.add(key);
      }

      expect(connections.size).toBe(468);
    });
  });

  describe("compliance", () => {
    it("should use default compliance of 0", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createShearConstraints(
          lattice,
        );

      for (const constraint of constraints) {
        expect(constraint.compliance).toBe(0);
      }
    });

    it("should apply custom compliance to all shear constraints", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createShearConstraints(
          lattice,
          0.0001,
        );

      for (const constraint of constraints) {
        expect(constraint.compliance).toBe(0.0001);
      }
    });

    it.each([-0.1, -1.1, NaN, Infinity, -Infinity])(
      "should reject invalid compliance: %s",
      (compliance) => {
        const lattice = new ParticleLattice(4);

        expect(() =>
          LatticeConstraintBuilder.createShearConstraints(
            lattice,
            compliance,
          ),
        ).toThrow("Compliance must be finite and non-negative");
      },
    );
  });

  describe("physics world integration", () => {
    it("should register structural and shear constraints", () => {
      const world = new PhysicsWorld();
      const lattice = new ParticleLattice(4);

      const structural =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
          0,
        );

      const shear =
        LatticeConstraintBuilder.createShearConstraints(
          lattice,
          0.0001,
        );

      for (const particle of lattice.getParticles()) {
        world.addParticle(particle);
      }

      for (const constraint of [...structural, ...shear]) {
        world.addConstraint(constraint);
      }

      expect(world.particleCount).toBe(64);
      expect(world.constraintCount).toBe(468);
    });

    it("should remain stable during floor collision", () => {
      const world = new PhysicsWorld();

      world.floorCollisionEnabled = true;
      world.floorHeight = 0;
      world.solverIterations = 5;

      const lattice = new ParticleLattice(
        4,
        1,
        new Vector3(0, 3, 0),
      );

      const structural =
        LatticeConstraintBuilder.createStructuralConstraints(
          lattice,
          0,
        );

      const shear =
        LatticeConstraintBuilder.createShearConstraints(
          lattice,
          0.0001,
        );

      const particles = lattice.getParticles();

      for (const particle of particles) {
        world.addParticle(particle);
      }

      for (const constraint of [...structural, ...shear]) {
        world.addConstraint(constraint);
      }

      for (let i = 0; i < 300; i++) {
        world.step(1 / 60);

        for (const particle of particles) {
          expect(
            Number.isFinite(particle.position.x),
          ).toBe(true);

          expect(
            Number.isFinite(particle.position.y),
          ).toBe(true);

          expect(
            Number.isFinite(particle.position.z),
          ).toBe(true);

          expect(particle.position.y)
            .toBeGreaterThanOrEqual(0);
        }
      }

      const minY = Math.min(
        ...particles.map((particle) => particle.position.y),
      );

      expect(minY).toBeCloseTo(0);
    });
  });

  describe("createBendingConstraints", () => {
    it("should create no constraints for resolution 2", () => {
      const lattice = new ParticleLattice(2);

      const constraints =
        LatticeConstraintBuilder.createBendingConstraints(lattice);

      expect(constraints).toHaveLength(0);
    });

    it.each([
      [3, 27],
      [4, 96],
      [5, 225],
      [6, 432],
    ])(
      "should create correct constraint count for resolution %i",
      (resolution, expectedCount) => {
        const lattice = new ParticleLattice(resolution);

        const constraints =
          LatticeConstraintBuilder.createBendingConstraints(lattice);

        expect(constraints).toHaveLength(expectedCount);
      },
    );

    it("should connect particles two grid steps apart", () => {
      const lattice = new ParticleLattice(4, 1);

      const constraints =
        LatticeConstraintBuilder.createBendingConstraints(lattice);

      const expectedLength = 2 / 3;

      for (const constraint of constraints) {
        expect(constraint.restLength)
          .toBeCloseTo(expectedLength, 10);
      }
    });

    it("should connect particles only along grid axes", () => {
      const lattice = new ParticleLattice(4, 1);

      const constraints =
        LatticeConstraintBuilder.createBendingConstraints(lattice);

      const expectedLength = 2 / 3;

      for (const constraint of constraints) {
        const difference = constraint.particleB.position
          .clone()
          .sub(constraint.particleA.position);

        const components = [
          Math.abs(difference.x),
          Math.abs(difference.y),
          Math.abs(difference.z),
        ];

        const nonZeroComponents = components.filter(
          (value) => value > 1e-8,
        );

        expect(nonZeroComponents).toHaveLength(1);

        expect(nonZeroComponents[0])
          .toBeCloseTo(expectedLength, 10);
      }
    });

    it("should not create duplicate constraints", () => {
      const lattice = new ParticleLattice(4);

      const particles = lattice.getParticles();

      const constraints =
        LatticeConstraintBuilder.createBendingConstraints(lattice);

      const pairs = new Set<string>();

      for (const constraint of constraints) {
        const indexA = particles.indexOf(constraint.particleA);
        const indexB = particles.indexOf(constraint.particleB);

        expect(indexA).toBeGreaterThanOrEqual(0);
        expect(indexB).toBeGreaterThanOrEqual(0);
        expect(indexA).not.toBe(indexB);

        const key = [
          Math.min(indexA, indexB),
          Math.max(indexA, indexB),
        ].join("-");

        expect(pairs.has(key)).toBe(false);

        pairs.add(key);
      }

      expect(pairs.size).toBe(constraints.length);
    });

    it("should use default compliance of 0", () => {
      const lattice = new ParticleLattice(4);

      const constraints =
        LatticeConstraintBuilder.createBendingConstraints(lattice);

      for (const constraint of constraints) {
        expect(constraint.compliance).toBe(0);
      }
    });

    it.each([0, 0.5, 1])(
      "should apply custom compliance %f",
      (compliance) => {
        const lattice = new ParticleLattice(4);

        const constraints =
          LatticeConstraintBuilder.createBendingConstraints(
            lattice,
            compliance,
          );

        for (const constraint of constraints) {
          expect(constraint.compliance).toBe(compliance);
        }
      },
    );

    it("should not modify particle state", () => {
      const lattice = new ParticleLattice(4);

      const particles = lattice.getParticles();

      const before = particles.map((particle) => ({
        position: particle.position.clone(),
        previousPosition: particle.previousPosition.clone(),
        predictedPosition: particle.predictedPosition.clone(),
        velocity: particle.velocity.clone(),
        inverseMass: particle.inverseMass,
      }));

      LatticeConstraintBuilder.createBendingConstraints(lattice);

      particles.forEach((particle, index) => {
        expect(particle.position)
          .toEqual(before[index].position);

        expect(particle.previousPosition)
          .toEqual(before[index].previousPosition);

        expect(particle.predictedPosition)
          .toEqual(before[index].predictedPosition);

        expect(particle.velocity)
          .toEqual(before[index].velocity);

        expect(particle.inverseMass)
          .toBe(before[index].inverseMass);
      });
    });

    it.each([
      -0.1,
      -1.1,
      NaN,
      Infinity,
      -Infinity,
    ])(
      "should reject invalid compliance %s",
      (compliance) => {
        const lattice = new ParticleLattice(4);

        expect(() =>
          LatticeConstraintBuilder.createBendingConstraints(
            lattice,
            compliance,
          ),
        ).toThrow("Compliance must be finite and non-negative");
      },
    );

    it("should reject invalid compliance even when no constraints are created", () => {
      const lattice = new ParticleLattice(2);

      expect(() =>
        LatticeConstraintBuilder.createBendingConstraints(
          lattice,
          -1,
        ),
      ).toThrow("Compliance must be finite and non-negative");
    });

    it("should resist bending by restoring the endpoint distance", () => {
      const lattice = new ParticleLattice(3, 2);

      const particleA = lattice.getParticle(0, 1, 1);
      const particleB = lattice.getParticle(1, 1, 1);
      const particleC = lattice.getParticle(2, 1, 1);

      const constraints =
        LatticeConstraintBuilder.createBendingConstraints(
          lattice,
          0.3,
        );

      const bendingConstraint = constraints.find(
        (constraint) =>
          constraint.containsParticle(particleA) &&
          constraint.containsParticle(particleC),
      );

      if (!bendingConstraint) {
        throw new Error("Expected bending constraint");
      }

      // 굽혀진 상태 구성
      particleA.predictedPosition.set(-0.8, 0, 0);
      particleB.predictedPosition.set(0, -0.6, 0);
      particleC.predictedPosition.set(0.8, 0, 0);

      const before = particleC.predictedPosition
        .clone()
        .sub(particleA.predictedPosition)
        .length();

      expect(before).toBeCloseTo(1.6, 10);
      expect(bendingConstraint.restLength).toBeCloseTo(2, 10);

      bendingConstraint.solve(1 / 60);

      const after = particleC.predictedPosition
        .clone()
        .sub(particleA.predictedPosition)
        .length();

      expect(after).toBeGreaterThan(before);
      expect(after).toBeCloseTo(1.6 + 0.8 / (2 + 0.3 * 3600), 10);
    });
  });

  describe("createVolumeConstraints", () => {
    it.each([
      [2, 6],
      [3, 48],
      [4, 162],
      [5, 384],
      [6, 750],
    ])(
      "should create correct volume constraint count for resolution %s",
      (resolution, expectedCount) => {
        const lattice = new ParticleLattice(resolution, 1);

        const constraints =
          LatticeConstraintBuilder.createVolumeConstraints(
            lattice,
          );

        expect(constraints).toHaveLength(expectedCount);
      },
    );

    it("should create constraints with positive rest volumes", () => {
      const lattice = new ParticleLattice(4, 1);

      const constraints =
        LatticeConstraintBuilder.createVolumeConstraints(
          lattice,
        );

      for (const constraint of constraints) {
        expect(constraint.restVolume).toBeGreaterThan(0);
      }
    });

    it("should preserve the total lattice volume", () => {
      const lattice = new ParticleLattice(4, 1);

      const constraints =
        LatticeConstraintBuilder.createVolumeConstraints(
          lattice,
        );

      const totalVolume = constraints.reduce(
        (sum, constraint) => sum + constraint.restVolume,
        0,
      );

      expect(totalVolume).toBeCloseTo(1, 10);
    });

    it.each([2, 3, 4, 5, 6])(
      "should create valid face connectivity for resolution %s",
      (resolution) => {
        const lattice = new ParticleLattice(resolution, 1);

        const constraints =
          LatticeConstraintBuilder.createVolumeConstraints(
            lattice,
          );

        const faceCounts = collectTetrahedronFaces(
          lattice,
          constraints,
        );

        for (const count of faceCounts.values()) {
          expect([1, 2]).toContain(count);
        }
      },
    );

    it.each([2, 3, 4, 5, 6])(
      "should create correct boundary and interior face counts for resolution %s",
      (resolution) => {
        const lattice = new ParticleLattice(resolution, 1);

        const constraints =
          LatticeConstraintBuilder.createVolumeConstraints(
            lattice,
          );

        const faceCounts = collectTetrahedronFaces(
          lattice,
          constraints,
        );

        let boundaryFaces = 0;
        let interiorFaces = 0;

        for (const count of faceCounts.values()) {
          if (count === 1) {
            boundaryFaces++;
          } else if (count === 2) {
            interiorFaces++;
          }
        }

        const expectedBoundary =
          12 * (resolution - 1) ** 2;

        const expectedInterior =
          (4 * constraints.length - expectedBoundary) / 2;

        expect(boundaryFaces).toBe(expectedBoundary);
        expect(interiorFaces).toBe(expectedInterior);

        expect(faceCounts.size).toBe(
          expectedBoundary + expectedInterior,
        );
      },
    );

    it("should place all boundary faces on the lattice surface", () => {
      const lattice = new ParticleLattice(4, 1);

      const constraints =
        LatticeConstraintBuilder.createVolumeConstraints(
          lattice,
        );

      const faceCounts = collectTetrahedronFaces(
        lattice,
        constraints,
      );

      const particles = lattice.getParticles();
      const axes = ["x", "y", "z"] as const;
      const boundaries = [-0.5, 0.5];
      const epsilon = 1e-10;

      for (const [key, count] of faceCounts) {
        if (count !== 1) continue;

        const positions = key
          .split(",")
          .map((index) => particles[Number(index)].position);

        const isBoundaryFace = axes.some((axis) =>
          boundaries.some((boundary) =>
            positions.every(
              (position) =>
                Math.abs(position[axis] - boundary) < epsilon,
            ),
          ),
        );

        expect(isBoundaryFace).toBe(true);
      }
    });
  });

  it("should not create duplicate tetrahedra", () => {
    const lattice = new ParticleLattice(4, 1);

    const constraints =
      LatticeConstraintBuilder.createVolumeConstraints(lattice);

    const particles = lattice.getParticles();
    const keys = new Set<string>();

    for (const constraint of constraints) {
      const indices = [
        particles.indexOf(constraint.particleA),
        particles.indexOf(constraint.particleB),
        particles.indexOf(constraint.particleC),
        particles.indexOf(constraint.particleD),
      ];

      const key = indices
        .sort((a, b) => a - b)
        .join(",");

      expect(keys.has(key)).toBe(false);

      keys.add(key);
    }

    expect(keys.size).toBe(162);
  });


  it("should create tetrahedra with equal rest volumes", () => {
    const lattice = new ParticleLattice(4, 1);

    const constraints =
      LatticeConstraintBuilder.createVolumeConstraints(lattice);

    const spacing = 1 / (lattice.resolution - 1);
    const expectedVolume = spacing ** 3 / 6;

    for (const constraint of constraints) {
      expect(constraint.restVolume).toBeCloseTo(
        expectedVolume,
        10,
      );
    }
  });

  it.each([0.5, 1, 2, 3, 5])(
    "should preserve total volume for lattice size %s",
    (size) => {
      const lattice = new ParticleLattice(4, size);

      const constraints =
        LatticeConstraintBuilder.createVolumeConstraints(lattice);

      const totalVolume = constraints.reduce(
        (sum, constraint) => sum + constraint.restVolume,
        0,
      );

      expect(totalVolume).toBeCloseTo(size ** 3, 10);
    },
  );

  it("should preserve volume regardless of lattice position", () => {
    const lattice = new ParticleLattice(
      4,
      1,
      new Vector3(10, -5, 20),
    );

    const constraints =
      LatticeConstraintBuilder.createVolumeConstraints(lattice);

    const totalVolume = constraints.reduce(
      (sum, constraint) => sum + constraint.restVolume,
      0,
    );

    expect(totalVolume).toBeCloseTo(1, 10);

    for (const constraint of constraints) {
      expect(constraint.restVolume).toBeCloseTo(
        1 / 162,
        10,
      );
    }
  });

  it("should use default volume compliance of 0", () => {
    const lattice = new ParticleLattice(4, 1);

    const constraints =
      LatticeConstraintBuilder.createVolumeConstraints(lattice);

    for (const constraint of constraints) {
      expect(constraint.compliance).toBe(0);
    }
  });

  it.each([0, 0.25, 0.5, 0.75, 1])(
    "should apply compliance %s to every constraint",
    (compliance) => {
      const lattice = new ParticleLattice(4, 1);

      const constraints =
        LatticeConstraintBuilder.createVolumeConstraints(
          lattice,
          compliance,
        );

      for (const constraint of constraints) {
        expect(constraint.compliance).toBe(compliance);
      }
    },
  );

  it.each([
    -0.1,
    -1.1,
    NaN,
    Infinity,
    -Infinity,
  ])(
    "should reject invalid compliance %s",
    (compliance) => {
      const lattice = new ParticleLattice(4, 1);

      expect(() =>
        LatticeConstraintBuilder.createVolumeConstraints(
          lattice,
          compliance,
        ),
      ).toThrow("Compliance must be finite and non-negative");
    },
  );
});
