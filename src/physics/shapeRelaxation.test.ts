import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import {
  DEMO_BODY_COLLISION_RADIUS, DEMO_JELLY_CENTERS, DEMO_JELLY_VOLUME,
  createDemoSimulation,
} from "./createDemoSimulation";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";

/**
 * How far along x the second demo jelly is moved to be just barely against
 * the first: their nearest particles a hair inside the reach of contact, so
 * the pair bonds without the pop that resolving a deep overlap would give.
 *
 * Worked out from the body rather than written down. It came to 1.21 while a
 * jelly was a cube - the two centres start 2.4 apart, and contact holds the
 * surfaces half a width plus the contact diameter apart - and a jelly's
 * surface has moved in since: the lattice is pulled towards the ball it fits
 * inside, so the front of it is nearer the middle than half a width.
 */
const BARELY_TOUCHING = (() => {
  const { bodies } = createDemoSimulation("standard", 1);
  const particles = bodies[0].lattice.getParticles();
  const middle = particles.reduce((all, one) => all + one.position.x, 0) / particles.length;
  const front = Math.max(...particles.map((one) => one.position.x)) - middle;
  const apart = DEMO_JELLY_CENTERS[0].x - DEMO_JELLY_CENTERS[1].x;

  return apart - (2 * front + 2 * DEMO_BODY_COLLISION_RADIUS - 0.01);
})();


const DELTA_TIME = 1 / 60;

function extent(world: PhysicsWorld) {
  const particles = world.getParticles();
  const xs = particles.map((p) => p.position.x);
  const ys = particles.map((p) => p.position.y);
  const zs = particles.map((p) => p.position.z);

  return {
    x: Math.max(...xs) - Math.min(...xs),
    y: Math.max(...ys) - Math.min(...ys),
    z: Math.max(...zs) - Math.min(...zs),
  };
}

/** Two jellies parked against each other, so they bond into one lump. */
function createMergedPair(relaxing: boolean) {
  const sim = createDemoSimulation("standard", 2);

  sim.world.shapeRelaxationEnabled = relaxing;

  for (const particle of sim.bodies[1].lattice.getParticles()) {
    particle.position.x += BARELY_TOUCHING;
    particle.predictedPosition.x += BARELY_TOUCHING;
  }

  return sim;
}

describe("shape relaxation settings", () => {
  it("should be off by default, so a jelly stays elastic", () => {
    const world = new PhysicsWorld();

    expect(world.shapeRelaxationEnabled).toBe(false);
    expect(world.shapeRelaxationRate).toBeGreaterThan(0);
  });

  it("should reject a negative rate", () => {
    const world = new PhysicsWorld();

    expect(() => { world.shapeRelaxationRate = -1; }).toThrow("Shape relaxation rate");
    expect(() => { world.shapeRelaxationRate = NaN; }).toThrow("Shape relaxation rate");
  });

  it("should do nothing at all while it is off", () => {
    const relaxing = createDemoSimulation("standard", 1);
    const elastic = createDemoSimulation("standard", 1);

    relaxing.world.shapeRelaxationEnabled = false;

    for (let i = 0; i < 300; i++) {
      relaxing.world.step(DELTA_TIME);
      elastic.world.step(DELTA_TIME);
    }

    const a = PhysicsDiagnostics.calculateCenterOfMass(relaxing.lattice.getParticles());
    const b = PhysicsDiagnostics.calculateCenterOfMass(elastic.lattice.getParticles());

    expect(a.x).toBe(b.x);
    expect(a.y).toBe(b.y);
  }, 15000);
});

describe("clay behaviour", () => {
  it("should let the shape forget what it was built as", () => {
    const sim = createDemoSimulation("standard", 1);
    const link = sim.constraints.structural[0];
    const original = link.restLength;

    sim.world.shapeRelaxationEnabled = true;

    for (let i = 0; i < 300; i++) sim.world.step(DELTA_TIME);

    // An elastic jelly keeps its rest lengths and springs back; clay does not.
    expect(link.restLength).not.toBeCloseTo(original, 6);
  }, 15000);

  it("should keep its rest lengths while elastic", () => {
    const sim = createDemoSimulation("standard", 1);
    const link = sim.constraints.structural[0];
    const original = link.restLength;

    for (let i = 0; i < 300; i++) sim.world.step(DELTA_TIME);

    expect(link.restLength).toBe(original);
  }, 15000);

  it("should round a merged pair out of its two-block shape", () => {
    const elastic = createMergedPair(false);
    const clay = createMergedPair(true);

    for (let i = 0; i < 60 * 20; i++) {
      elastic.world.step(DELTA_TIME);
      clay.world.step(DELTA_TIME);
    }

    const elasticExtent = extent(elastic.world);
    const clayExtent = extent(clay.world);

    // Two jellies side by side are getting on for twice as long as they are
    // deep - not quite twice, since a rounded body is shorter across than
    // the cube was. Flowing together pulls that ratio down toward one lump.
    const elasticRatio = elasticExtent.x / elasticExtent.z;
    const clayRatio = clayExtent.x / clayExtent.z;

    expect(elasticRatio).toBeGreaterThan(1.85);
    expect(clayRatio).toBeLessThan(1.75);
    // As a share of the elastic depth rather than a fixed 0.2 of a unit: the
    // rounded body is narrower to start with, so the same flow moves less of
    // it. It measures about a tenth deeper.
    expect(clayExtent.z).toBeGreaterThan(elasticExtent.z * 1.1);
  }, 60000);

  it("should hold its volume and stay sound while flowing", () => {
    const clay = createMergedPair(true);

    for (let i = 0; i < 60 * 20; i++) {
      clay.world.step(DELTA_TIME);

      if (i % 120 === 0) {
        const snapshot = PhysicsDiagnostics.capture(
          clay.world.getParticles(), clay.world.getConstraints(),
        );
        expect(snapshot.invertedTetrahedronCount).toBe(0);
      }
    }

    const snapshot = PhysicsDiagnostics.capture(
      clay.world.getParticles(), clay.world.getConstraints(),
    );

    // Rest volumes never creep, which is what stops the smoothing from
    // collapsing the lump. A few percent of give is the solver's.
    expect(snapshot.totalCurrentSignedVolume).toBeGreaterThan(2 * DEMO_JELLY_VOLUME - 0.1);
    expect(snapshot.totalCurrentSignedVolume).toBeLessThan(2 * DEMO_JELLY_VOLUME + 0.05);
    expect(snapshot.invertedTetrahedronCount).toBe(0);

    for (const particle of clay.world.getParticles()) {
      expect(Number.isFinite(particle.position.x)).toBe(true);
      expect(Number.isFinite(particle.position.y)).toBe(true);
      expect(particle.position.y).toBeGreaterThanOrEqual(0);
    }
  }, 60000);
});
