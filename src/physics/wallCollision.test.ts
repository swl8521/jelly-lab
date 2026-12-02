import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import { createDemoSimulation, DEMO_WALL_HALF_EXTENT } from "./createDemoSimulation";

const DELTA_TIME = 1 / 60;

describe("arena walls", () => {
  it("should be off by default and on in the demo", () => {
    expect(new PhysicsWorld().wallCollisionEnabled).toBe(false);

    const { world } = createDemoSimulation("standard", 1);

    expect(world.wallCollisionEnabled).toBe(true);
    expect(world.wallHalfExtent).toBe(DEMO_WALL_HALF_EXTENT);
  });

  it("should reject a half extent that is not positive", () => {
    const world = new PhysicsWorld();

    expect(() => { world.wallHalfExtent = 0; }).toThrow("Wall half extent");
    expect(() => { world.wallHalfExtent = -2; }).toThrow("Wall half extent");
  });

  it("should stop a particle thrown at a wall", () => {
    const world = new PhysicsWorld(new Vector3(0, 0, 0));

    world.wallCollisionEnabled = true;
    world.wallHalfExtent = 2;

    const particle = new Particle(new Vector3(0, 1, 0));
    particle.velocity.set(30, 0, 12);

    world.addParticle(particle);

    for (let i = 0; i < 300; i++) {
      world.step(DELTA_TIME);
      expect(particle.position.x).toBeLessThanOrEqual(2);
      expect(particle.position.z).toBeLessThanOrEqual(2);
    }

    expect(particle.position.x).toBeCloseTo(2, 9);
  });

  it("should leave a particle well inside alone", () => {
    const world = new PhysicsWorld(new Vector3(0, 0, 0));

    world.wallCollisionEnabled = true;
    world.wallHalfExtent = 4;

    const particle = new Particle(new Vector3(1, 1, -1));
    world.addParticle(particle);
    world.step(DELTA_TIME);

    expect(particle.position.x).toBe(1);
    expect(particle.position.z).toBe(-1);
  });

  it("should not move a fixed particle outside the arena", () => {
    const world = new PhysicsWorld(new Vector3(0, 0, 0));

    world.wallCollisionEnabled = true;
    world.wallHalfExtent = 1;

    const fixed = new Particle(new Vector3(5, 1, 0), 0);
    world.addParticle(fixed);
    world.step(DELTA_TIME);

    expect(fixed.position.x).toBe(5);
  });

  it("should keep a hard-thrown jelly inside the arena", () => {
    const { world, lattice } = createDemoSimulation("standard", 1);

    for (const particle of lattice.getParticles()) {
      particle.velocity.set(25, 2, 18);
    }

    for (let i = 0; i < 60 * 5; i++) {
      world.step(DELTA_TIME);

      for (const particle of world.getParticles()) {
        expect(particle.position.x).toBeLessThanOrEqual(DEMO_WALL_HALF_EXTENT + 1e-9);
        expect(particle.position.z).toBeLessThanOrEqual(DEMO_WALL_HALF_EXTENT + 1e-9);
        expect(particle.position.y).toBeGreaterThanOrEqual(0);
      }
    }
  }, 15000);
});
