import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import { createDemoSimulation, DEMO_BODY_COLLISION_RADIUS } from "./createDemoSimulation";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";

const DELTA_TIME = 1 / 60;
const RADIUS = DEMO_BODY_COLLISION_RADIUS;

function createWorld(): PhysicsWorld {
  const world = new PhysicsWorld(new Vector3(0, 0, 0));

  world.bodyCollisionEnabled = true;
  world.bodyCollisionRadius = RADIUS;

  return world;
}

function distanceBetween(a: Particle, b: Particle): number {
  return Math.hypot(
    a.position.x - b.position.x,
    a.position.y - b.position.y,
    a.position.z - b.position.z,
  );
}

describe("body collision settings", () => {
  it("should be off by default", () => {
    const world = new PhysicsWorld();

    expect(world.bodyCollisionEnabled).toBe(false);
    expect(world.bodyContactActive).toBe(false);
  });

  it("should reject a radius that is not positive", () => {
    const world = new PhysicsWorld();

    expect(() => { world.bodyCollisionRadius = 0; }).toThrow("Body collision radius");
    expect(() => { world.bodyCollisionRadius = -1; }).toThrow("Body collision radius");
    expect(() => { world.bodyCollisionRadius = NaN; }).toThrow("Body collision radius");
  });

  it("should be enabled with a radius by the demo", () => {
    const { world } = createDemoSimulation("standard", 2);

    expect(world.bodyCollisionEnabled).toBe(true);
    expect(world.bodyCollisionRadius).toBe(RADIUS);
  });
});

