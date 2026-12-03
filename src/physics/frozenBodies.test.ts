import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";

/** One particle per body, which is enough to watch a body move or not. */
function world(): PhysicsWorld {
  const physics = new PhysicsWorld();
  physics.wallCollisionEnabled = false;
  physics.floorCollisionEnabled = false;

  for (const id of ["near", "far"]) {
    physics.addParticle(new Particle(new Vector3(id === "near" ? -1 : 1, 5, 0), 1), id);
  }

  return physics;
}

function heightOf(physics: PhysicsWorld, bodyId: string): number {
  return physics.getBodyParticles(bodyId)[0].position.y;
}

describe("a body nobody is watching", () => {
  it("does not move while the rest of the world does", () => {
    const physics = world();
    physics.freezeBody("far");

    for (let i = 0; i < 10; i++) physics.step(1 / 60);

    expect(heightOf(physics, "near")).toBeLessThan(5);
    expect(heightOf(physics, "far")).toBe(5);
  });

  it("keeps the speed it had, so it falls on from there", () => {
    const physics = world();
    for (let i = 0; i < 30; i++) physics.step(1 / 60);

    const falling = physics.getBodyParticles("far")[0].velocity.y;
    expect(falling).toBeLessThan(-0.4);

    physics.freezeBody("far");
    for (let i = 0; i < 30; i++) physics.step(1 / 60);
    expect(physics.getBodyParticles("far")[0].velocity.y).toBeCloseTo(falling, 9);

    // Carrying on from the speed it had, not from a standstill: parking it
    // would turn arriving in a region into every jelly there starting again.
    physics.thawBody("far");
    const before = heightOf(physics, "far");
    physics.step(1 / 60);

    // The step it takes is the speed it kept, plus the gravity of that step.
    const expected = (falling + physics.gravity.y / 60) / 60;
    expect(heightOf(physics, "far") - before).toBeCloseTo(expected, 6);
  });

  it("is not counted among the bodies worth solving", () => {
    const physics = world();

    physics.freezeBody("far");
    physics.step(1 / 60);

    expect(physics.frozenBodyCount).toBe(1);
    expect(physics.isBodyFrozen("far")).toBe(true);
    expect(physics.isBodyFrozen("near")).toBe(false);
  });
});

describe("freezing and sleeping are different questions", () => {
  it("waking a body does not thaw it", () => {
    const physics = world();
    physics.freezeBody("far");

    // Anything that disturbs a body wakes it, and a collision can. Whether
    // somebody is watching that part of the world is not something a
    // collision knows about.
    physics.wakeBody("far");

    expect(physics.isBodyFrozen("far")).toBe(true);
    for (let i = 0; i < 10; i++) physics.step(1 / 60);
    expect(heightOf(physics, "far")).toBe(5);
  });

  it("does not fall asleep while frozen, having not been still", () => {
    const physics = world();
    physics.sleepEnabled = true;
    physics.sleepDelay = 0.2;
    physics.freezeBody("far");

    for (let i = 0; i < 60; i++) physics.step(1 / 60);

    // Held in the air with no forces reaching it, it would otherwise look
    // perfectly quiet and be parked as if it had settled.
    expect(physics.isBodySleeping("far")).toBe(false);
  });

  it("thaws every body at once when asked", () => {
    const physics = world();
    physics.freezeBody("near");
    physics.freezeBody("far");

    physics.thawAll();

    expect(physics.frozenBodyCount).toBe(0);
    physics.step(1 / 60);
    expect(heightOf(physics, "near")).toBeLessThan(5);
  });
});
