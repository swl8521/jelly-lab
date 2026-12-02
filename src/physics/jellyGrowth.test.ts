import { describe, expect, it } from "vitest";
import { createDemoSimulation, DEMO_BODY_COLLISION_RADIUS } from "./createDemoSimulation";
import { JellyGrowth, MAX_JELLY_SCALE, scaleRest } from "./JellyGrowth";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";

const DELTA_TIME = 1 / 60;

function extentOf(positions: readonly { x: number }[]): number {
  const xs = positions.map((p) => p.x);
  return Math.max(...xs) - Math.min(...xs);
}

describe("stretching the rest shape", () => {
  it("scales lengths by the factor and volumes by its cube", () => {
    const { bodies } = createDemoSimulation("standard", 1);
    const body = bodies[0];

    const link = body.constraints.structural[0];
    const tet = body.constraints.volume[0];
    const length = link.restLength;
    const volume = tet.restVolume;

    scaleRest(body, 2);

    expect(link.restLength).toBeCloseTo(length * 2, 12);
    expect(tet.restVolume).toBeCloseTo(volume * 8, 12);
  });

  it("leaves everything alone at a factor of one", () => {
    const { bodies } = createDemoSimulation("standard", 1);
    const link = bodies[0].constraints.structural[0];
    const length = link.restLength;

    scaleRest(bodies[0], 1);

    expect(link.restLength).toBe(length);
  });

  it("rejects a factor that is not positive", () => {
    const { bodies } = createDemoSimulation("standard", 1);

    expect(() => scaleRest(bodies[0], 0)).toThrow("Scale factor");
    expect(() => scaleRest(bodies[0], -1)).toThrow("Scale factor");
  });
});

describe("growing a jelly", () => {
  function grown(volumeFraction: number, seconds: number) {
    const sim = createDemoSimulation("standard", 1);
    const growth = new JellyGrowth();

    growth.add(sim.bodyId, sim.bodies[0]);
    for (let i = 0; i < 60 * 2; i++) sim.world.step(DELTA_TIME);

    const before = extentOf(sim.lattice.getParticles().map((p) => p.position));
    growth.addVolume(sim.bodyId, volumeFraction);

    for (let i = 0; i < 60 * seconds; i++) {
      growth.advance(sim.world, DELTA_TIME, DEMO_BODY_COLLISION_RADIUS);
      sim.world.step(DELTA_TIME);
    }

    return { sim, growth, before };
  }

  it("rejects settings that describe nothing", () => {
    expect(() => new JellyGrowth(0)).toThrow("Grow rate");
    expect(() => new JellyGrowth(1, 0.5)).toThrow("Max scale");
  });

  it("makes the jelly wider and keeps it sound", () => {
    const { sim, before } = grown(1, 3);

    const after = extentOf(sim.lattice.getParticles().map((p) => p.position));
    expect(after).toBeGreaterThan(before * 1.15);

    const snapshot = PhysicsDiagnostics.capture(
      sim.world.getParticles(), sim.world.getConstraints(),
    );
    // Stretching the rest shape too fast turns tetrahedra inside out.
    expect(snapshot.invertedTetrahedronCount).toBe(0);
    for (const particle of sim.world.getParticles()) {
      expect(Number.isFinite(particle.position.x)).toBe(true);
    }
  }, 20000);

  it("takes its time rather than jumping", () => {
    const sim = createDemoSimulation("standard", 1);
    const growth = new JellyGrowth();
    growth.add(sim.bodyId, sim.bodies[0]);

    growth.addVolume(sim.bodyId, 1);
    growth.advance(sim.world, DELTA_TIME, DEMO_BODY_COLLISION_RADIUS);

    const partial = growth.scaleOf(sim.bodyId);
    expect(partial).toBeGreaterThan(1);
    expect(partial).toBeLessThan(Math.cbrt(2));

    for (let i = 0; i < 120; i++) {
      growth.advance(sim.world, DELTA_TIME, DEMO_BODY_COLLISION_RADIUS);
    }
    expect(growth.scaleOf(sim.bodyId)).toBeCloseTo(Math.cbrt(2), 6);
  });

  it("widens the body's reach as it grows", () => {
    const { sim, growth } = grown(1, 2);

    // Particles are the only colliders, so a jelly that spreads them out has
    // to hold others off further or they slip between.
    expect(sim.world.bodyCollisionRadiusOf(sim.bodyId))
      .toBeCloseTo(DEMO_BODY_COLLISION_RADIUS * growth.scaleOf(sim.bodyId), 9);
  }, 20000);

  it("stops at the limit however much it is fed", () => {
    const sim = createDemoSimulation("standard", 1);
    const growth = new JellyGrowth();
    growth.add(sim.bodyId, sim.bodies[0]);

    for (let i = 0; i < 100; i++) growth.addVolume(sim.bodyId, 1);
    for (let i = 0; i < 600; i++) {
      growth.advance(sim.world, DELTA_TIME, DEMO_BODY_COLLISION_RADIUS);
    }

    expect(growth.scaleOf(sim.bodyId)).toBeCloseTo(MAX_JELLY_SCALE, 6);
    expect(growth.isFull(sim.bodyId)).toBe(true);
    expect(growth.addVolume(sim.bodyId, 1)).toBe(false);
  });

  it("wakes a settled jelly so it can actually grow", () => {
    const sim = createDemoSimulation("standard", 1);
    const growth = new JellyGrowth();
    growth.add(sim.bodyId, sim.bodies[0]);

    for (let i = 0; i < 60 * 8; i++) sim.world.step(DELTA_TIME);
    expect(sim.world.isBodySleeping(sim.bodyId)).toBe(true);

    growth.addVolume(sim.bodyId, 1);
    growth.advance(sim.world, DELTA_TIME, DEMO_BODY_COLLISION_RADIUS);

    expect(sim.world.isBodySleeping(sim.bodyId)).toBe(false);
  }, 20000);

  it("counts the morsels and says how many make it full", () => {
    const sim = createDemoSimulation("standard", 1);
    const growth = new JellyGrowth();
    growth.add(sim.bodyId, sim.bodies[0]);

    expect(growth.fedCountOf(sim.bodyId)).toBe(0);
    // Each morsel adds a twelfth of the volume and the limit is eight times.
    expect(growth.piecesToFull(0.12)).toBe(19);
    // One that doubles the volume gets there in three.
    expect(growth.piecesToFull(1)).toBe(3);
    expect(() => growth.piecesToFull(0)).toThrow("Volume fraction");
    expect(growth.limit).toBe(MAX_JELLY_SCALE);

    for (let i = 0; i < 19; i++) growth.addVolume(sim.bodyId, 0.12);

    expect(growth.fedCountOf(sim.bodyId)).toBe(19);
    expect(growth.isFull(sim.bodyId)).toBe(true);
    // A refused bite is not a bite.
    growth.addVolume(sim.bodyId, 0.12);
    expect(growth.fedCountOf(sim.bodyId)).toBe(19);
  });

  it("ignores a jelly it was never given", () => {
    const growth = new JellyGrowth();

    expect(growth.addVolume("nobody", 1)).toBe(false);
    expect(growth.scaleOf("nobody")).toBe(1);
    expect(growth.fedCountOf("nobody")).toBe(0);
  });
});
