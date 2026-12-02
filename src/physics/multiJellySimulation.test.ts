import { describe, expect, it } from "vitest";
import {
  createDemoSimulation, demoBodyId, DEMO_BODY_ID, DEMO_JELLY_CENTERS, MAX_DEMO_JELLY_COUNT,
} from "./createDemoSimulation";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";

const DELTA_TIME = 1 / 60;

describe("demo simulation with several jellies", () => {
  it("should create one body per jelly", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);

    expect(bodies).toHaveLength(2);
    expect(world.bodyCount).toBe(2);
    expect(world.getBodyIds()).toEqual([DEMO_BODY_ID, demoBodyId(1)]);
    expect(world.particleCount).toBe(128);

    for (const body of bodies) {
      expect(world.getBodyParticles(body.bodyId)).toHaveLength(64);
    }
  });

  it("should keep the first jelly's position and id unchanged", () => {
    const single = createDemoSimulation("standard", 1);
    const pair = createDemoSimulation("standard", 2);

    expect(pair.bodyId).toBe(single.bodyId);
    expect(pair.lattice.getParticles()[0].position).toEqual(
      single.lattice.getParticles()[0].position,
    );
    // The aliases point at the first jelly, for single-jelly callers.
    expect(pair.lattice).toBe(pair.bodies[0].lattice);
    expect(pair.constraints).toBe(pair.bodies[0].constraints);
  });

  it("should start the jellies far enough apart to not overlap", () => {
    const { bodies } = createDemoSimulation("standard", 2);
    const [first, second] = bodies.map((body) =>
      PhysicsDiagnostics.calculateCenterOfMass(body.lattice.getParticles()),
    );
    const distance = Math.hypot(first.x - second.x, first.y - second.y, first.z - second.z);

    // Each jelly is one unit wide, so a gap needs more than that between centers.
    expect(distance).toBeGreaterThan(1.2);
  });

  it("should scale the constraint count with the jelly count", () => {
    const single = createDemoSimulation("standard", 1);
    const pair = createDemoSimulation("standard", 2);

    expect(pair.world.constraintCount).toBe(single.world.constraintCount * 2);
  });

  it("should reject a count outside the supported range", () => {
    expect(() => createDemoSimulation("standard", 0)).toThrow("Jelly count");
    expect(() => createDemoSimulation("standard", MAX_DEMO_JELLY_COUNT + 1)).toThrow("Jelly count");
    expect(() => createDemoSimulation("standard", 1.5)).toThrow("Jelly count");
  });

  it("should expose a center for every supported jelly", () => {
    expect(DEMO_JELLY_CENTERS).toHaveLength(MAX_DEMO_JELLY_COUNT);
  });

  it("should not change the first jelly's motion by adding a second one", () => {
    const single = createDemoSimulation("standard", 1);
    const pair = createDemoSimulation("standard", 2);

    for (let i = 0; i < 60 * 30; i++) {
      single.world.step(DELTA_TIME);
      pair.world.step(DELTA_TIME);
    }

    const alone = PhysicsDiagnostics.calculateCenterOfMass(single.lattice.getParticles());
    const together = PhysicsDiagnostics.calculateCenterOfMass(
      pair.bodies[0].lattice.getParticles(),
    );

    // The landing slide along x is pre-existing single-jelly behaviour; what
    // matters is that the second jelly does not alter it at all.
    expect(together.x).toBeCloseTo(alone.x, 12);
    expect(together.y).toBeCloseTo(alone.y, 12);
    expect(together.z).toBeCloseTo(alone.z, 12);
  }, 15000);

  it("should keep both jellies apart and finite through a whole drop", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);
    const gapOf = () => {
      const [first, second] = bodies.map((body) =>
        PhysicsDiagnostics.calculateCenterOfMass(body.lattice.getParticles()),
      );
      return Math.hypot(first.x - second.x, first.y - second.y, first.z - second.z);
    };
    const initialGap = gapOf();

    for (let i = 0; i < 60 * 30; i++) {
      world.step(DELTA_TIME);
      // Nothing pushes them together, so they must never come within a jelly width.
      expect(gapOf()).toBeGreaterThan(1.2);
    }

    for (const body of bodies) {
      const center = PhysicsDiagnostics.calculateCenterOfMass(body.lattice.getParticles());
      expect(Number.isFinite(center.x) && Number.isFinite(center.y)).toBe(true);
      expect(center.y).toBeGreaterThan(0);
    }

    expect(gapOf()).toBeCloseTo(initialGap, 1);
  }, 15000);
});

describe("per-body correction switch", () => {
  it("should correct the other body while one body is excluded", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);
    const [grabbed, free] = bodies;

    world.setBodyCorrectionEnabled(grabbed.bodyId, false);

    expect(world.isBodyCorrectionEnabled(grabbed.bodyId)).toBe(false);
    expect(world.isBodyCorrectionEnabled(free.bodyId)).toBe(true);
    // Diagnostics must not claim a fully corrected world.
    expect(world.correctionActiveForAllBodies).toBe(false);

    const target = PhysicsDiagnostics.calculateAngularMomentum(
      free.lattice.getParticles(),
    ).y;

    for (let i = 0; i < 30; i++) {
      world.step(DELTA_TIME);
    }

    expect(
      PhysicsDiagnostics.calculateAngularMomentum(free.lattice.getParticles()).y,
    ).toBeCloseTo(target, 6);

    world.setBodyCorrectionEnabled(grabbed.bodyId, true);

    expect(world.correctionActiveForAllBodies).toBe(true);
  });

  it("should report no full correction while the master switch is off", () => {
    const { world } = createDemoSimulation("standard", 2);

    world.angularMomentumCorrectionEnabled = false;

    expect(world.correctionActiveForAllBodies).toBe(false);
  });
});