describe("particle contact between bodies", () => {
  it("should push two overlapping particles apart to one diameter", () => {
    const world = createWorld();
    const left = new Particle(new Vector3(-0.05, 1, 0));
    const right = new Particle(new Vector3(0.05, 1, 0));

    world.addParticle(left, "a");
    world.addParticle(right, "b");
    world.step(DELTA_TIME);

    expect(distanceBetween(left, right)).toBeCloseTo(RADIUS * 2, 9);
    // Equal masses share the correction, so the midpoint does not move.
    expect((left.position.x + right.position.x) / 2).toBeCloseTo(0, 9);
    expect(world.bodyContactActive).toBe(true);
    expect(world.wasBodyInContact("a")).toBe(true);
  });

  it("should leave particles that are already apart alone", () => {
    const world = createWorld();
    const left = new Particle(new Vector3(-1, 1, 0));
    const right = new Particle(new Vector3(1, 1, 0));

    world.addParticle(left, "a");
    world.addParticle(right, "b");
    world.step(DELTA_TIME);

    expect(left.position.x).toBeCloseTo(-1, 12);
    expect(right.position.x).toBeCloseTo(1, 12);
    expect(world.bodyContactActive).toBe(false);
  });

  it("should never touch particles of the same body", () => {
    const world = createWorld();
    const first = new Particle(new Vector3(0, 1, 0));
    const second = new Particle(new Vector3(0.01, 1, 0));

    world.addBody("one", [first, second]);
    world.step(DELTA_TIME);

    // Within a lattice the particles sit closer than one diameter at rest.
    expect(distanceBetween(first, second)).toBeCloseTo(0.01, 12);
    expect(world.bodyContactActive).toBe(false);
  });

  it("should move only the free particle when the other is fixed", () => {
    const world = createWorld();
    const fixed = new Particle(new Vector3(0, 1, 0), 0);
    const free = new Particle(new Vector3(0.05, 1, 0));

    world.addParticle(fixed, "wall");
    world.addParticle(free, "jelly");
    world.step(DELTA_TIME);

    expect(fixed.position.x).toBe(0);
    expect(free.position.x).toBeCloseTo(RADIUS * 2, 9);
  });

  it("should separate exactly coincident particles instead of dividing by zero", () => {
    const world = createWorld();
    const first = new Particle(new Vector3(0, 1, 0));
    const second = new Particle(new Vector3(0, 1, 0));

    world.addParticle(first, "a");
    world.addParticle(second, "b");
    world.step(DELTA_TIME);

    expect(Number.isFinite(first.position.y)).toBe(true);
    expect(distanceBetween(first, second)).toBeCloseTo(RADIUS * 2, 9);
  });

  it("should keep a contact particle above the floor", () => {
    const world = createWorld();

    world.floorCollisionEnabled = true;
    world.floorHeight = 0;

    const low = new Particle(new Vector3(0, 0, 0));
    const above = new Particle(new Vector3(0, 0.05, 0));

    world.addParticle(low, "a");
    world.addParticle(above, "b");

    for (let i = 0; i < 10; i++) {
      world.step(DELTA_TIME);
      // The floor is solved last, so contact can never push a particle under it.
      expect(low.position.y).toBeGreaterThanOrEqual(0);
      expect(above.position.y).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("a particle caught inside a jelly", () => {
  /**
   * Pair repulsion cannot free a particle that is already inside: the
   * surrounding lattice pushes it from every side at once and the pushes
   * cancel. The body test is what gets it out.
   */
  it("should push an intruder back out of the body", () => {
    const { world, lattice } = createDemoSimulation("standard", 1);

    for (let i = 0; i < 60; i++) world.step(DELTA_TIME);

    const center = PhysicsDiagnostics.calculateCenterOfMass(lattice.getParticles());
    const intruder = new Particle(new Vector3(center.x, center.y, center.z));

    world.addParticle(intruder, "intruder");

    const depthOf = () => Math.hypot(
      intruder.position.x - center.x,
      intruder.position.z - center.z,
    );

    expect(depthOf()).toBeCloseTo(0, 6);

    for (let i = 0; i < 180; i++) world.step(DELTA_TIME);

    // Out past the jelly's own half width, so it is no longer inside.
    expect(depthOf()).toBeGreaterThan(0.5);

    for (const particle of world.getParticles()) {
      expect(Number.isFinite(particle.position.x)).toBe(true);
      expect(particle.position.y).toBeGreaterThanOrEqual(0);
    }
  }, 15000);

  it("should leave a particle outside the jelly alone", () => {
    const { world, lattice } = createDemoSimulation("standard", 1);

    for (let i = 0; i < 60; i++) world.step(DELTA_TIME);

    const center = PhysicsDiagnostics.calculateCenterOfMass(lattice.getParticles());
    // Clear of the jelly but still inside the arena walls.
    const outsider = new Particle(new Vector3(center.x, center.y, center.z + 1.5));
    const startZ = outsider.position.z;

    world.addParticle(outsider, "outsider");

    for (let i = 0; i < 60; i++) world.step(DELTA_TIME);

    // Only gravity and the floor act on it.
    expect(outsider.position.z).toBeCloseTo(startZ, 9);
  }, 15000);
});

describe("collision and a single jelly", () => {
  it("should not change a single jelly's drop at all", () => {
    const withCollision = createDemoSimulation("standard", 1);
    const without = createDemoSimulation("standard", 1);

    without.world.bodyCollisionEnabled = false;

    for (let i = 0; i < 60 * 10; i++) {
      withCollision.world.step(DELTA_TIME);
      without.world.step(DELTA_TIME);
    }

    const a = PhysicsDiagnostics.calculateCenterOfMass(withCollision.lattice.getParticles());
    const b = PhysicsDiagnostics.calculateCenterOfMass(without.lattice.getParticles());

    // A single body has nothing to collide with, so the paths must be identical.
    expect(a.x).toBe(b.x);
    expect(a.y).toBe(b.y);
    expect(a.z).toBe(b.z);
  }, 15000);
});

describe("two jellies in contact", () => {
  it("should not let one jelly pass through the other", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);
    const [pushed, resting] = bodies;

    // This file is about contact alone; bonding has its own tests.
    world.bodyBondingEnabled = false;
    const startX = PhysicsDiagnostics.calculateCenterOfMass(
      resting.lattice.getParticles(),
    ).x;

    // Drive the right jelly left, into the other one.
    for (const particle of pushed.lattice.getParticles()) {
      particle.velocity.set(-4, 0, 0);
    }

    for (let i = 0; i < 60 * 3; i++) {
      world.step(DELTA_TIME);
    }

    const pushedCenter = PhysicsDiagnostics.calculateCenterOfMass(
      pushed.lattice.getParticles(),
    );
    const restingCenter = PhysicsDiagnostics.calculateCenterOfMass(
      resting.lattice.getParticles(),
    );

    // The struck jelly was moved along, and the order of the two is unchanged.
    expect(restingCenter.x).toBeLessThan(startX - 0.05);
    expect(pushedCenter.x).toBeGreaterThan(restingCenter.x);

    for (const body of bodies) {
      for (const particle of body.lattice.getParticles()) {
        expect(Number.isFinite(particle.position.x)).toBe(true);
        expect(Number.isFinite(particle.position.y)).toBe(true);
      }
    }
  }, 15000);

  it("should pass through when collision is off", () => {
    const hit = createDemoSimulation("standard", 2);
    // The same scene with nothing thrown at the resting jelly.
    const control = createDemoSimulation("standard", 2);

    hit.world.bodyCollisionEnabled = false;
    control.world.bodyCollisionEnabled = false;
    hit.world.bodyBondingEnabled = false;
    control.world.bodyBondingEnabled = false;

    for (const particle of hit.bodies[0].lattice.getParticles()) {
      particle.velocity.set(-4, 0, 0);
    }

    for (let i = 0; i < 60 * 3; i++) {
      hit.world.step(DELTA_TIME);
      control.world.step(DELTA_TIME);
    }

    const restingCenter = PhysicsDiagnostics.calculateCenterOfMass(
      hit.bodies[1].lattice.getParticles(),
    );
    const untouched = PhysicsDiagnostics.calculateCenterOfMass(
      control.bodies[1].lattice.getParticles(),
    );

    // With collision off the thrown jelly leaves no trace at all: the resting
    // jelly follows exactly the path it takes when nothing is thrown.
    expect(restingCenter.x).toBe(untouched.x);
    expect(restingCenter.y).toBe(untouched.y);

    // And it was overtaken, because nothing stopped the thrown jelly.
    const pushedCenter = PhysicsDiagnostics.calculateCenterOfMass(
      hit.bodies[0].lattice.getParticles(),
    );
    expect(pushedCenter.x).toBeLessThan(restingCenter.x);
  }, 15000);

  it("should keep the rotation a contact produced instead of correcting it away", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);
    const [pushed, resting] = bodies;

    world.floorCollisionEnabled = false;
    world.bodyBondingEnabled = false;

    // An off-centre hit along z gives the struck jelly a real Y-axis torque.
    for (const particle of pushed.lattice.getParticles()) {
      particle.velocity.set(-4, 0, 0);
      particle.position.z += 0.6;
      particle.predictedPosition.z += 0.6;
    }

    let contactSeen = false;
    let maxAngularY = 0;

    for (let i = 0; i < 60 * 3; i++) {
      world.step(DELTA_TIME);
      if (world.bodyContactActive) contactSeen = true;
      maxAngularY = Math.max(
        maxAngularY,
        Math.abs(
          PhysicsDiagnostics.calculateAngularMomentum(resting.lattice.getParticles()).y,
        ),
      );
    }

    expect(contactSeen).toBe(true);
    // Without skipping the correction on contact this stays at zero.
    expect(maxAngularY).toBeGreaterThan(1e-3);
  }, 15000);
});

describe("a reach of its own per body", () => {
  it("should fall back to the shared radius until one is set", () => {
    const world = createWorld();

    expect(world.bodyCollisionRadiusOf("a")).toBe(RADIUS);

    world.setBodyCollisionRadius("a", 0.3);

    expect(world.bodyCollisionRadiusOf("a")).toBe(0.3);
    expect(world.bodyCollisionRadiusOf("b")).toBe(RADIUS);
  });

  it("should reject a radius that is not positive", () => {
    const world = createWorld();

    expect(() => world.setBodyCollisionRadius("a", 0)).toThrow("Body collision radius");
    expect(() => world.setBodyCollisionRadius("a", -1)).toThrow("Body collision radius");
    expect(() => world.setBodyCollisionRadius("a", NaN)).toThrow("Body collision radius");
  });

  it("should hold two bodies apart by the sum of their own radii", () => {
    const world = createWorld();
    const left = new Particle(new Vector3(-0.05, 1, 0));
    const right = new Particle(new Vector3(0.05, 1, 0));

    world.addParticle(left, "a");
    world.addParticle(right, "b");
    // A grown jelly spreads its particles out, so it has to hold others off
    // further or they slip between them.
    world.setBodyCollisionRadius("a", 0.4);
    world.step(DELTA_TIME);

    expect(distanceBetween(left, right)).toBeCloseTo(0.4 + RADIUS, 9);
  });

  it("should find a contact the shared radius would have missed", () => {
    const world = createWorld();
    const left = new Particle(new Vector3(-0.25, 1, 0));
    const right = new Particle(new Vector3(0.25, 1, 0));

    world.addParticle(left, "a");
    world.addParticle(right, "b");
    world.step(DELTA_TIME);

    // Half a unit apart is well clear of two 0.1 radii.
    expect(world.bodyContactActive).toBe(false);

    world.setBodyCollisionRadius("a", 0.45);
    world.step(DELTA_TIME);

    expect(world.bodyContactActive).toBe(true);
  });
});
