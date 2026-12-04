import { describe, expect, it } from "vitest";
import { Particle } from "../Particle";
import { ParticleLattice } from "../ParticleLattice";
import { Vector3 } from "../math/Vector3";
import { PhysicsDiagnostics } from "../diagnostics/PhysicsDiagnostics";
import { AngularMomentumCorrector } from "./AngularMomentumCorrector";

function createParticles(): Particle[] {
  return [
    new Particle(new Vector3(-1, 0, 0)),
    new Particle(new Vector3(1, 0, 0)),
  ];
}

describe("AngularMomentumCorrector", () => {
  describe("moment of inertia", () => {
    it("should return zero for empty particles", () => {
      expect(
        AngularMomentumCorrector.calculateMomentOfInertiaY([]),
      ).toBe(0);
    });

    it("should return zero for a single particle", () => {
      const particle = new Particle(
        new Vector3(3, 4, 5),
      );

      expect(
        AngularMomentumCorrector.calculateMomentOfInertiaY([
          particle,
        ]),
      ).toBe(0);
    });

    it("should calculate inertia for symmetric particles", () => {
      const particles = createParticles();

      expect(
        AngularMomentumCorrector.calculateMomentOfInertiaY(
          particles,
        ),
      ).toBeCloseTo(2);
    });

    it("should account for particle mass", () => {
      const particles = [
        new Particle(new Vector3(-1, 0, 0), 2),
        new Particle(new Vector3(1, 0, 0), 2),
      ];

      expect(
        AngularMomentumCorrector.calculateMomentOfInertiaY(
          particles,
        ),
      ).toBeCloseTo(4);
    });

    it("should be independent of world position", () => {
      const particles = [
        new Particle(new Vector3(9, 5, 10)),
        new Particle(new Vector3(11, 5, 10)),
      ];

      expect(
        AngularMomentumCorrector.calculateMomentOfInertiaY(
          particles,
        ),
      ).toBeCloseTo(2);
    });

    it("should calculate inertia for a 3D lattice", () => {
      const lattice = new ParticleLattice(
        4,
        1,
        new Vector3(2, 3, 0),
      );

      expect(
        AngularMomentumCorrector.calculateMomentOfInertiaY(
          lattice.getParticles(),
        ),
      ).toBeCloseTo(160 / 9, 10);
    });
  });

  describe("angular momentum correction", () => {
    it("should remove unwanted positive Y angular momentum", () => {
      const particles = createParticles();

      particles[0].velocity.z = 1;
      particles[1].velocity.z = -1;

      const before =
        PhysicsDiagnostics.calculateAngularMomentum(
          particles,
        );

      expect(before.y).toBeCloseTo(2);

      AngularMomentumCorrector.correctY(particles, 0);

      const after =
        PhysicsDiagnostics.calculateAngularMomentum(
          particles,
        );

      expect(after.y).toBeCloseTo(0, 10);
    });

    it("should remove unwanted negative Y angular momentum", () => {
      const particles = createParticles();

      particles[0].velocity.z = -1;
      particles[1].velocity.z = 1;

      AngularMomentumCorrector.correctY(particles, 0);

      const after =
        PhysicsDiagnostics.calculateAngularMomentum(
          particles,
        );

      expect(after.y).toBeCloseTo(0, 10);
    });

    it("should correct to a non-zero target", () => {
      const particles = createParticles();

      particles[0].velocity.z = 2;
      particles[1].velocity.z = -2;

      AngularMomentumCorrector.correctY(particles, 1);

      const after =
        PhysicsDiagnostics.calculateAngularMomentum(
          particles,
        );

      expect(after.y).toBeCloseTo(1, 10);
    });

    it("should increase angular momentum when required", () => {
      const particles = createParticles();

      AngularMomentumCorrector.correctY(particles, 2);

      const after =
        PhysicsDiagnostics.calculateAngularMomentum(
          particles,
        );

      expect(after.y).toBeCloseTo(2, 10);
      expect(particles[0].velocity.z).toBeCloseTo(1);
      expect(particles[1].velocity.z).toBeCloseTo(-1);
    });

    it("should preserve angular momentum already at target", () => {
      const particles = createParticles();

      particles[0].velocity.z = 1;
      particles[1].velocity.z = -1;

      const before = particles.map(
        (particle) => particle.velocity.clone(),
      );

      AngularMomentumCorrector.correctY(particles, 2);

      expect(particles[0].velocity).toEqual(before[0]);
      expect(particles[1].velocity).toEqual(before[1]);
    });
  });

  describe("state preservation", () => {
    it("should preserve linear momentum", () => {
      const particles = createParticles();

      particles[0].velocity.set(3, 2, 1);
      particles[1].velocity.set(3, 2, -1);

      const before =
        PhysicsDiagnostics.calculateLinearMomentum(
          particles,
        );

      AngularMomentumCorrector.correctY(particles, 0);

      const after =
        PhysicsDiagnostics.calculateLinearMomentum(
          particles,
        );

      expect(after.x).toBeCloseTo(before.x, 10);
      expect(after.y).toBeCloseTo(before.y, 10);
      expect(after.z).toBeCloseTo(before.z, 10);
    });

    it("should preserve linear momentum for unequal masses", () => {
      const particles = [
        new Particle(new Vector3(-1, 0, 0), 1),
        new Particle(new Vector3(1, 0, 0), 3),
      ];

      particles[0].velocity.set(2, 3, 4);
      particles[1].velocity.set(5, 6, -7);

      const before =
        PhysicsDiagnostics.calculateLinearMomentum(
          particles,
        );

      AngularMomentumCorrector.correctY(particles, 0);

      const after =
        PhysicsDiagnostics.calculateLinearMomentum(
          particles,
        );

      expect(after.x).toBeCloseTo(before.x, 10);
      expect(after.y).toBeCloseTo(before.y, 10);
      expect(after.z).toBeCloseTo(before.z, 10);

      expect(
        PhysicsDiagnostics.calculateAngularMomentum(
          particles,
        ).y,
      ).toBeCloseTo(0, 10);
    });

    it("should preserve vertical velocity", () => {
      const particles = createParticles();

      particles[0].velocity.set(0, -5, 1);
      particles[1].velocity.set(0, -3, -1);

      AngularMomentumCorrector.correctY(particles, 0);

      expect(particles[0].velocity.y).toBe(-5);
      expect(particles[1].velocity.y).toBe(-3);
    });

    it("should not modify particle positions or mass", () => {
      const particles = createParticles();

      particles[0].velocity.z = 1;
      particles[1].velocity.z = -1;

      const before = particles.map((particle) => ({
        position: particle.position.clone(),
        previousPosition: particle.previousPosition.clone(),
        predictedPosition: particle.predictedPosition.clone(),
        inverseMass: particle.inverseMass,
      }));

      AngularMomentumCorrector.correctY(particles, 0);

      particles.forEach((particle, index) => {
        expect(particle.position)
          .toEqual(before[index].position);

        expect(particle.previousPosition)
          .toEqual(before[index].previousPosition);

        expect(particle.predictedPosition)
          .toEqual(before[index].predictedPosition);

        expect(particle.inverseMass)
          .toBe(before[index].inverseMass);
      });
    });
  });

  describe("stability and validation", () => {
    it("should handle empty particles", () => {
      expect(() =>
        AngularMomentumCorrector.correctY([], 1),
      ).not.toThrow();
    });

    it("should handle zero moment of inertia", () => {
      const particles = [
        new Particle(new Vector3(0, -1, 0)),
        new Particle(new Vector3(0, 1, 0)),
      ];

      AngularMomentumCorrector.correctY(particles, 1);

      for (const particle of particles) {
        expect(particle.velocity).toEqual(new Vector3());
      }
    });

    it("should skip systems containing fixed particles", () => {
      const particles = [
        new Particle(new Vector3(-1, 0, 0), 0),
        new Particle(new Vector3(1, 0, 0)),
        new Particle(new Vector3(2, 0, 0)),
      ];

      particles[1].velocity.z = 1;
      particles[2].velocity.z = -1;

      const before = particles.map(
        (particle) => particle.velocity.clone(),
      );

      AngularMomentumCorrector.correctY(particles, 0);

      particles.forEach((particle, index) => {
        expect(particle.velocity).toEqual(before[index]);
      });
    });

    it("should ignore negligible angular momentum errors", () => {
      const particles = createParticles();

      AngularMomentumCorrector.correctY(
        particles,
        1e-13,
      );

      for (const particle of particles) {
        expect(particle.velocity).toEqual(new Vector3());
      }
    });

    it("should remain stable after repeated corrections", () => {
      const particles = createParticles();

      particles[0].velocity.z = 1;
      particles[1].velocity.z = -1;

      for (let i = 0; i < 1000; i++) {
        AngularMomentumCorrector.correctY(particles, 0);
      }

      const after =
        PhysicsDiagnostics.calculateAngularMomentum(
          particles,
        );

      expect(after.y).toBeCloseTo(0, 10);

      for (const particle of particles) {
        expect(Number.isFinite(particle.velocity.x)).toBe(true);
        expect(Number.isFinite(particle.velocity.y)).toBe(true);
        expect(Number.isFinite(particle.velocity.z)).toBe(true);
      }
    });

    it.each([
      NaN,
      Infinity,
      -Infinity,
    ])("should reject invalid target: %s", (target) => {
      expect(() =>
        AngularMomentumCorrector.correctY(
          createParticles(),
          target,
        ),
      ).toThrow(
        "Target angular momentum must be finite",
      );
    });
  });
});

