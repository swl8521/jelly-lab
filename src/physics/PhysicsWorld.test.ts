import { describe, it, expect } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";

describe("PhysicsWorld", () => {
  describe("initialization", () => {
    it("should initialize default gravity", () => {
      const world = new PhysicsWorld();

      expect(world.gravity).toEqual(
        new Vector3(0, -9.81, 0),
      );
    });

    it("should support custom gravity", () => {
      const world = new PhysicsWorld(
        new Vector3(0, -1.62, 0),
      );

      expect(world.gravity.y).toBe(-1.62);
    });

    it("should not share the input gravity reference", () => {
      const gravity = new Vector3(0, -9.81, 0);
      const world = new PhysicsWorld(gravity);

      gravity.y = 0;

      expect(world.gravity.y).toBe(-9.81);
    });
  });

  describe("particle management", () => {
    it("should add a particle", () => {
      const world = new PhysicsWorld();
      const particle = new Particle(new Vector3());

      world.addParticle(particle);

      expect(world.particleCount).toBe(1);
      expect(world.getParticles()[0]).toBe(particle);
    });

    it("should prevent duplicate particles", () => {
      const world = new PhysicsWorld();
      const particle = new Particle(new Vector3());

      world.addParticle(particle);
      world.addParticle(particle);

      expect(world.particleCount).toBe(1);
    });

    it("should allow distinct particles at the same position", () => {
      const world = new PhysicsWorld();

      world.addParticle(new Particle(new Vector3()));
      world.addParticle(new Particle(new Vector3()));

      expect(world.particleCount).toBe(2);
    });

    it("should remove a particle", () => {
      const world = new PhysicsWorld();
      const particle = new Particle(new Vector3());

      world.addParticle(particle);
      world.removeParticle(particle);

      expect(world.particleCount).toBe(0);
    });

    it("should ignore removal of an unknown particle", () => {
      const world = new PhysicsWorld();
      const particle = new Particle(new Vector3());

      world.addParticle(particle);
      world.removeParticle(new Particle(new Vector3()));

      expect(world.particleCount).toBe(1);
      expect(world.getParticles()[0]).toBe(particle);
    });

    it("should clear all particles", () => {
      const world = new PhysicsWorld();

      world.addParticle(new Particle(new Vector3()));
      world.addParticle(new Particle(new Vector3()));

      world.clear();

      expect(world.particleCount).toBe(0);
      expect(world.getParticles()).toHaveLength(0);
    });
  });

  describe("simulation", () => {
    it("should apply gravity to velocity", () => {
      const world = new PhysicsWorld();
      const particle = new Particle(new Vector3());

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.velocity.y).toBeCloseTo(-0.981);
    });

    it("should update particle position", () => {
      const world = new PhysicsWorld();
      const particle = new Particle(
        new Vector3(0, 5, 0),
      );

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.position.y).toBeCloseTo(4.9019);
      expect(particle.predictedPosition.y).toBeCloseTo(4.9019);
    });

    it("should preserve the previous position", () => {
      const world = new PhysicsWorld();
      const particle = new Particle(
        new Vector3(0, 5, 0),
      );

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.previousPosition).toEqual(
        new Vector3(0, 5, 0),
      );
    });

    it("should not move fixed particles", () => {
      const world = new PhysicsWorld();
      const particle = new Particle(
        new Vector3(0, 5, 0),
        0,
      );

      particle.velocity.set(1, 2, 3);

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.position).toEqual(
        new Vector3(0, 5, 0),
      );
      expect(particle.predictedPosition).toEqual(
        particle.position,
      );
      expect(particle.velocity).toEqual(new Vector3());
    });

    it("should apply equal gravity regardless of mass", () => {
      const world = new PhysicsWorld();

      const light = new Particle(new Vector3(), 1);
      const heavy = new Particle(new Vector3(), 10);

      world.addParticle(light);
      world.addParticle(heavy);

      world.step(0.1);

      expect(light.velocity.y).toBeCloseTo(
        heavy.velocity.y,
      );

      expect(light.position.y).toBeCloseTo(
        heavy.position.y,
      );
    });

    it("should preserve velocity without gravity", () => {
      const world = new PhysicsWorld(new Vector3());
      const particle = new Particle(new Vector3());

      particle.velocity.set(2, 3, 4);

      world.addParticle(particle);
      world.step(0.5);

      expect(particle.position).toEqual(
        new Vector3(1, 1.5, 2),
      );

      expect(particle.velocity).toEqual(
        new Vector3(2, 3, 4),
      );
    });

    it("should accumulate gravity over multiple steps", () => {
      const world = new PhysicsWorld();
      const particle = new Particle(
        new Vector3(0, 5, 0),
      );

      world.addParticle(particle);

      world.step(0.1);
      world.step(0.1);
      world.step(0.1);

      expect(particle.velocity.y).toBeCloseTo(-2.943);
      expect(particle.position.y).toBeCloseTo(4.4114);
      expect(particle.previousPosition.y).toBeCloseTo(4.7057);
    });
  });

  describe("validation", () => {
    it.each([0, -1, NaN, Infinity, -Infinity])(
      "should reject invalid delta time: %s",
      (deltaTime) => {
        const world = new PhysicsWorld();

        expect(() => {
          world.step(deltaTime);
        }).toThrow(
          "Delta time must be a finite positive number",
        );
      },
    );
  });

  describe("floor collision", () => {
    it("should disable floor collision by default", () => {
      const world = new PhysicsWorld();

      expect(world.floorCollisionEnabled).toBe(false);
      expect(world.floorHeight).toBe(0);
    });

    it("should allow penetration when collision is disabled", () => {
      const world = new PhysicsWorld();
      const particle = new Particle(new Vector3());

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.position.y).toBeLessThan(0);
    });

    it("should prevent floor penetration", () => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;

      const particle = new Particle(
        new Vector3(0, 0.05, 0),
      );

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.position.y).toBe(0);
      expect(particle.predictedPosition.y).toBe(0);
    });

    it("should not affect particles above the floor", () => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;

      const particle = new Particle(
        new Vector3(0, 5, 0),
      );

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.position.y).toBeCloseTo(4.9019);
    });

    it("should support custom floor height", () => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;
      world.floorHeight = 2;

      const particle = new Particle(
        new Vector3(0, 2.05, 0),
      );

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.position.y).toBe(2);
    });

    it("should not correct fixed particles", () => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;

      const particle = new Particle(
        new Vector3(0, -1, 0),
        0,
      );

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.position.y).toBe(-1);
    });

    it("should recalculate velocity after collision", () => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;

      const particle = new Particle(
        new Vector3(0, 0.2, 0),
      );

      particle.velocity.set(0, -3, 0);

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.position.y).toBe(0);
      expect(particle.velocity.y).toBeCloseTo(-2);
    });

    it("should keep resting particles stationary", () => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;

      const particle = new Particle(new Vector3());

      world.addParticle(particle);

      for (let i = 0; i < 60; i++) {
        world.step(1 / 60);
      }

      expect(particle.position.y).toBe(0);
      expect(particle.velocity.y).toBe(0);
    });

    it("should preserve horizontal movement", () => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;

      const particle = new Particle(new Vector3());
      particle.velocity.set(2, 0, 3);

      world.addParticle(particle);
      world.step(0.1);

      expect(particle.position.x).toBeCloseTo(0.2);
      expect(particle.position.y).toBe(0);
      expect(particle.position.z).toBeCloseTo(0.3);

      expect(particle.velocity.x).toBeCloseTo(2);
      expect(particle.velocity.z).toBeCloseTo(3);
    });

    it("should prevent penetration over multiple steps", () => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;

      const particle = new Particle(
        new Vector3(0, 5, 0),
      );

      world.addParticle(particle);

      for (let i = 0; i < 300; i++) {
        world.step(1 / 60);

        expect(particle.position.y)
          .toBeGreaterThanOrEqual(0);
      }

      expect(particle.position.y).toBe(0);
      expect(particle.velocity.y).toBe(0);
    });
  });
});