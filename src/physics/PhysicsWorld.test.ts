import { describe, expect, it, vi } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import { DistanceConstraint } from "./constraints/DistanceConstraint";
import type { Constraint } from "./constraints/Constraint";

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

  describe("solver configuration", () => {
    it("should initialize with 5 solver iterations", () => {
      const world = new PhysicsWorld();

      expect(world.solverIterations).toBe(5);
    });

    it("should support custom solver iterations", () => {
      const world = new PhysicsWorld();

      world.solverIterations = 10;

      expect(world.solverIterations).toBe(10);
    });

    it.each([0, -1, 1.5, NaN, Infinity, -Infinity])(
      "should reject invalid solver iterations: %s",
      (iterations) => {
        const world = new PhysicsWorld();

        expect(() => {
          world.solverIterations = iterations;
        }).toThrow(
          "Solver iterations must be a positive integer",
        );

        expect(world.solverIterations).toBe(5);
      },
    );
  });

  describe("constraint management", () => {
    it("should initialize without constraints", () => {
      const world = new PhysicsWorld();

      expect(world.constraintCount).toBe(0);
      expect(world.getConstraints()).toHaveLength(0);
    });

    it("should add a constraint", () => {
      const world = new PhysicsWorld();

      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));

      world.addParticle(a);
      world.addParticle(b);

      const constraint = new DistanceConstraint(a, b);

      world.addConstraint(constraint);

      expect(world.constraintCount).toBe(1);
      expect(world.getConstraints()[0]).toBe(constraint);
    });

    it("should prevent duplicate constraint references", () => {
      const world = new PhysicsWorld();

      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));

      world.addParticle(a);
      world.addParticle(b);

      const constraint = new DistanceConstraint(a, b);

      world.addConstraint(constraint);
      world.addConstraint(constraint);

      expect(world.constraintCount).toBe(1);
    });

    it("should allow different constraint instances", () => {
      const world = new PhysicsWorld();

      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));

      world.addParticle(a);
      world.addParticle(b);

      const first = new DistanceConstraint(a, b);
      const second = new DistanceConstraint(a, b);

      world.addConstraint(first);
      world.addConstraint(second);

      expect(world.constraintCount).toBe(2);
    });

    it("should remove a registered constraint", () => {
      const world = new PhysicsWorld();

      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));

      world.addParticle(a);
      world.addParticle(b);

      const constraint = new DistanceConstraint(a, b);

      world.addConstraint(constraint);
      world.removeConstraint(constraint);

      expect(world.constraintCount).toBe(0);
    });

    it("should ignore removal of an unknown constraint", () => {
      const world = new PhysicsWorld();

      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));

      world.addParticle(a);
      world.addParticle(b);

      const first = new DistanceConstraint(a, b);
      const second = new DistanceConstraint(a, b);

      world.addConstraint(first);
      world.removeConstraint(second);

      expect(world.constraintCount).toBe(1);
      expect(world.getConstraints()[0]).toBe(first);
    });
  });

  describe("particle lifecycle with constraints", () => {
    it("should remove all constraints connected to a removed particle", () => {
      const world = new PhysicsWorld();

      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));
      const c = new Particle(new Vector3(2, 0, 0));
      const d = new Particle(new Vector3(3, 0, 0));

      for (const particle of [a, b, c, d]) {
        world.addParticle(particle);
      }

      const ab = new DistanceConstraint(a, b);
      const bc = new DistanceConstraint(b, c);
      const cd = new DistanceConstraint(c, d);

      world.addConstraint(ab);
      world.addConstraint(bc);
      world.addConstraint(cd);

      world.removeParticle(b);

      expect(world.particleCount).toBe(3);
      expect(world.constraintCount).toBe(1);

      expect(world.getConstraints()).toEqual([cd]);
    });

    it("should preserve constraints when removing an unrelated particle", () => {
      const world = new PhysicsWorld();

      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));
      const c = new Particle(new Vector3(2, 0, 0));

      world.addParticle(a);
      world.addParticle(b);
      world.addParticle(c);

      const constraint = new DistanceConstraint(a, b);

      world.addConstraint(constraint);
      world.removeParticle(c);

      expect(world.particleCount).toBe(2);
      expect(world.constraintCount).toBe(1);
      expect(world.getConstraints()[0]).toBe(constraint);
    });

    it("should clear particles and constraints", () => {
      const world = new PhysicsWorld();

      const a = new Particle(new Vector3());
      const b = new Particle(new Vector3(1, 0, 0));

      world.addParticle(a);
      world.addParticle(b);

      world.addConstraint(new DistanceConstraint(a, b));

      world.clear();

      expect(world.particleCount).toBe(0);
      expect(world.constraintCount).toBe(0);

      expect(world.getParticles()).toHaveLength(0);
      expect(world.getConstraints()).toHaveLength(0);
    });
  });

  describe("solver execution", () => {
    it("should solve constraints 5 times by default", () => {
      const world = new PhysicsWorld();

      const constraint: Constraint = {
        beginStep: vi.fn(),
        solve: vi.fn(),
        containsParticle: vi.fn(() => false),
      };

      world.addConstraint(constraint);

      world.step(1 / 60);

      expect(constraint.solve).toHaveBeenCalledTimes(5);
      expect(constraint.beginStep).toHaveBeenCalledTimes(1);
      expect(constraint.solve).toHaveBeenCalledWith(1 / 60);

      world.step(1 / 120);
      expect(constraint.beginStep).toHaveBeenCalledTimes(2);
      expect(constraint.solve).toHaveBeenLastCalledWith(1 / 120);
    });

    it("should respect custom solver iterations", () => {
      const world = new PhysicsWorld();

      world.solverIterations = 10;

      const constraint: Constraint = {
        beginStep: vi.fn(),
        solve: vi.fn(),
        containsParticle: vi.fn(() => false),
      };

      world.addConstraint(constraint);

      world.step(1 / 60);

      expect(constraint.solve).toHaveBeenCalledTimes(10);
    });

    it("should solve every registered constraint", () => {
      const world = new PhysicsWorld();

      const first: Constraint = {
        beginStep: vi.fn(),
        solve: vi.fn(),
        containsParticle: vi.fn(() => false),
      };

      const second: Constraint = {
        beginStep: vi.fn(),
        solve: vi.fn(),
        containsParticle: vi.fn(() => false),
      };

      world.addConstraint(first);
      world.addConstraint(second);

      world.step(1 / 60);

      expect(first.solve).toHaveBeenCalledTimes(5);
      expect(second.solve).toHaveBeenCalledTimes(5);
    });

    it("should maintain distance between connected particles", () => {
      const world = new PhysicsWorld(new Vector3());

      const a = new Particle(new Vector3(0, 0, 0));
      const b = new Particle(new Vector3(1, 0, 0));

      world.addParticle(a);
      world.addParticle(b);

      world.addConstraint(new DistanceConstraint(a, b));

      b.velocity.set(10, 0, 0);

      world.step(0.1);

      const distance = b.position
        .clone()
        .sub(a.position)
        .length();

      expect(distance).toBeCloseTo(1);

      expect(a.position.x).toBeCloseTo(0.5);
      expect(b.position.x).toBeCloseTo(1.5);

      expect(a.velocity.x).toBeCloseTo(5);
      expect(b.velocity.x).toBeCloseTo(5);
    });

    it("should apply gravity only once per physics step", () => {
      const world = new PhysicsWorld();

      world.solverIterations = 10;

      const particle = new Particle(new Vector3(0, 5, 0));

      world.addParticle(particle);

      world.step(0.1);

      expect(particle.velocity.y).toBeCloseTo(-0.981);
      expect(particle.position.y).toBeCloseTo(4.9019);
    });

    it("should alternate constraint solving order", () => {
      const world = new PhysicsWorld();

      world.solverIterations = 4;

      const order: string[] = [];

      for (const name of ["A", "B", "C"]) {
        const constraint: Constraint = {
          beginStep: () => {},
          solve: () => {
            order.push(name);
          },
          containsParticle: () => false,
        };

        world.addConstraint(constraint);
      }

      world.step(1 / 60);

      expect(order).toEqual([
        "A", "B", "C",
        "C", "B", "A",
        "A", "B", "C",
        "C", "B", "A",
      ]);
    });

    it("should preserve registered constraint order", () => {
      const world = new PhysicsWorld();

      world.solverIterations = 4;

      const first: Constraint = {
        beginStep: vi.fn(),
        solve: vi.fn(),
        containsParticle: () => false,
      };

      const second: Constraint = {
        beginStep: vi.fn(),
        solve: vi.fn(),
        containsParticle: () => false,
      };

      const third: Constraint = {
        beginStep: vi.fn(),
        solve: vi.fn(),
        containsParticle: () => false,
      };

      world.addConstraint(first);
      world.addConstraint(second);
      world.addConstraint(third);

      world.step(1 / 60);

      expect(world.getConstraints()[0]).toBe(first);
      expect(world.getConstraints()[1]).toBe(second);
      expect(world.getConstraints()[2]).toBe(third);
    });

    it("should alternate correctly with odd solver iterations", () => {
      const world = new PhysicsWorld();

      world.solverIterations = 5;

      const order: string[] = [];

      for (const name of ["A", "B"]) {
        const constraint: Constraint = {
          beginStep: () => {},
          solve: () => {
            order.push(name);
          },
          containsParticle: () => false,
        };

        world.addConstraint(constraint);
      }

      world.step(1 / 60);

      expect(order).toEqual([
        "A", "B",
        "B", "A",
        "A", "B",
        "B", "A",
        "A", "B",
      ]);
    });
  });

  describe("collision integration", () => {
    it("should resolve floor collision after constraints", () => {
      const world = new PhysicsWorld(new Vector3());

      world.floorCollisionEnabled = true;
      world.floorHeight = 0;

      const particle = new Particle(new Vector3(0, 1, 0));

      world.addParticle(particle);

      const constraint: Constraint = {
        beginStep: () => {},
        solve: () => {
          particle.predictedPosition.y = -1;
        },
        containsParticle: (target) => target === particle,
      };

      world.addConstraint(constraint);

      world.step(0.1);

      expect(particle.predictedPosition.y).toBe(0);
      expect(particle.position.y).toBe(0);
    });

    it("should preserve distance and floor collision for connected particles", () => {
      const world = new PhysicsWorld();

      world.floorCollisionEnabled = true;
      world.floorHeight = 0;
      world.solverIterations = 10;

      const a = new Particle(new Vector3(0, 1, 0));
      const b = new Particle(new Vector3(1, 1, 0));

      world.addParticle(a);
      world.addParticle(b);

      const constraint = new DistanceConstraint(a, b);

      world.addConstraint(constraint);

      for (let i = 0; i < 300; i++) {
        world.step(1 / 60);

        expect(a.position.y).toBeGreaterThanOrEqual(0);
        expect(b.position.y).toBeGreaterThanOrEqual(0);
      }

      const distance = b.position
        .clone()
        .sub(a.position)
        .length();

      expect(distance).toBeCloseTo(1);

      expect(a.position.y).toBeCloseTo(0);
      expect(b.position.y).toBeCloseTo(0);
    });
  });
});

