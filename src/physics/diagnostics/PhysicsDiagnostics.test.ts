import { describe, expect, it } from "vitest";
import { PhysicsDiagnostics } from "./PhysicsDiagnostics";
import { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";
import { DistanceConstraint } from "../constraints/DistanceConstraint";
import type { Constraint } from "../constraints/Constraint";

describe("PhysicsDiagnostics", () => {
  describe("center of mass", () => {
    it("should return zero for empty particles", () => {
      const center =
        PhysicsDiagnostics.calculateCenterOfMass([]);

      expect(center).toEqual(new Vector3());
    });

    it("should return position of a single particle", () => {
      const particle = new Particle(
        new Vector3(1, 2, 3),
      );

      const center =
        PhysicsDiagnostics.calculateCenterOfMass([particle]);

      expect(center).toEqual(new Vector3(1, 2, 3));
    });

    it("should calculate center for equal masses", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(4, 2, 6));

      const center =
        PhysicsDiagnostics.calculateCenterOfMass([a, b]);

      expect(center).toEqual(new Vector3(2, 1, 3));
    });

    it("should calculate mass-weighted center", () => {
      const a = new Particle(new Vector3(0, 0, 0), 1);
      const b = new Particle(new Vector3(4, 0, 0), 3);

      const center =
        PhysicsDiagnostics.calculateCenterOfMass([a, b]);

      expect(center.x).toBeCloseTo(3);
      expect(center.y).toBe(0);
      expect(center.z).toBe(0);
    });

    it("should exclude fixed particles", () => {
      const dynamic = new Particle(
        new Vector3(2, 3, 4),
      );

      const fixed = new Particle(
        new Vector3(100, 100, 100),
        0,
      );

      const center =
        PhysicsDiagnostics.calculateCenterOfMass([
          dynamic,
          fixed,
        ]);

      expect(center).toEqual(new Vector3(2, 3, 4));
    });
  });

  describe("linear momentum", () => {
    it("should return zero for empty particles", () => {
      const momentum =
        PhysicsDiagnostics.calculateLinearMomentum([]);

      expect(momentum).toEqual(new Vector3());
    });

    it("should calculate momentum of a single particle", () => {
      const particle = new Particle(new Vector3(), 2);

      particle.velocity.set(3, 4, 5);

      const momentum =
        PhysicsDiagnostics.calculateLinearMomentum([
          particle,
        ]);

      expect(momentum).toEqual(new Vector3(6, 8, 10));
    });

    it("should cancel opposite momenta", () => {
      const a = new Particle(new Vector3(), 2);
      const b = new Particle(new Vector3(), 1);

      a.velocity.set(3, 0, 0);
      b.velocity.set(-6, 0, 0);

      const momentum =
        PhysicsDiagnostics.calculateLinearMomentum([a, b]);

      expect(momentum).toEqual(new Vector3());
    });

    it("should exclude fixed particles", () => {
      const dynamic = new Particle(new Vector3(), 2);
      const fixed = new Particle(new Vector3(), 0);

      dynamic.velocity.set(1, 2, 3);
      fixed.velocity.set(100, 100, 100);

      const momentum =
        PhysicsDiagnostics.calculateLinearMomentum([
          dynamic,
          fixed,
        ]);

      expect(momentum).toEqual(new Vector3(2, 4, 6));
    });
  });

  describe("angular momentum", () => {
    it("should return zero for empty particles", () => {
      const momentum =
        PhysicsDiagnostics.calculateAngularMomentum([]);

      expect(momentum).toEqual(new Vector3());
    });

    it("should return zero for stationary particles", () => {
      const a = new Particle(new Vector3(-1, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const momentum =
        PhysicsDiagnostics.calculateAngularMomentum([a, b]);

      expect(momentum).toEqual(new Vector3());
    });

    it("should return zero for uniform translation", () => {
      const a = new Particle(new Vector3(-1, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      a.velocity.set(0, -5, 0);
      b.velocity.set(0, -5, 0);

      const momentum =
        PhysicsDiagnostics.calculateAngularMomentum([a, b]);

      expect(momentum).toEqual(new Vector3());
    });

    it("should calculate positive Y angular momentum", () => {
      const a = new Particle(new Vector3(-1, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      a.velocity.set(0, 0, 1);
      b.velocity.set(0, 0, -1);

      const momentum =
        PhysicsDiagnostics.calculateAngularMomentum([a, b]);

      expect(momentum.x).toBeCloseTo(0);
      expect(momentum.y).toBeCloseTo(2);
      expect(momentum.z).toBeCloseTo(0);
    });

    it("should calculate negative Y angular momentum", () => {
      const a = new Particle(new Vector3(-1, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      a.velocity.set(0, 0, -1);
      b.velocity.set(0, 0, 1);

      const momentum =
        PhysicsDiagnostics.calculateAngularMomentum([a, b]);

      expect(momentum.x).toBeCloseTo(0);
      expect(momentum.y).toBeCloseTo(-2);
      expect(momentum.z).toBeCloseTo(0);
    });

    it("should be independent of world position", () => {
      const a = new Particle(new Vector3(-1, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      a.velocity.set(0, 0, 1);
      b.velocity.set(0, 0, -1);

      const before =
        PhysicsDiagnostics.calculateAngularMomentum([a, b]);

      const offset = new Vector3(10, 20, 30);

      a.position.add(offset);
      b.position.add(offset);

      const after =
        PhysicsDiagnostics.calculateAngularMomentum([a, b]);

      expect(after.x).toBeCloseTo(before.x);
      expect(after.y).toBeCloseTo(before.y);
      expect(after.z).toBeCloseTo(before.z);
    });
  });

  describe("kinetic energy", () => {
    it("should return zero for empty particles", () => {
      expect(
        PhysicsDiagnostics.calculateKineticEnergy([]),
      ).toBe(0);
    });

    it("should return zero for stationary particles", () => {
      const particle = new Particle(new Vector3(), 2);

      expect(
        PhysicsDiagnostics.calculateKineticEnergy([
          particle,
        ]),
      ).toBe(0);
    });

    it("should calculate total kinetic energy", () => {
      const a = new Particle(new Vector3(), 2);
      const b = new Particle(new Vector3(), 1);

      a.velocity.set(3, 4, 0);
      b.velocity.set(0, 0, 2);

      const energy =
        PhysicsDiagnostics.calculateKineticEnergy([a, b]);

      expect(energy).toBeCloseTo(27);
    });

    it("should exclude fixed particles", () => {
      const dynamic = new Particle(new Vector3(), 2);
      const fixed = new Particle(new Vector3(), 0);

      dynamic.velocity.set(3, 0, 0);
      fixed.velocity.set(100, 100, 100);

      const energy =
        PhysicsDiagnostics.calculateKineticEnergy([
          dynamic,
          fixed,
        ]);

      expect(energy).toBeCloseTo(9);
    });
  });

  describe("constraint errors", () => {
    it("should return zero for empty constraints", () => {
      const result =
        PhysicsDiagnostics.calculateConstraintErrors([]);

      expect(result).toEqual({
        count: 0,
        average: 0,
        max: 0,
      });
    });

    it("should return zero error at rest length", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      const result =
        PhysicsDiagnostics.calculateConstraintErrors([
          constraint,
        ]);

      expect(result.count).toBe(1);
      expect(result.average).toBeCloseTo(0);
      expect(result.max).toBeCloseTo(0);
    });

    it("should calculate stretched constraint error", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const constraint = new DistanceConstraint(a, b);

      b.position.x = 1.5;

      const result =
        PhysicsDiagnostics.calculateConstraintErrors([
          constraint,
        ]);

      expect(result.count).toBe(1);
      expect(result.average).toBeCloseTo(0.5);
      expect(result.max).toBeCloseTo(0.5);
    });

    it("should calculate average and maximum absolute errors", () => {
      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));
      const c = new Particle(new Vector3(2, 0, 0));

      const first = new DistanceConstraint(a, b);
      const second = new DistanceConstraint(b, c);

      b.position.x = 1.5;
      c.position.x = 1.75;

      const result =
        PhysicsDiagnostics.calculateConstraintErrors([
          first,
          second,
        ]);

      expect(result.count).toBe(2);
      expect(result.average).toBeCloseTo(0.625);
      expect(result.max).toBeCloseTo(0.75);
    });

    it("should ignore non-distance constraints", () => {
      const constraint: Constraint = {
        beginStep: () => {},
        solve: () => { },
        containsParticle: () => false,
      };

      const result =
        PhysicsDiagnostics.calculateConstraintErrors([
          constraint,
        ]);

      expect(result).toEqual({
        count: 0,
        average: 0,
        max: 0,
      });
    });
  });

  describe("snapshot", () => {
    it("should capture an empty simulation", () => {
      const snapshot = PhysicsDiagnostics.capture([], []);

      expect(snapshot).toEqual({
        particleCount: 0,
        dynamicParticleCount: 0,
        totalMass: 0,
        centerOfMass: new Vector3(),
        linearMomentum: new Vector3(),
        angularMomentum: new Vector3(),
        kineticEnergy: 0,
        distanceConstraintCount: 0,
        averageConstraintError: 0,
        maxConstraintError: 0,

        // 추가
        volumeConstraintCount: 0,
        totalRestVolume: 0,
        totalCurrentSignedVolume: 0,
        averageRelativeVolumeError: 0,
        maxRelativeVolumeError: 0,
        invertedTetrahedronCount: 0,
      });
    });

    it("should capture complete physics state", () => {
      const a = new Particle(new Vector3(-1, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const fixed = new Particle(
        new Vector3(10, 10, 10),
        0,
      );

      a.velocity.set(0, 0, 1);
      b.velocity.set(0, 0, -1);

      const constraint = new DistanceConstraint(a, b);

      const snapshot = PhysicsDiagnostics.capture(
        [a, b, fixed],
        [constraint],
      );

      expect(snapshot.particleCount).toBe(3);
      expect(snapshot.dynamicParticleCount).toBe(2);
      expect(snapshot.totalMass).toBe(2);

      expect(snapshot.centerOfMass).toEqual(new Vector3());
      expect(snapshot.linearMomentum).toEqual(new Vector3());

      expect(snapshot.angularMomentum.x).toBeCloseTo(0);
      expect(snapshot.angularMomentum.y).toBeCloseTo(2);
      expect(snapshot.angularMomentum.z).toBeCloseTo(0);

      expect(snapshot.kineticEnergy).toBeCloseTo(1);

      expect(snapshot.distanceConstraintCount).toBe(1);
      expect(snapshot.averageConstraintError).toBeCloseTo(0);
      expect(snapshot.maxConstraintError).toBeCloseTo(0);
    });

    it("should not mutate particle state", () => {
      const a = new Particle(new Vector3(1, 2, 3));
      const b = new Particle(new Vector3(4, 5, 6));

      a.velocity.set(1, 2, 3);
      b.velocity.set(4, 5, 6);

      const particles = [a, b];
      const constraint = new DistanceConstraint(a, b);

      const before = particles.map((particle) => ({
        position: particle.position.clone(),
        previousPosition: particle.previousPosition.clone(),
        predictedPosition: particle.predictedPosition.clone(),
        velocity: particle.velocity.clone(),
        inverseMass: particle.inverseMass,
      }));

      PhysicsDiagnostics.capture(particles, [constraint]);

      for (let i = 0; i < particles.length; i++) {
        expect(particles[i].position)
          .toEqual(before[i].position);

        expect(particles[i].previousPosition)
          .toEqual(before[i].previousPosition);

        expect(particles[i].predictedPosition)
          .toEqual(before[i].predictedPosition);

        expect(particles[i].velocity)
          .toEqual(before[i].velocity);

        expect(particles[i].inverseMass)
          .toBe(before[i].inverseMass);
      }
    });
  });

  describe("predicted angular momentum", () => {
    it("should return zero for empty particles", () => {
      const result =
        PhysicsDiagnostics.calculatePredictedAngularMomentum(
          [],
          1 / 60,
        );

      expect(result).toEqual(new Vector3());
    });

    it("should return zero for unchanged positions", () => {
      const a = new Particle(new Vector3(-1, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const result =
        PhysicsDiagnostics.calculatePredictedAngularMomentum(
          [a, b],
          1,
        );

      expect(result).toEqual(new Vector3());
    });

    it("should return zero for uniform translation", () => {
      const a = new Particle(new Vector3(-1, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      a.predictedPosition.y -= 2;
      b.predictedPosition.y -= 2;

      const result =
        PhysicsDiagnostics.calculatePredictedAngularMomentum(
          [a, b],
          1,
        );

      expect(result).toEqual(new Vector3());
    });

    it("should calculate predicted Y angular momentum", () => {
      const a = new Particle(new Vector3(-1, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      a.predictedPosition.z = 1;
      b.predictedPosition.z = -1;

      const result =
        PhysicsDiagnostics.calculatePredictedAngularMomentum(
          [a, b],
          1,
        );

      expect(result.x).toBeCloseTo(0);
      expect(result.y).toBeCloseTo(2);
      expect(result.z).toBeCloseTo(0);
    });

    it("should match angular momentum after position update", () => {
      const a = new Particle(new Vector3(-1, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      const particles = [a, b];
      const deltaTime = 0.1;

      a.predictedPosition.z = 0.2;
      b.predictedPosition.z = -0.2;

      const predicted =
        PhysicsDiagnostics.calculatePredictedAngularMomentum(
          particles,
          deltaTime,
        );

      for (const particle of particles) {
        particle.velocity
          .copy(particle.predictedPosition)
          .sub(particle.position)
          .multiplyScalar(1 / deltaTime);

        particle.position.copy(
          particle.predictedPosition,
        );
      }

      const actual =
        PhysicsDiagnostics.calculateAngularMomentum(
          particles,
        );

      expect(predicted.x).toBeCloseTo(actual.x);
      expect(predicted.y).toBeCloseTo(actual.y);
      expect(predicted.z).toBeCloseTo(actual.z);
    });

    it("should exclude fixed particles", () => {
      const dynamic = new Particle(
        new Vector3(1, 0, 0),
      );

      const fixed = new Particle(
        new Vector3(100, 0, 0),
        0,
      );

      fixed.predictedPosition.z = 100;

      const result =
        PhysicsDiagnostics.calculatePredictedAngularMomentum(
          [dynamic, fixed],
          1,
        );

      expect(result).toEqual(new Vector3());
    });

    it("should not mutate particle state", () => {
      const particle = new Particle(
        new Vector3(1, 2, 3),
      );

      particle.predictedPosition.set(4, 5, 6);
      particle.velocity.set(7, 8, 9);

      PhysicsDiagnostics.calculatePredictedAngularMomentum(
        [particle],
        1 / 60,
      );

      expect(particle.position)
        .toEqual(new Vector3(1, 2, 3));

      expect(particle.predictedPosition)
        .toEqual(new Vector3(4, 5, 6));

      expect(particle.velocity)
        .toEqual(new Vector3(7, 8, 9));

      expect(particle.previousPosition)
        .toEqual(new Vector3(1, 2, 3));

      expect(particle.inverseMass).toBe(1);
    });

    it.each([
      0,
      -1,
      NaN,
      Infinity,
      -Infinity,
    ])("should reject invalid delta time: %s", (dt) => {
      expect(() =>
        PhysicsDiagnostics.calculatePredictedAngularMomentum(
          [],
          dt,
        ),
      ).toThrow(
        "Delta time must be a finite positive number",
      );
    });
  });
});