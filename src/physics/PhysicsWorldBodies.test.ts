import { describe, expect, it } from "vitest";
import { DEFAULT_BODY_ID, PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import { DistanceConstraint } from "./constraints/DistanceConstraint";

function createParticle(x: number): Particle {
  return new Particle(new Vector3(x, 1, 0));
}

describe("PhysicsWorld bodies", () => {
  it("should put a particle added without a body id into the default body", () => {
    const world = new PhysicsWorld();
    const particle = createParticle(0);

    world.addParticle(particle);

    expect(world.getBodyIds()).toEqual([DEFAULT_BODY_ID]);
    expect(world.bodyIdOf(particle)).toBe(DEFAULT_BODY_ID);
    expect(world.getBodyParticles(DEFAULT_BODY_ID)).toEqual([particle]);
  });

  it("should group particles by body id", () => {
    const world = new PhysicsWorld();
    const a = createParticle(0);
    const b = createParticle(1);
    const c = createParticle(2);

    world.addBody("left", [a, b]);
    world.addParticle(c, "right");

    expect(world.bodyCount).toBe(2);
    expect(world.getBodyIds()).toEqual(["left", "right"]);
    expect(world.getBodyParticles("left")).toEqual([a, b]);
    expect(world.getBodyParticles("right")).toEqual([c]);
    expect(world.particleCount).toBe(3);
  });

  it("should extend an existing body when its id is reused", () => {
    const world = new PhysicsWorld();
    const a = createParticle(0);
    const b = createParticle(1);

    world.addBody("jelly", [a]);
    world.addBody("jelly", [b]);

    expect(world.bodyCount).toBe(1);
    expect(world.getBodyParticles("jelly")).toEqual([a, b]);
  });

  it("should keep the first body when the same particle is added twice", () => {
    const world = new PhysicsWorld();
    const particle = createParticle(0);

    world.addParticle(particle, "left");
    world.addParticle(particle, "right");

    expect(world.bodyCount).toBe(1);
    expect(world.bodyIdOf(particle)).toBe("left");
    expect(world.particleCount).toBe(1);
  });

  it("should reject an empty body id", () => {
    const world = new PhysicsWorld();

    expect(() => world.addParticle(createParticle(0), "")).toThrow(
      "Body id must not be empty",
    );
  });

  it("should report no body for an unknown particle", () => {
    const world = new PhysicsWorld();

    expect(world.bodyIdOf(createParticle(0))).toBeNull();
    expect(world.getBodyParticles("missing")).toEqual([]);
  });

  it("should drop a body once its last particle is removed", () => {
    const world = new PhysicsWorld();
    const a = createParticle(0);
    const b = createParticle(1);

    world.addBody("jelly", [a, b]);
    world.removeParticle(a);

    expect(world.getBodyParticles("jelly")).toEqual([b]);

    world.removeParticle(b);

    expect(world.bodyCount).toBe(0);
    expect(world.getBodyIds()).toEqual([]);
  });

  it("should remove a body with its particles and constraints", () => {
    const world = new PhysicsWorld();
    const a = createParticle(0);
    const b = createParticle(1);
    const kept = createParticle(5);
    const other = createParticle(6);

    world.addBody("left", [a, b]);
    world.addBody("right", [kept, other]);
    world.addConstraint(new DistanceConstraint(a, b));
    world.addConstraint(new DistanceConstraint(kept, other));

    world.removeBody("left");

    expect(world.bodyCount).toBe(1);
    expect(world.getBodyIds()).toEqual(["right"]);
    expect(world.particleCount).toBe(2);
    expect(world.constraintCount).toBe(1);
  });

  it("should ignore removing a body that does not exist", () => {
    const world = new PhysicsWorld();

    world.addBody("jelly", [createParticle(0)]);
    world.removeBody("missing");

    expect(world.bodyCount).toBe(1);
  });

  it("should clear every body", () => {
    const world = new PhysicsWorld();

    world.addBody("left", [createParticle(0)]);
    world.addBody("right", [createParticle(1)]);

    world.clear();

    expect(world.bodyCount).toBe(0);
    expect(world.particleCount).toBe(0);
  });
});
