import { describe, expect, it } from "vitest";
import { SimulationSession } from "./SimulationSession";
import { PhysicsDiagnostics } from "../physics/diagnostics/PhysicsDiagnostics";
import { MAX_DEMO_JELLY_COUNT } from "../physics/createDemoSimulation";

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
