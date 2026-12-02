import { describe, expect, it } from "vitest";
import { createDemoSimulation, DEMO_FLOOR_FRICTION } from "../createDemoSimulation";
import { GrabConstraint } from "../constraints/GrabConstraint";
import { LiveDiagnostics } from "./LiveDiagnostics";
import { createRunMetadata } from "./RunMetadata";
import { materialOf } from "../materialPresets";
import { RECENT_WINDOW_SECONDS, RunSummaryAccumulator } from "./RunSummaryAccumulator";

function metadata(preset: "soft" | "standard" | "firm" = "standard") {
  return createRunMetadata({
    runId: "run-1", experiment: "push", manualInput: false, preset, jellyCount: 1,
    material: materialOf(preset),
    playbackSpeed: 1, fixedDeltaTime: 1 / 60, solverIterations: 5,
  });
}

describe("Run summary", () => {
  it("aggregates every step, unlike the 4 Hz display samples", () => {
    const { world, timestep } = createDemoSimulation();
    const dt = timestep.fixedDeltaTime;
    const accumulator = new RunSummaryAccumulator();
    const sampled = new LiveDiagnostics();
    sampled.setEnabled(true);

    // Three seconds covers the drop and the floor impact, where the peaks occur.
    for (let step = 1; step <= 180; step++) {
      world.step(dt);
      const time = step * dt;
      accumulator.recordStep(world, step, time, metadata());
      sampled.update(world, step, time, time * 1000, metadata());
    }

    const summary = accumulator.summarize()!;
    const rows = sampled.toCSV().split("\n").slice(1);
    const columns = sampled.toCSV().split("\n")[0].split(",");
    const sampledMaxVolumeError = Math.max(...rows.map(
      (row) => Number(row.split(",")[columns.indexOf("maxRelativeVolumeError")]),
    ));

    expect(summary.stepCount).toBe(180);
    expect(summary.fromStep).toBe(1);
    expect(summary.toStep).toBe(180);
    expect(summary.toTime).toBeCloseTo(3, 10);
    // The step aggregate can only be at least as large as the sparse samples.
    expect(summary.maxRelativeVolumeError).toBeGreaterThanOrEqual(sampledMaxVolumeError);
    expect(rows.length).toBeLessThan(summary.stepCount);
    expect(summary.maxInvertedTetrahedronCount).toBe(0);
    expect(summary.minHeight).toBeGreaterThanOrEqual(world.floorHeight);
    expect(summary.floorFriction).toBe(DEMO_FLOOR_FRICTION);
    expect(summary.frictionChanged).toBe(false);
    expect(summary.grabbed).toBe(false);
    expect(summary.metadata.preset).toBe("standard");
  });

  it("keeps a saved summary unchanged by later steps and by a reset", () => {
    const { world, timestep } = createDemoSimulation();
    const dt = timestep.fixedDeltaTime;
    const accumulator = new RunSummaryAccumulator();
    for (let step = 1; step <= 60; step++) {
      world.step(dt);
      accumulator.recordStep(world, step, step * dt, metadata("soft"));
    }
    const saved = accumulator.summarize()!;
    const savedCopy = structuredClone(saved);

    for (let step = 61; step <= 180; step++) {
      world.step(dt);
      accumulator.recordStep(world, step, step * dt, metadata("firm"));
    }
    expect(saved).toEqual(savedCopy);
    const later = accumulator.summarize()!;
    expect(later.stepCount).toBe(180);
    expect(later.toTime).toBeGreaterThan(saved.toTime);
    expect(later.metadata.preset).toBe("firm");
    // The impact peak already happened within the saved range, so the maximum only holds.
    expect(later.maxRelativeVolumeError).toBeGreaterThanOrEqual(saved.maxRelativeVolumeError);
    expect(saved.metadata.preset).toBe("soft");

    accumulator.reset();
    expect(accumulator.summarize()).toBeNull();
    expect(saved).toEqual(savedCopy);
  });

  it("reports settling, the recent window, grabbing and friction changes", () => {
    const { world, lattice, timestep } = createDemoSimulation();
    const dt = timestep.fixedDeltaTime;
    const accumulator = new RunSummaryAccumulator();

    // A resting jelly on the floor never exceeds the settle threshold.
    for (const particle of world.getParticles()) particle.position.y -= 3;
    for (let step = 1; step <= 10; step++) accumulator.recordStep(world, step, step * dt, metadata());
    expect(accumulator.summarize()!.settledFromTime).toBeCloseTo(dt, 10);

    accumulator.reset();
    const particle = lattice.getParticle(3, 3, 3);
    const grab = new GrabConstraint(particle, particle.position);
    world.addConstraint(grab);
    world.floorFriction = 0;
    for (let step = 1; step <= 120; step++) {
      world.step(dt);
      accumulator.recordStep(world, step, step * dt, metadata());
    }
    const summary = accumulator.summarize()!;
    expect(summary.grabbed).toBe(true);
    expect(summary.floorFriction).toBe(0);
    // Friction already differed on the first aggregated step, so nothing changed mid-range.
    expect(summary.frictionChanged).toBe(false);
    expect(summary.recentMaxKineticEnergy).toBeLessThanOrEqual(summary.maxKineticEnergy);
    expect(summary.toTime - summary.fromTime).toBeLessThan(RECENT_WINDOW_SECONDS);
  });

  it("drops kinetic energy outside the recent window", () => {
    const { world } = createDemoSimulation();
    const accumulator = new RunSummaryAccumulator();
    const particles = world.getParticles();
    // Fast first, then at rest for longer than the window.
    for (const item of particles) item.velocity.set(10, 0, 0);
    accumulator.recordStep(world, 1, 0, metadata());
    for (const item of particles) item.velocity.set(0, 0, 0);
    for (let step = 2; step <= 8; step++) {
      accumulator.recordStep(world, step, step * RECENT_WINDOW_SECONDS, metadata());
    }
    const summary = accumulator.summarize()!;
    expect(summary.maxKineticEnergy).toBeGreaterThan(1000);
    expect(summary.recentMaxKineticEnergy).toBe(0);
  });
});
