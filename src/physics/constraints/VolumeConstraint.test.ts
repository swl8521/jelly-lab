import { describe, expect, it } from "vitest";
import { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";
import { VolumeConstraint } from "./VolumeConstraint";
import { Tetrahedron } from "../math/Tetrahedron";

function createParticles() {
  return {
    a: new Particle(new Vector3(0, 0, 0)),
    b: new Particle(new Vector3(1, 0, 0)),
    c: new Particle(new Vector3(0, 1, 0)),
    d: new Particle(new Vector3(0, 0, 1)),
  };
}

describe("VolumeConstraint", () => {
  describe("constructor", () => {
    it("should store the four particles", () => {
      const { a, b, c, d } = createParticles();
      const constraint = new VolumeConstraint(a, b, c, d);

      expect(constraint.particleA).toBe(a);
      expect(constraint.particleB).toBe(b);
      expect(constraint.particleC).toBe(c);
      expect(constraint.particleD).toBe(d);
    });

    it("should calculate the rest volume", () => {
      const { a, b, c, d } = createParticles();
      const constraint = new VolumeConstraint(a, b, c, d);

      expect(constraint.restVolume).toBeCloseTo(1 / 6, 10);
    });

    it("should preserve negative rest volume", () => {
      const { a, b, c, d } = createParticles();
      const constraint = new VolumeConstraint(a, c, b, d);

      expect(constraint.restVolume).toBeCloseTo(-1 / 6, 10);
    });

    it("should use default stiffness of 1", () => {
      const { a, b, c, d } = createParticles();
      const constraint = new VolumeConstraint(a, b, c, d);

      expect(constraint.stiffness).toBe(1);
    });

    it.each([0, 0.5, 1])(
      "should accept stiffness %s",
      (stiffness) => {
        const { a, b, c, d } = createParticles();

        const constraint = new VolumeConstraint(
          a, b, c, d, stiffness,
        );

        expect(constraint.stiffness).toBe(stiffness);
      },
    );

    it.each([-0.1, 1.1, NaN, Infinity, -Infinity])(
      "should reject invalid stiffness %s",
      (stiffness) => {
        const { a, b, c, d } = createParticles();

        expect(
          () => new VolumeConstraint(a, b, c, d, stiffness),
        ).toThrow("Stiffness must be between 0 and 1");
      },
    );

    it("should reject duplicate particles", () => {
      const { a, b, c } = createParticles();

      expect(
        () => new VolumeConstraint(a, b, c, a),
      ).toThrow(
        "Volume constraint requires four different particles",
      );
    });

    it("should reject zero rest volume", () => {
      const { a, b, c } = createParticles();
      const d = new Particle(new Vector3(1, 1, 0));

      expect(
        () => new VolumeConstraint(a, b, c, d),
      ).toThrow("Rest volume must be finite and non-zero");
    });

    it("should reject non-finite rest volume", () => {
      const { a, b, c } = createParticles();
      const d = new Particle(new Vector3(0, 0, Infinity));

      expect(
        () => new VolumeConstraint(a, b, c, d),
      ).toThrow("Rest volume must be finite and non-zero");
    });
  });

  describe("containsParticle", () => {
    it("should contain all four connected particles", () => {
      const { a, b, c, d } = createParticles();
      const constraint = new VolumeConstraint(a, b, c, d);

      expect(constraint.containsParticle(a)).toBe(true);
      expect(constraint.containsParticle(b)).toBe(true);
      expect(constraint.containsParticle(c)).toBe(true);
      expect(constraint.containsParticle(d)).toBe(true);
    });

    it("should not contain an unrelated particle", () => {
      const { a, b, c, d } = createParticles();
      const constraint = new VolumeConstraint(a, b, c, d);

      const other = new Particle(a.position);

      expect(constraint.containsParticle(other)).toBe(false);
    });
  });

  describe("solve", () => {
    function calculatePredictedVolume(
      constraint: VolumeConstraint,
    ): number {
      return Tetrahedron.calculateSignedVolume(
        constraint.particleA.predictedPosition,
        constraint.particleB.predictedPosition,
        constraint.particleC.predictedPosition,
        constraint.particleD.predictedPosition,
      );
    }

    it("should preserve the rest volume", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      constraint.solve();

      expect(a.predictedPosition).toEqual(a.position);
      expect(b.predictedPosition).toEqual(b.position);
      expect(c.predictedPosition).toEqual(c.position);
      expect(d.predictedPosition).toEqual(d.position);
    });

    it("should restore compressed volume", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      d.predictedPosition.z = 0.5;

      const before = calculatePredictedVolume(constraint);

      constraint.solve();

      const after = calculatePredictedVolume(constraint);

      expect(after).toBeGreaterThan(before);

      expect(
        Math.abs(after - constraint.restVolume),
      ).toBeLessThan(
        Math.abs(before - constraint.restVolume),
      );
    });

    it("should restore expanded volume", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      d.predictedPosition.z = 1.5;

      const before = calculatePredictedVolume(constraint);

      constraint.solve();

      const after = calculatePredictedVolume(constraint);

      expect(after).toBeLessThan(before);

      expect(
        Math.abs(after - constraint.restVolume),
      ).toBeLessThan(
        Math.abs(before - constraint.restVolume),
      );
    });

    it("should converge to the rest volume over iterations", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      d.predictedPosition.z = 0.5;

      for (let i = 0; i < 20; i++) {
        constraint.solve();
      }

      expect(
        calculatePredictedVolume(constraint),
      ).toBeCloseTo(constraint.restVolume, 10);
    });

    it("should not move any particle when all particles are fixed", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      const particles = [a, b, c, d];

      for (const particle of particles) {
        particle.inverseMass = 0;
      }

      d.predictedPosition.z = 0.5;

      const before = particles.map(
        (particle) => particle.predictedPosition.clone(),
      );

      constraint.solve();

      particles.forEach((particle, index) => {
        expect(particle.predictedPosition).toEqual(before[index]);
      });
    });

    it("should restore volume using only the movable particle", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      a.inverseMass = 0;
      b.inverseMass = 0;
      c.inverseMass = 0;

      d.predictedPosition.z = 0.5;

      constraint.solve();

      expect(a.predictedPosition).toEqual(a.position);
      expect(b.predictedPosition).toEqual(b.position);
      expect(c.predictedPosition).toEqual(c.position);

      expect(d.predictedPosition.z).toBeCloseTo(1, 10);

      expect(
        calculatePredictedVolume(constraint),
      ).toBeCloseTo(constraint.restVolume, 10);
    });

    it("should move lighter particles more when gradients are equal in magnitude", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      a.inverseMass = 0;
      b.inverseMass = 1;
      c.inverseMass = 0.5;
      d.inverseMass = 0;

      // X, Y 방향을 동일한 비율로 압축
      b.predictedPosition.x = 0.5;
      c.predictedPosition.y = 0.5;

      const beforeB = b.predictedPosition.clone();
      const beforeC = c.predictedPosition.clone();

      constraint.solve();

      const displacementB = b.predictedPosition
        .clone()
        .sub(beforeB)
        .length();

      const displacementC = c.predictedPosition
        .clone()
        .sub(beforeC)
        .length();

      expect(displacementC).toBeGreaterThan(0);

      expect(displacementB).toBeCloseTo(
        displacementC * 2,
        10,
      );
    });
    it.each([
      [0, 0.5],
      [0.25, 0.625],
      [0.5, 0.75],
      [0.75, 0.875],
      [1, 1],
    ])(
      "should restore volume according to stiffness %s",
      (stiffness, expectedZ) => {
        const { a, b, c, d } = createParticles();

        const constraint = new VolumeConstraint(
          a, b, c, d, stiffness,
        );

        a.inverseMass = 0;
        b.inverseMass = 0;
        c.inverseMass = 0;

        d.predictedPosition.z = 0.5;

        constraint.solve();

        expect(d.predictedPosition.z)
          .toBeCloseTo(expectedZ, 10);

        expect(
          calculatePredictedVolume(constraint),
        ).toBeCloseTo(
          constraint.restVolume * expectedZ,
          10,
        );

        expect(a.predictedPosition).toEqual(a.position);
        expect(b.predictedPosition).toEqual(b.position);
        expect(c.predictedPosition).toEqual(c.position);
      },
    );

    it("should not modify predicted positions when stiffness is zero", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(
        a, b, c, d, 0,
      );

      d.predictedPosition.z = 0.5;

      const particles = [a, b, c, d];

      const before = particles.map(
        (particle) => particle.predictedPosition.clone(),
      );

      constraint.solve();

      particles.forEach((particle, index) => {
        expect(particle.predictedPosition)
          .toEqual(before[index]);
      });
    });

    it("should gradually converge with partial stiffness", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(
        a, b, c, d, 0.5,
      );

      a.inverseMass = 0;
      b.inverseMass = 0;
      c.inverseMass = 0;

      d.predictedPosition.z = 0.5;

      for (let i = 0; i < 10; i++) {
        constraint.solve();
      }

      const expectedZ =
        1 - 0.5 * Math.pow(0.5, 10);

      expect(d.predictedPosition.z)
        .toBeCloseTo(expectedZ, 10);

      expect(
        calculatePredictedVolume(constraint),
      ).toBeCloseTo(
        constraint.restVolume * expectedZ,
        10,
      );
    });

    it("should restore an inverted tetrahedron", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      a.inverseMass = 0;
      b.inverseMass = 0;
      c.inverseMass = 0;

      d.predictedPosition.z = -1;

      const before = calculatePredictedVolume(constraint);

      expect(before).toBeLessThan(0);

      constraint.solve();

      expect(d.predictedPosition.z).toBeCloseTo(1, 10);

      expect(
        calculatePredictedVolume(constraint),
      ).toBeCloseTo(constraint.restVolume, 10);
    });

    it("should restore a negative rest volume", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, c, b, d);

      expect(constraint.restVolume).toBeLessThan(0);

      a.inverseMass = 0;
      b.inverseMass = 0;
      c.inverseMass = 0;

      d.predictedPosition.z = 0.5;

      constraint.solve();

      expect(d.predictedPosition.z).toBeCloseTo(1, 10);

      expect(
        calculatePredictedVolume(constraint),
      ).toBeCloseTo(constraint.restVolume, 10);
    });

    it("should restore a flattened tetrahedron", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      a.inverseMass = 0;
      b.inverseMass = 0;
      c.inverseMass = 0;

      d.predictedPosition.z = 0;

      expect(
        calculatePredictedVolume(constraint),
      ).toBeCloseTo(0, 10);

      constraint.solve();

      expect(d.predictedPosition.z).toBeCloseTo(1, 10);

      expect(
        calculatePredictedVolume(constraint),
      ).toBeCloseTo(constraint.restVolume, 10);
    });

    it("should safely handle collinear particles", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      a.predictedPosition.set(0, 0, 0);
      b.predictedPosition.set(1, 0, 0);
      c.predictedPosition.set(2, 0, 0);
      d.predictedPosition.set(3, 0, 0);

      const particles = [a, b, c, d];

      const before = particles.map(
        (particle) => particle.predictedPosition.clone(),
      );

      constraint.solve();

      particles.forEach((particle, index) => {
        expect(particle.predictedPosition)
          .toEqual(before[index]);

        expect(
          Number.isFinite(particle.predictedPosition.x),
        ).toBe(true);

        expect(
          Number.isFinite(particle.predictedPosition.y),
        ).toBe(true);

        expect(
          Number.isFinite(particle.predictedPosition.z),
        ).toBe(true);
      });
    });

    it("should safely handle a completely collapsed tetrahedron", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      const particles = [a, b, c, d];

      for (const particle of particles) {
        particle.predictedPosition.set(0, 0, 0);
      }

      for (let i = 0; i < 20; i++) {
        constraint.solve();
      }

      for (const particle of particles) {
        expect(particle.predictedPosition)
          .toEqual(new Vector3(0, 0, 0));
      }
    });

    it("should safely handle a near-degenerate tetrahedron", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      const particles = [a, b, c, d];

      for (const particle of particles) {
        particle.predictedPosition.multiplyScalar(1e-6);
      }

      const before = particles.map(
        (particle) => particle.predictedPosition.clone(),
      );

      constraint.solve();

      particles.forEach((particle, index) => {
        expect(particle.predictedPosition)
          .toEqual(before[index]);
      });
    });

    function calculatePredictedCenterOfMass(
      particles: readonly Particle[],
    ): Vector3 {
      const center = new Vector3();
      let totalMass = 0;

      for (const particle of particles) {
        if (particle.isFixed) continue;

        const mass = 1 / particle.inverseMass;

        center.add(
          particle.predictedPosition
            .clone()
            .multiplyScalar(mass),
        );

        totalMass += mass;
      }

      if (totalMass > 0) {
        center.multiplyScalar(1 / totalMass);
      }

      return center;
    }

    it("should preserve center of mass with equal masses", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      const particles = [a, b, c, d];

      d.predictedPosition.z = 0.5;

      const before =
        calculatePredictedCenterOfMass(particles);

      constraint.solve();

      const after =
        calculatePredictedCenterOfMass(particles);

      expect(after.x).toBeCloseTo(before.x, 10);
      expect(after.y).toBeCloseTo(before.y, 10);
      expect(after.z).toBeCloseTo(before.z, 10);
    });

    it("should preserve center of mass with different masses", () => {
      const { a, b, c, d } = createParticles();

      a.inverseMass = 1;
      b.inverseMass = 0.5;
      c.inverseMass = 0.25;
      d.inverseMass = 0.125;

      const constraint = new VolumeConstraint(a, b, c, d);

      const particles = [a, b, c, d];

      d.predictedPosition.z = 0.5;

      const before =
        calculatePredictedCenterOfMass(particles);

      constraint.solve();

      const after =
        calculatePredictedCenterOfMass(particles);

      expect(after.x).toBeCloseTo(before.x, 10);
      expect(after.y).toBeCloseTo(before.y, 10);
      expect(after.z).toBeCloseTo(before.z, 10);
    });

    it("should preserve center of mass over multiple iterations", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(
        a, b, c, d, 0.5,
      );

      const particles = [a, b, c, d];

      b.predictedPosition.x = 0.7;
      c.predictedPosition.y = 0.6;
      d.predictedPosition.z = 0.5;

      const before =
        calculatePredictedCenterOfMass(particles);

      for (let i = 0; i < 100; i++) {
        constraint.solve();

        const after =
          calculatePredictedCenterOfMass(particles);

        expect(after.x).toBeCloseTo(before.x, 10);
        expect(after.y).toBeCloseTo(before.y, 10);
        expect(after.z).toBeCloseTo(before.z, 10);
      }

      expect(
        calculatePredictedVolume(constraint),
      ).toBeCloseTo(constraint.restVolume, 10);
    });

    it("should only modify predicted positions", () => {
      const { a, b, c, d } = createParticles();

      const constraint = new VolumeConstraint(a, b, c, d);

      const particles = [a, b, c, d];

      d.predictedPosition.z = 0.5;

      for (const particle of particles) {
        particle.velocity.set(1, 2, 3);
      }

      const before = particles.map((particle) => ({
        position: particle.position.clone(),
        previousPosition: particle.previousPosition.clone(),
        predictedPosition: particle.predictedPosition.clone(),
        velocity: particle.velocity.clone(),
        inverseMass: particle.inverseMass,
      }));

      constraint.solve();

      particles.forEach((particle, index) => {
        expect(particle.position)
          .toEqual(before[index].position);

        expect(particle.previousPosition)
          .toEqual(before[index].previousPosition);

        expect(particle.velocity)
          .toEqual(before[index].velocity);

        expect(particle.inverseMass)
          .toBe(before[index].inverseMass);
      });

      expect(d.predictedPosition)
        .not.toEqual(before[3].predictedPosition);
    });
  });
});