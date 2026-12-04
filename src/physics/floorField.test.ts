import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";

/** A hill: the ground rises one unit for every unit east. */
const slope = (x: number) => x;

describe("a floor that is the shape of the ground", () => {
  it("catches a particle at the height of the ground under it", () => {
    const world = new PhysicsWorld();
    world.floorCollisionEnabled = true;
    world.floorField = slope;
    const particle = new Particle(new Vector3(3, 5, 0));
    world.addParticle(particle);

    for (let step = 0; step < 120; step++) world.step(1 / 60);

    expect(particle.position.y).toBeCloseTo(3, 6);
  });

  it("lets a particle fall into a hollow instead of holding it at zero", () => {
    const world = new PhysicsWorld();
    world.floorCollisionEnabled = true;
    world.floorField = slope;
    // The ground here is two units down. A flat floor would have caught this
    // particle at zero, standing on nothing.
    const particle = new Particle(new Vector3(-2, 0, 0));
    world.addParticle(particle);

    world.step(1 / 60);
    expect(particle.position.y).toBeLessThan(0);

    for (let step = 0; step < 240; step++) world.step(1 / 60);
    expect(particle.position.y).toBeCloseTo(-2, 6);
  });

  it("rubs a particle that is on the ground, not one at the height of zero", () => {
    const run = (field: ((x: number, z: number) => number) | null) => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;
      world.floorFriction = 0.45;
      world.floorField = field;
      const particle = new Particle(new Vector3(3, field ? 3 : 0, 0));
      // Across the hillside rather than up or down it, so the contact is the
      // same one a flat floor makes and only the height differs.
      particle.velocity.z = 1;
      world.addParticle(particle);
      world.step(1 / 60);

      return particle.velocity.z;
    };

    // Sliding on a hillside is sliding, so it slows by the impulse a flat
    // floor gives. Before the floor had a shape, a particle three units up
    // was in the air and kept all of its speed.
    expect(run(slope)).toBeCloseTo(run(null), 10);
    expect(run(slope)).toBeLessThan(1);
  });

  it("rubs harder against a slope walked into than across", () => {
    const run = (towards: "x" | "z") => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;
      world.floorFriction = 0.45;
      world.floorField = slope;
      const particle = new Particle(new Vector3(3, 3, 0));
      particle.velocity[towards] = 1;
      world.addParticle(particle);
      world.step(1 / 60);

      return particle.velocity[towards];
    };

    // Not a flaw to correct: friction here is bounded by how hard the floor
    // had to push, and a step uphill pushes into the hill. It is why a jelly
    // slows on a crater wall and keeps going along its bottom.
    expect(run("x")).toBeLessThan(run("z"));
  });

  it("falls back to the flat floor where the ground is not a number", () => {
    const world = new PhysicsWorld();
    world.floorCollisionEnabled = true;
    world.floorHeight = 0;
    world.floorField = () => Number.NaN;
    const particle = new Particle(new Vector3(0, 2, 0));
    world.addParticle(particle);

    for (let step = 0; step < 120; step++) world.step(1 / 60);

    expect(particle.position.y).toBe(0);
  });

  it("still lets friction on a slope take a spin away", () => {
    // The rule this protects: the correction exists to stop a landed jelly
    // turning on its own, and it must not undo a turn the outside world
    // really applied. A sloped floor does not change that - its contact is
    // solved straight upwards, which has no moment about the vertical axis -
    // and friction, which does, is applied after the correction.
    const run = (coefficient: number) => {
      const world = new PhysicsWorld();
      world.floorCollisionEnabled = true;
      world.floorFriction = coefficient;
      world.floorField = slope;
      world.angularMomentumCorrectionEnabled = true;
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const particle = new Particle(new Vector3(x, slope(x), z));
        particle.velocity.set(z, 0, -x);
        world.addParticle(particle);
      }
      for (let step = 0; step < 120; step++) world.step(1 / 60);

      return PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints());
    };

    // Spinning on the hillside, kept by the correction while nothing rubs it.
    expect(run(0).angularMomentum.y).toBeCloseTo(8, 6);
    // And taken away by friction, which is what friction is for.
    expect(Math.abs(run(0.45).angularMomentum.y)).toBeLessThan(1);
  });
});
