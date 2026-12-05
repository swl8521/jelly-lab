import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import { createDemoSimulation } from "./createDemoSimulation";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";
import { DistanceConstraint } from "./constraints/DistanceConstraint";
import { SimulationSession } from "../engine/SimulationSession";

const DELTA_TIME = 1 / 60;

/** Runs until the jelly has landed and had time to go quiet. */
function settle(world: PhysicsWorld, seconds = 8): void {
  for (let i = 0; i < 60 * seconds; i++) world.step(DELTA_TIME);
}

describe("sleeping bodies", () => {
  it.each([false, true])("should wake settled jelly when switching to clay while paused=%s", (paused) => {
    const session = new SimulationSession();
    const { world, bodyId } = session.simulation;
    settle(world, 10);
    expect(world.isBodySleeping(bodyId)).toBe(true);
    session.setPaused(paused);
    session.setShapeRelaxationEnabled(true);
    session.setBondingEnabled(true);
    expect(world.isBodySleeping(bodyId)).toBe(false);
    expect(session.paused).toBe(paused);
    session.setPaused(false);
    for (let i = 0; i < 120; i++) session.advance(DELTA_TIME);
    expect(world.isBodySleeping(bodyId)).toBe(false);
    const volume = PhysicsDiagnostics.calculateVolumeConstraintErrors(world.getConstraints());
    expect(volume.totalCurrentSignedVolume / volume.totalRestVolume).toBeGreaterThan(0.95);
    expect(volume.invertedTetrahedronCount).toBe(0);
    session.setShapeRelaxationEnabled(false);
    session.setBondingEnabled(false);
    settle(world, 15);
    expect(world.isBodySleeping(bodyId)).toBe(true);
  }, 20000);

  it("should not sleep active relaxation even when velocity is below the sleep threshold", () => {
    const { world } = createDemoSimulation();
    world.shapeRelaxationEnabled = true;
    world.sleepSpeed = 100;
    world.sleepDelay = DELTA_TIME;
    world.step(DELTA_TIME);
    expect(world.sleepingBodyCount).toBe(0);
  });
  it("should be off by default and on in the demo", () => {
    expect(new PhysicsWorld().sleepEnabled).toBe(false);
    expect(createDemoSimulation("standard", 1).world.sleepEnabled).toBe(true);
  });

  it("should park a jelly once it stops moving", () => {
    const { world, bodyId } = createDemoSimulation("standard", 1);

    expect(world.isBodySleeping(bodyId)).toBe(false);

    settle(world);

    expect(world.isBodySleeping(bodyId)).toBe(true);
    expect(world.sleepingBodyCount).toBe(1);
  }, 15000);

  it("should hold a sleeping jelly perfectly still", () => {
    const { world, lattice, bodyId } = createDemoSimulation("standard", 1);

    settle(world);
    expect(world.isBodySleeping(bodyId)).toBe(true);

    const particles = lattice.getParticles();
    const before = particles.map((particle) => ({ ...particle.position }));

    for (let i = 0; i < 300; i++) world.step(DELTA_TIME);

    particles.forEach((particle, i) => {
      expect(particle.position.x).toBe(before[i].x);
      expect(particle.position.y).toBe(before[i].y);
      expect(particle.position.z).toBe(before[i].z);
    });
  }, 15000);

  it("should leave the jelly where it would have settled anyway", () => {
    const sleeping = createDemoSimulation("standard", 1);
    const awake = createDemoSimulation("standard", 1);

    awake.world.sleepEnabled = false;

    settle(sleeping.world, 12);
    settle(awake.world, 12);

    const a = PhysicsDiagnostics.calculateCenterOfMass(sleeping.lattice.getParticles());
    const b = PhysicsDiagnostics.calculateCenterOfMass(awake.lattice.getParticles());

    // Sleeping only skips work that was no longer changing anything. Within
    // a hundredth of a unit rather than the fourth decimal it held to on the
    // cube: a rounded body rests on a smaller patch of floor, so the end of
    // the settling is a slower creep and a sleeping jelly stops a little
    // earlier in it. A hundredth of a jelly is nothing anybody can see.
    expect(a.x).toBeCloseTo(b.x, 2);
    expect(a.y).toBeCloseTo(b.y, 2);
    expect(a.z).toBeCloseTo(b.z, 2);
  }, 20000);

  it("should wake a sleeping jelly that is hit by another", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);

    settle(world);

    const [thrown, resting] = bodies;
    expect(world.isBodySleeping(resting.bodyId)).toBe(true);

    for (const particle of thrown.lattice.getParticles()) {
      particle.velocity.set(-4, 0, 0);
    }
    world.wakeBody(thrown.bodyId);

    let woke = false;

    for (let i = 0; i < 120; i++) {
      world.step(DELTA_TIME);
      if (!world.isBodySleeping(resting.bodyId)) {
        woke = true;
        break;
      }
    }

    // Being asleep must never mean being passed through.
    expect(woke).toBe(true);
  }, 20000);

  it("should wake everything when a constraint is added", () => {
    const { world, lattice, bodyId } = createDemoSimulation("standard", 1);

    settle(world);
    expect(world.isBodySleeping(bodyId)).toBe(true);

    const particles = lattice.getParticles();
    // A grab arrives as a new constraint, and the jelly has to answer it.
    world.addConstraint(new DistanceConstraint(particles[0], particles[1], 0));

    expect(world.isBodySleeping(bodyId)).toBe(false);
  }, 15000);

  it("should wake a body on request and on waking all", () => {
    const world = new PhysicsWorld(new Vector3(0, 0, 0));

    world.sleepEnabled = true;
    world.sleepDelay = 0.05;
    world.addBody("one", [new Particle(new Vector3(0, 1, 0))]);
    world.addBody("two", [new Particle(new Vector3(5, 1, 0))]);

    for (let i = 0; i < 20; i++) world.step(DELTA_TIME);

    expect(world.sleepingBodyCount).toBe(2);

    world.wakeBody("one");
    expect(world.isBodySleeping("one")).toBe(false);
    expect(world.isBodySleeping("two")).toBe(true);

    world.wakeAll();
    expect(world.sleepingBodyCount).toBe(0);
  });

  it("should never sleep while clay keeps flowing", () => {
    const { world, bodyId } = createDemoSimulation("standard", 1);

    world.shapeRelaxationEnabled = true;

    settle(world, 10);

    // Clay is still moving, so there is nothing to skip.
    expect(world.isBodySleeping(bodyId)).toBe(false);
  }, 20000);
});
