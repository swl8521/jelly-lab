import { describe, expect, it } from "vitest";
import { Particle } from "../Particle";
import { PhysicsWorld } from "../PhysicsWorld";
import { Vector3 } from "../math/Vector3";
import { DistanceConstraint } from "./DistanceConstraint";
import { VolumeConstraint } from "./VolumeConstraint";
import { Tetrahedron } from "../math/Tetrahedron";

describe("XPBD material behavior", () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    it.each([1, 5, 10])(`preserves spring equilibrium at dt=${dt}, iterations=%s`, (iterations) => {
      const compliance = 0.002;
      const world = new PhysicsWorld();
      world.solverIterations = iterations;
      const anchor = new Particle(new Vector3(0, 1, 0), 0);
      const bob = new Particle(new Vector3(0, 0, 0), 2);
      const constraint = new DistanceConstraint(anchor, bob, compliance);
      const equilibriumY = -2 * 9.81 * compliance;
      bob.position.y = equilibriumY;
      world.addParticle(anchor);
      world.addParticle(bob);
      world.addConstraint(constraint);
      for (let step = 0; step < 120; step++) world.step(dt);
      expect(bob.position.y).toBeCloseTo(equilibriumY, 10);
      expect(bob.velocity.length()).toBeLessThan(1e-9);
      // Changing timestep must not retain the previous step's multiplier.
      world.step(dt / 2);
      expect(bob.position.y).toBeCloseTo(equilibriumY, 10);
    });

    it(`solves compliant volume with the actual timestep ${dt}`, () => {
      const a = new Particle(new Vector3(), 0);
      const b = new Particle(new Vector3(1, 0, 0), 0);
      const c = new Particle(new Vector3(0, 1, 0), 0);
      const d = new Particle(new Vector3(0, 0, 1));
      const compliance = 1e-5;
      const constraint = new VolumeConstraint(a, b, c, d, compliance);
      d.predictedPosition.z = 0.5;
      constraint.beginStep();
      for (let iteration = 0; iteration < 10; iteration++) constraint.solve(dt);
      // Three fixed vertices make volume linear in the fourth vertex's height.
      const alpha = compliance / (dt * dt);
      const expectedHeight = 0.5 + 0.5 * (1 / 36) / (1 / 36 + alpha);
      expect(d.predictedPosition.z).toBeCloseTo(expectedHeight, 12);
      expect(Tetrahedron.calculateSignedVolume(
        a.predictedPosition, b.predictedPosition, c.predictedPosition, d.predictedPosition,
      )).toBeCloseTo(expectedHeight / 6, 12);
      constraint.beginStep();
      constraint.solve(dt);
      expect(d.predictedPosition.z).toBeGreaterThan(expectedHeight);
    });
  }
});
