import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";

describe("Floor friction", () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    it.each([1, 5, 10])(`applies one Coulomb impulse at dt=${dt}, iterations=%s`, (iterations) => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;
      world.floorFriction = 0.45;
      world.solverIterations = iterations;
      const particle = new Particle(new Vector3());
      particle.velocity.x = 1;
      world.addParticle(particle);
      world.step(dt);
      expect(particle.velocity.x).toBeCloseTo(1 - 0.45 * 9.81 * dt, 10);
      expect(particle.velocity.z).toBe(0);
      expect(particle.position.y).toBe(0);
    });
  }

  it("allows friction to remove angular momentum even while internal correction is enabled", () => {
    const run = (coefficient: number) => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;
      world.floorFriction = coefficient;
      world.angularMomentumCorrectionEnabled = true;
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const particle = new Particle(new Vector3(x, 0, z));
        particle.velocity.set(z, 0, -x);
        world.addParticle(particle);
      }
      for (let step = 0; step < 120; step++) world.step(1 / 60);
      return PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints());
    };
    expect(run(0).angularMomentum.y).toBeCloseTo(8, 9);
    const withFriction = run(0.45);
    expect(Math.abs(withFriction.angularMomentum.y)).toBeLessThan(1e-9);
    expect(withFriction.kineticEnergy).toBeLessThan(1e-12);
  });

  it("does not slow airborne particles or reverse slow contact motion", () => {
    const world = new PhysicsWorld();
    world.floorCollisionEnabled = true;
    world.floorFriction = 0.45;
    const airborne = new Particle(new Vector3(0, 2, 0));
    const contact = new Particle(new Vector3());
    airborne.velocity.x = 1;
    contact.velocity.set(0.001, 0, -0.001);
    world.addParticle(airborne);
    world.addParticle(contact);
    world.step(1 / 60);
    expect(airborne.velocity.x).toBeCloseTo(1, 12);
    expect(contact.velocity.x).toBe(0);
    expect(contact.velocity.z).toBeCloseTo(0, 12);
  });

  it.each([-1, NaN, Infinity])("rejects invalid friction %s", (value) => {
    const world = new PhysicsWorld();
    expect(() => { world.floorFriction = value; }).toThrow("Floor friction must be finite and non-negative");
  });
});
