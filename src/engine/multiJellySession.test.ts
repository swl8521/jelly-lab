import { describe, expect, it } from "vitest";
import { SimulationSession } from "./SimulationSession";
import { PhysicsDiagnostics } from "../physics/diagnostics/PhysicsDiagnostics";
import { MAX_DEMO_JELLY_COUNT } from "../physics/createDemoSimulation";
import { Vector3 } from "../physics/math/Vector3";

describe("SimulationSession with several jellies", () => {
  it("should start with one jelly", () => {
    const session = new SimulationSession();

    expect(session.jellyCount).toBe(1);
    expect(session.simulation.bodies).toHaveLength(1);
    expect(session.describeRun().jellyCount).toBe(1);
  });

  it("should rebuild the world when the jelly count changes", () => {
    const session = new SimulationSession();
    const before = session.simulation;

    session.setJellyCount(2);

    expect(session.simulation).not.toBe(before);
    expect(session.simulation.bodies).toHaveLength(2);
    expect(session.simulation.world.particleCount).toBe(128);
    expect(session.describeRun().jellyCount).toBe(2);
  });

  it("should keep the jelly count across a reset and a preset change", () => {
    const session = new SimulationSession();

    session.setJellyCount(2);
    session.reset();

    expect(session.simulation.bodies).toHaveLength(2);

    session.reset("firm");

    expect(session.jellyCount).toBe(2);
    expect(session.simulation.bodies).toHaveLength(2);
    expect(session.preset).toBe("firm");
  });

  it("should keep the jelly count when the user sets compliance by hand", () => {
    const session = new SimulationSession();

    session.setJellyCount(2);
    session.setMaterial({ structural: 0.002, shear: 0.004, bending: 0.02, volume: 0 });

    expect(session.simulation.bodies).toHaveLength(2);
    expect(session.describeRun().jellyCount).toBe(2);
    expect(session.describeRun().preset).toBe("custom");
  });

  it("should reject a count outside the supported range", () => {
    const session = new SimulationSession();

    expect(() => session.setJellyCount(0)).toThrow("Jelly count");
    expect(() => session.setJellyCount(MAX_DEMO_JELLY_COUNT + 1)).toThrow("Jelly count");
    expect(session.jellyCount).toBe(1);
  });

  it("should add a jelly without disturbing the ones already there", () => {
    const session = new SimulationSession();

    for (let i = 0; i < 120; i++) session.advance(1 / 60);

    const existing = session.simulation.bodies[0].lattice.getParticles();
    const before = existing.map((particle) => ({ ...particle.position }));

    expect(session.addJelly()).toBe(true);
    expect(session.jellyCount).toBe(2);
    expect(session.simulation.bodies).toHaveLength(2);

    // The point of adding rather than restarting: nothing already in the
    // scene moves.
    existing.forEach((particle, i) => {
      expect(particle.position.x).toBe(before[i].x);
      expect(particle.position.y).toBe(before[i].y);
      expect(particle.position.z).toBe(before[i].z);
    });

    expect(session.describeRun().jellyCount).toBe(2);
  }, 15000);

  it("should stop adding once the scene is full", () => {
    const session = new SimulationSession();

    while (session.jellyCount < MAX_DEMO_JELLY_COUNT) {
      expect(session.addJelly()).toBe(true);
    }

    expect(session.addJelly()).toBe(false);
    expect(session.jellyCount).toBe(MAX_DEMO_JELLY_COUNT);
  });

  it("makes a place past the lab's own, for a room that holds more", () => {
    const session = new SimulationSession();

    while (session.jellyCount < MAX_DEMO_JELLY_COUNT) session.addJelly();
    expect(session.addJelly()).toBe(false);

    // A viewer watching a shared room needs one body per jelly in the room,
    // and the room holds more than the lab has starting places for. Every
    // position is overwritten from the room, so where this one is made does
    // not matter - that it exists does.
    const extra = session.addJellyAt(new Vector3(0, 3, 0));

    expect(extra).not.toBeNull();
    expect(session.jellyCount).toBe(MAX_DEMO_JELLY_COUNT + 1);
    expect(session.simulation.bodies).toHaveLength(MAX_DEMO_JELLY_COUNT + 1);
    expect(session.simulation.world.getBodyParticles(extra!.bodyId)).toHaveLength(64);
  });

  it("should remove one jelly and leave the others", () => {
    const session = new SimulationSession();

    session.addJelly();
    session.addJelly();

    const kept = session.simulation.bodies[2].bodyId;
    const removed = session.simulation.bodies[1].bodyId;
    const world = session.simulation.world;

    expect(session.removeJelly(1)).toBe(true);

    expect(session.jellyCount).toBe(2);
    expect(world.getBodyParticles(removed)).toHaveLength(0);
    expect(world.getBodyParticles(kept)).toHaveLength(64);
    expect(world.particleCount).toBe(128);
    // Its constraints went with it.
    expect(world.constraintCount).toBe(726 * 2);
  });

  it("should let the scene be emptied and filled again", () => {
    const session = new SimulationSession();

    // There is an add button, so nothing has to be kept back.
    expect(session.removeJelly(0)).toBe(true);
    expect(session.jellyCount).toBe(0);
    expect(session.simulation.world.particleCount).toBe(0);
    expect(session.removeJelly(0)).toBe(false);

    expect(session.addJelly()).toBe(true);
    expect(session.jellyCount).toBe(1);
    expect(session.simulation.world.particleCount).toBe(64);
  });

  it("should stay empty across a restart", () => {
    const session = new SimulationSession();

    session.removeJelly(0);
    session.reset("firm");

    // A preset change rebuilds the scene; an empty one stays empty.
    expect(session.jellyCount).toBe(0);
    expect(session.simulation.bodies).toEqual([]);
    expect(session.simulation.world.particleCount).toBe(0);
    expect(session.preset).toBe("firm");
  });

  it("should reuse the place a removed jelly left", () => {
    const session = new SimulationSession();

    session.addJelly();
    session.addJelly();

    const freed = session.simulation.bodies[1].bodyId;
    session.removeJelly(1);
    session.addJelly();

    const ids = session.simulation.bodies.map((body) => body.bodyId);

    expect(ids).toContain(freed);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("should keep clay flowing through a jelly added later", () => {
    const session = new SimulationSession();

    session.setShapeRelaxationEnabled(true);
    session.addJelly();

    const link = session.simulation.bodies[1].constraints.structural[0];
    const original = link.restLength;

    for (let i = 0; i < 300; i++) session.advance(1 / 60);

    // The new jelly joined the relaxation links, so it forgets its shape too.
    expect(link.restLength).not.toBeCloseTo(original, 6);
  }, 15000);

  it("should spin each jelly about its own center, not the scene's", () => {
    const session = new SimulationSession();

    session.setJellyCount(2);
    expect(session.startExperiment("spin")).toBe(true);

    for (const body of session.simulation.bodies) {
      const particles = body.lattice.getParticles();
      const mass = particles.length;

      // Spinning about the whole scene's center of mass would throw each jelly
      // sideways instead of rotating it in place.
      const linear = PhysicsDiagnostics.calculateLinearMomentum(particles);
      expect(Math.hypot(linear.x, linear.z) / mass).toBeCloseTo(0, 10);

      expect(
        Math.abs(PhysicsDiagnostics.calculateAngularMomentum(particles).y),
      ).toBeGreaterThan(0);
    }
  });

  it("should push every jelly in the same direction", () => {
    const session = new SimulationSession();

    session.setJellyCount(2);
    session.startExperiment("push");

    for (const body of session.simulation.bodies) {
      for (const particle of body.lattice.getParticles()) {
        expect(particle.velocity.x).toBeCloseTo(-1.5);
        expect(particle.velocity.y).toBeCloseTo(0);
        expect(particle.velocity.z).toBeCloseTo(0);
      }
    }
  });
});
