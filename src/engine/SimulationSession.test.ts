import { describe, expect, it, vi } from "vitest";
import { SimulationSession } from "./SimulationSession";
import { GrabConstraint } from "../physics/constraints/GrabConstraint";
import { JELLY_ROUNDNESS, createDemoSimulation } from "../physics/createDemoSimulation";
import { towardsBall } from "../physics/ParticleLattice";
import { PhysicsDiagnostics } from "../physics/diagnostics/PhysicsDiagnostics";
import { RECORD_FORMAT_VERSION } from "../physics/diagnostics/RunMetadata";
import { complianceLimits, materialOf } from "../physics/materialPresets";

/**
 * Where the lowest corner of a resting jelly is, three units up.
 *
 * Not 2.5: a jelly's corners are pulled in towards the ball its lattice
 * fits inside, so the corner sits above the face it used to be level with.
 */
const CORNER_Y = 3 + towardsBall(-0.5, -0.5, -0.5, JELLY_ROUNDNESS).y;

describe("Simulation session", () => {
  it.each(["push", "spin"] as const)("restarts %s experiments from identical positions and velocities", (kind) => {
    const session = new SimulationSession();
    session.reset("soft");
    session.setPlaybackSpeed(0.25);
    session.setFrictionEnabled(false);
    expect(session.startExperiment(kind)).toBe(true);
    const initial = session.simulation.lattice.getParticles().map((item) => ({
      position: item.position.clone(), velocity: item.velocity.clone(),
    }));
    const snapshot = PhysicsDiagnostics.capture(session.simulation.world.getParticles(), session.simulation.world.getConstraints());
    if (kind === "push") {
      expect(snapshot.linearMomentum.x).toBeCloseTo(-96, 10);
      expect(snapshot.angularMomentum.length()).toBeLessThan(1e-9);
    } else {
      expect(snapshot.linearMomentum.length()).toBeLessThan(1e-9);
      // Spun at two radians a second about its own middle, so what it
      // carries is twice its moment of inertia about that axis. Worked out
      // from the particles rather than written down: the body is a rounded
      // solid now, and its inertia is not the cube's 320/9.
      const particles = session.simulation.lattice.getParticles();
      const middle = PhysicsDiagnostics.calculateCenterOfMass(particles);
      const massOf = (item: { inverseMass: number }) => (
        item.inverseMass === 0 ? 0 : 1 / item.inverseMass
      );
      const inertia = particles.reduce((all, item) => all + massOf(item) * (
        (item.position.x - middle.x) ** 2 + (item.position.z - middle.z) ** 2
      ), 0);

      expect(inertia).toBeLessThan(320 / 9);
      expect(snapshot.angularMomentum.y).toBeCloseTo(2 * inertia, 10);
    }
    for (let frame = 0; frame < 120; frame++) session.advance(1 / 60);
    expect(session.startExperiment(kind)).toBe(true);
    expect(session.simulation.lattice.getParticles().map((item) => ({ position: item.position, velocity: item.velocity }))).toEqual(initial);
    expect(session.preset).toBe("soft");
    expect(session.playbackSpeed).toBe(0.25);
    expect(session.simulation.world.floorFriction).toBe(0);
    session.setPaused(true);
    expect(session.startExperiment(kind)).toBe(false);
    session.setPaused(false);
    session.setSuspended(true);
    expect(session.startExperiment(kind)).toBe(false);
    expect(session.simulation.lattice.getParticles().map((item) => ({ position: item.position, velocity: item.velocity }))).toEqual(initial);
  });

  for (const kind of ["push", "spin"] as const) {
    it.each(["soft", "standard", "firm"] as const)(`settles a ${kind} drop with the %s preset`, (preset) => {
      const session = new SimulationSession();
      session.reset(preset);
      session.startExperiment(kind);
      const { world, timestep } = session.simulation;
      let allFinite = true;
      let inverted = false;
      let minHeight = Infinity;
      let finalWindowEnergy = 0;
      for (let step = 0; step < 1800; step++) {
        world.step(timestep.fixedDeltaTime);
        for (const particle of world.getParticles()) {
          allFinite &&= Number.isFinite(particle.position.x) && Number.isFinite(particle.position.y)
            && Number.isFinite(particle.position.z) && Number.isFinite(particle.velocity.lengthSquared());
          minHeight = Math.min(minHeight, particle.position.y);
        }
        const volumes = PhysicsDiagnostics.calculateVolumeConstraintErrors(world.getConstraints());
        inverted ||= volumes.invertedTetrahedronCount > 0;
        if (step >= 1500) finalWindowEnergy = Math.max(finalWindowEnergy, PhysicsDiagnostics.calculateKineticEnergy(world.getParticles()));
      }
      expect(allFinite).toBe(true);
      expect(inverted).toBe(false);
      expect(minHeight).toBeGreaterThanOrEqual(0);
      expect(finalWindowEnergy).toBeLessThan(1e-6);
    }, 15000);
  }
  it.each([0.25, 0.5, 1] as const)("plays at %s speed using unchanged fixed physics steps", (speed) => {
    const session = new SimulationSession();
    session.setPlaybackSpeed(speed);
    const dt = session.simulation.timestep.fixedDeltaTime;
    const onStep = vi.fn();
    for (let frame = 0; frame < 24; frame++) session.advance(dt, onStep);
    expect(onStep).toHaveBeenCalledTimes(24 * speed);
    expect(onStep.mock.calls.every(([actualDt]) => actualDt === dt)).toBe(true);
    const reference = createDemoSimulation();
    for (let step = 0; step < 24 * speed; step++) reference.world.step(dt);
    expect(session.simulation.lattice.getParticles().map((item) => item.position))
      .toEqual(reference.lattice.getParticles().map((item) => item.position));
    session.setPaused(true);
    session.reset("soft");
    expect(session.playbackSpeed).toBe(speed);
    expect(session.paused).toBe(true);
  });

  it("advances exactly one step only while paused and visible, regardless of playback speed", () => {
    const session = new SimulationSession();
    const onStep = vi.fn();
    const dt = session.simulation.timestep.fixedDeltaTime;
    expect(session.stepOnce(onStep)).toBe(false);
    session.setPaused(true);
    session.setPlaybackSpeed(0.25);
    const initialY = session.simulation.lattice.getParticle(0, 0, 0).position.y;
    expect(session.stepOnce(onStep)).toBe(true);
    expect(onStep).toHaveBeenCalledExactlyOnceWith(dt);
    expect(session.simulation.lattice.getParticle(0, 0, 0).position.y).toBeCloseTo(initialY - 9.81 * dt * dt, 10);
    session.advance(10, onStep);
    expect(onStep).toHaveBeenCalledTimes(1);
    session.setSuspended(true);
    expect(session.stepOnce(onStep)).toBe(false);
    session.setSuspended(false);
    expect(session.stepOnce(onStep)).toBe(true);
    expect(onStep).toHaveBeenCalledTimes(2);
    expect(session.paused).toBe(true);
  });

  it("discards partial time on speed changes and clamps long real frames before scaling", () => {
    const session = new SimulationSession();
    const dt = session.simulation.timestep.fixedDeltaTime;
    const onStep = vi.fn();
    session.advance(dt * 0.75);
    session.setPlaybackSpeed(0.25);
    session.advance(dt, onStep);
    expect(onStep).not.toHaveBeenCalled();
    session.reset();
    session.advance(10, onStep);
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(() => session.setPlaybackSpeed(2 as never)).toThrow("Unsupported playback speed");
    for (const invalid of [NaN, Infinity, -1]) {
      expect(() => session.advance(invalid)).toThrow("Delta time must be a finite non-negative number");
    }
  });
  it.each([false, true])("suspends hidden-tab physics without changing paused=%s", (paused) => {
    const session = new SimulationSession();
    const dt = session.simulation.timestep.fixedDeltaTime;
    session.advance(dt * 0.75);
    session.setPaused(paused);
    session.setSuspended(true);
    const position = session.simulation.lattice.getParticle(0, 0, 0).position.clone();
    const onStep = vi.fn();
    session.advance(60, onStep);
    expect(onStep).not.toHaveBeenCalled();
    expect(session.simulation.lattice.getParticle(0, 0, 0).position).toEqual(position);
    session.reset("firm");
    expect(session.suspended).toBe(true);
    session.setSuspended(false);
    expect(session.paused).toBe(paused);
    session.advance(dt * 0.5, onStep);
    expect(onStep).not.toHaveBeenCalled();
    session.advance(dt * 0.5, onStep);
    expect(onStep).toHaveBeenCalledTimes(paused ? 0 : 1);
    expect(session.preset).toBe("firm");
  });
  it("freezes position and velocity while paused and discards accumulated partial time", () => {
    const session = new SimulationSession();
    const dt = session.simulation.timestep.fixedDeltaTime;
    session.advance(dt);
    session.advance(dt * 0.75);
    const particle = session.simulation.lattice.getParticle(0, 0, 0);
    const position = particle.position.clone();
    const velocity = particle.velocity.clone();
    session.setPaused(true);
    const onStep = vi.fn();
    session.advance(60, onStep);
    expect(onStep).not.toHaveBeenCalled();
    expect(particle.position).toEqual(position);
    expect(particle.velocity).toEqual(velocity);
    session.setPaused(false);
    session.advance(dt * 0.5, onStep);
    expect(onStep).not.toHaveBeenCalled();
    session.advance(dt * 0.5, onStep);
    expect(onStep).toHaveBeenCalledExactlyOnceWith(dt);
    expect(particle.position.y).toBeLessThan(position.y);
  });

  it("resets the selected material without resuming or retaining grab constraints", () => {
    const session = new SimulationSession();
    session.advance(0.1);
    const oldWorld = session.simulation.world;
    const particle = session.simulation.lattice.getParticle(2, 3, 2);
    oldWorld.addConstraint(new GrabConstraint(particle, particle.position));
    session.setPaused(true);
    session.setFrictionEnabled(false);
    session.reset("soft");
    expect(session.paused).toBe(true);
    expect(session.preset).toBe("soft");
    expect(oldWorld.particleCount).toBe(0);
    expect(oldWorld.constraintCount).toBe(0);
    const { world, lattice, constraints } = session.simulation;
    expect(world.constraintCount).toBe(726);
    expect(world.angularMomentumCorrectionEnabled).toBe(true);
    expect(world.floorFriction).toBe(0);
    expect(constraints.structural[0].compliance).toBe(0.003);
    expect(lattice.getParticle(0, 0, 0).position.y).toBe(CORNER_Y);
    expect(lattice.getParticles().every((item) => item.velocity.length() === 0)).toBe(true);
    session.advance(1);
    expect(lattice.getParticle(0, 0, 0).position.y).toBe(CORNER_Y);
    session.reset();
    expect(session.preset).toBe("soft");
    expect(session.simulation.world).not.toBe(world);
    expect(session.simulation.world.floorFriction).toBe(0);
    session.setFrictionEnabled(true);
    expect(session.simulation.world.floorFriction).toBe(0.45);
    session.setPaused(false);
    session.advance(session.simulation.timestep.fixedDeltaTime);
    expect(session.simulation.lattice.getParticle(0, 0, 0).position.y).toBeLessThan(CORNER_Y);
  });
  it("describes each run with a fresh identifier and the active settings", () => {
    const session = new SimulationSession();
    const first = session.describeRun();
    expect(first.formatVersion).toBe(RECORD_FORMAT_VERSION);
    expect(first.experiment).toBe("free");
    expect(first.manualInput).toBe(false);
    expect(first.preset).toBe("standard");
    expect(first.complianceStructural).toBe(0.001);
    expect(first.playbackSpeed).toBe(1);
    expect(first.fixedDeltaTime).toBe(1 / 60);
    expect(first.solverIterations).toBe(5);

    session.markManualInput();
    session.setPlaybackSpeed(0.5);
    const grabbed = session.describeRun();
    expect(grabbed.runId).toBe(first.runId);
    expect(grabbed.manualInput).toBe(true);
    expect(grabbed.playbackSpeed).toBe(0.5);

    // A reset starts a new run: new identifier, manual input and kind cleared.
    session.reset("firm");
    const afterReset = session.describeRun();
    expect(afterReset.runId).not.toBe(first.runId);
    expect(afterReset.experiment).toBe("free");
    expect(afterReset.manualInput).toBe(false);
    expect(afterReset.preset).toBe("firm");
    expect(afterReset.complianceStructural).toBe(0.0003);
    expect(afterReset.playbackSpeed).toBe(0.5);

    expect(session.startExperiment("spin")).toBe(true);
    const spin = session.describeRun();
    expect(spin.experiment).toBe("spin");
    expect(spin.runId).not.toBe(afterReset.runId);
    expect(spin.preset).toBe("firm");

    expect(session.startExperiment("push")).toBe(true);
    expect(session.describeRun().experiment).toBe("push");
    expect(session.describeRun().runId).not.toBe(spin.runId);
  });
  it("applies a custom material, records it, and returns to the preset on request", () => {
    const session = new SimulationSession();
    session.reset("firm");
    expect(session.isCustomMaterial).toBe(false);
    const presetRunId = session.runId;

    session.setMaterial({ ...materialOf("firm"), structural: 0.004, bending: 0.02 });
    expect(session.isCustomMaterial).toBe(true);
    expect(session.preset).toBe("firm");
    expect(session.material.structural).toBe(0.004);
    expect(session.material.shear).toBe(materialOf("firm").shear);
    // Changing the material restarts the run, like a preset change does.
    expect(session.runId).not.toBe(presetRunId);
    expect(session.simulation.constraints.structural[0].compliance).toBe(0.004);
    expect(session.simulation.constraints.bending[0].compliance).toBe(0.02);

    const custom = session.describeRun();
    expect(custom.preset).toBe("custom");
    expect(custom.complianceStructural).toBe(0.004);
    expect(custom.complianceBending).toBe(0.02);
    expect(custom.complianceShear).toBe(materialOf("firm").shear);

    // "처음으로" keeps the user's values; only restorePreset gives the preset back.
    session.reset();
    expect(session.isCustomMaterial).toBe(true);
    expect(session.material.structural).toBe(0.004);

    session.restorePreset();
    expect(session.isCustomMaterial).toBe(false);
    expect(session.material).toEqual(materialOf("firm"));
    expect(session.simulation.constraints.structural[0].compliance).toBe(materialOf("firm").structural);
    expect(session.describeRun().preset).toBe("firm");
  });

  it("clamps custom values to the tested range and switches cleanly between presets", () => {
    const session = new SimulationSession();
    session.setMaterial({ structural: 99, shear: 0, bending: 0, volume: 0 });
    expect(session.material.structural).toBe(complianceLimits.structural.max);
    expect(session.material.shear).toBe(complianceLimits.shear.min);
    expect(session.material.bending).toBe(complianceLimits.bending.min);
    expect(session.isCustomMaterial).toBe(true);

    // Picking another preset drops the custom values entirely.
    session.reset("soft");
    expect(session.isCustomMaterial).toBe(false);
    expect(session.material).toEqual(materialOf("soft"));
    expect(session.describeRun().preset).toBe("soft");
    const particles = session.simulation.world.getParticles();
    session.advance(1);
    expect(particles.every((particle) => Number.isFinite(particle.position.y))).toBe(true);
  });

  it("softens one body and puts it back, and knows no other", () => {
    const session = new SimulationSession();
    session.setJellyCount(2);
    const [first, second] = session.simulation.bodies;
    const stiff = session.material.structural;

    expect(session.setBodySoftness(first.bodyId, 5)).toBe(true);
    expect(first.constraints.structural[0].compliance).toBeCloseTo(stiff * 5, 12);
    expect(first.constraints.shear[0].compliance)
      .toBeCloseTo(session.material.shear * 5, 12);
    // A body that can be squeezed smaller is not softer: volume stays rigid.
    expect(first.constraints.volume[0].compliance).toBe(session.material.volume);
    // Only the body that was named.
    expect(second.constraints.structural[0].compliance).toBeCloseTo(stiff, 12);

    expect(session.setBodySoftness(first.bodyId, 1)).toBe(true);
    expect(first.constraints.structural[0].compliance).toBeCloseTo(stiff, 12);

    expect(session.setBodySoftness("nobody", 5)).toBe(false);
    expect(() => session.setBodySoftness(first.bodyId, 0)).toThrow();
  });
});