describe("correcting about an axis that is not +y", () => {
  // A sphere's "up" is the direction out from its centre, so a body standing
  // somewhere other than the north pole is corrected about a tilted axis.
  function tiltedBody(): Particle[] {
    return [
      new Particle(new Vector3(-1, 0.5, 0.25)),
      new Particle(new Vector3(1, -0.5, -0.25)),
      new Particle(new Vector3(0.25, 1, -0.5)),
      new Particle(new Vector3(-0.25, -1, 0.5)),
    ];
  }

  it("is the flat correction when the axis is +y", () => {
    const byAxis = tiltedBody();
    const byY = tiltedBody();

    for (const set of [byAxis, byY]) {
      set[0].velocity.set(0, 0, 1);
      set[1].velocity.set(0, 0, -1);
      set[2].velocity.set(0.3, 0.2, -0.4);
      set[3].velocity.set(-0.3, -0.2, 0.4);
    }

    AngularMomentumCorrector.correctAbout(byAxis, new Vector3(0, 1, 0), 0);
    AngularMomentumCorrector.correctY(byY, 0);

    for (let i = 0; i < byAxis.length; i++) {
      expect(byAxis[i].velocity.x).toBeCloseTo(byY[i].velocity.x, 12);
      expect(byAxis[i].velocity.y).toBeCloseTo(byY[i].velocity.y, 12);
      expect(byAxis[i].velocity.z).toBeCloseTo(byY[i].velocity.z, 12);
    }
  });

  it("reaches the target about the tilted axis", () => {
    const particles = tiltedBody();
    const axis = new Vector3(0.3, 0.9, -0.4);

    particles[0].velocity.set(0.7, -0.2, 1.1);
    particles[1].velocity.set(-0.5, 0.4, -0.9);
    particles[2].velocity.set(0.2, 0.6, -0.3);
    particles[3].velocity.set(-0.1, -0.8, 0.2);

    AngularMomentumCorrector.correctAbout(particles, axis, 0.5);

    const after = PhysicsDiagnostics.calculateAngularMomentum(particles);
    const unit = axis.clone().normalize();

    expect(after.dot(unit)).toBeCloseTo(0.5, 10);
  });

  it("adds a rigid rotation and nothing else", () => {
    // What the correction is allowed to do is spin the body about the axis.
    // It must not push the body anywhere, and it must not squeeze it: every
    // particle's velocity changes by the same rigid rotation.
    //
    // Note what is NOT claimed: that momentum across the axis is untouched.
    // A rigid rotation about n carries momentum perpendicular to n unless n is
    // a principal axis of the body, because L is not parallel to the angular
    // velocity for a shape that is not symmetric about it. The flat +y
    // correction has always worked this way; naming the axis does not change
    // it.
    const particles = tiltedBody();
    const axis = new Vector3(-0.2, 0.8, 0.55);
    const unit = axis.clone().normalize();

    particles[0].velocity.set(0.4, 0.9, -0.3);
    particles[1].velocity.set(-0.6, -0.1, 0.8);
    particles[2].velocity.set(0.15, -0.7, 0.45);
    particles[3].velocity.set(-0.35, 0.2, -0.25);

    const centre = PhysicsDiagnostics.calculateCenterOfMass(particles);
    const before = particles.map((one) => one.velocity.clone());
    const linearBefore = before.reduce(
      (sum, velocity) => sum.add(velocity.clone()),
      new Vector3(0, 0, 0),
    );

    AngularMomentumCorrector.correctAbout(particles, axis, 0);

    const linearAfter = particles.reduce(
      (sum, one) => sum.add(one.velocity.clone()),
      new Vector3(0, 0, 0),
    );

    // Equal masses here, so the sum of velocities stands in for momentum.
    expect(linearAfter.x).toBeCloseTo(linearBefore.x, 10);
    expect(linearAfter.y).toBeCloseTo(linearBefore.y, 10);
    expect(linearAfter.z).toBeCloseTo(linearBefore.z, 10);

    // Read the rotation rate off the first particle, then hold every other
    // particle to it.
    const armOf = (index: number) => {
      const r = particles[index].position.clone().sub(centre);
      return unit.clone().cross(r);
    };
    const deltaOf = (index: number) =>
      particles[index].velocity.clone().sub(before[index]);

    const arm = armOf(0);
    const rate = deltaOf(0).dot(arm) / arm.lengthSquared();

    expect(Math.abs(rate)).toBeGreaterThan(1e-6);

    for (let i = 0; i < particles.length; i++) {
      const expected = armOf(i).multiplyScalar(rate);
      const delta = deltaOf(i);

      expect(delta.x).toBeCloseTo(expected.x, 10);
      expect(delta.y).toBeCloseTo(expected.y, 10);
      expect(delta.z).toBeCloseTo(expected.z, 10);
    }
  });

  it("does nothing when the axis has no direction", () => {
    const particles = tiltedBody();
    particles[0].velocity.set(0, 0, 1);
    particles[1].velocity.set(0, 0, -1);

    AngularMomentumCorrector.correctAbout(particles, new Vector3(0, 0, 0), 9);

    expect(particles[0].velocity.z).toBe(1);
    expect(particles[1].velocity.z).toBe(-1);
  });

  it("measures inertia from the axis, not from the centre", () => {
    // Two particles on the axis itself cannot turn about it at all.
    const onAxis = [
      new Particle(new Vector3(0, 1, 0)),
      new Particle(new Vector3(0, -1, 0)),
    ];

    expect(
      AngularMomentumCorrector.calculateMomentOfInertiaAbout(
        onAxis,
        new Vector3(0, 1, 0),
      ),
    ).toBeCloseTo(0, 12);

    // The same pair about a perpendicular axis is a dumbbell of radius 1.
    expect(
      AngularMomentumCorrector.calculateMomentOfInertiaAbout(
        onAxis,
        new Vector3(1, 0, 0),
      ),
    ).toBeCloseTo(2, 12);
  });
});
