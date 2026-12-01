import { expect, it, vi } from "vitest";
import { createDemoSimulation, DEMO_FLOOR_FRICTION } from "../createDemoSimulation";
import { PhysicsDiagnostics } from "./PhysicsDiagnostics";
import { LiveDiagnostics } from "./LiveDiagnostics";
import { createRunMetadata, RECORD_FORMAT_VERSION, type RunKind } from "./RunMetadata";
import type { MaterialPreset } from "../materialPresets";

function metadata(overrides: Partial<{
  runId: string; experiment: RunKind; manualInput: boolean; preset: MaterialPreset;
  playbackSpeed: number; fixedDeltaTime: number; solverIterations: number;
}> = {}) {
  return createRunMetadata({
    runId: "run-1", experiment: "free", manualInput: false, preset: "standard",
    playbackSpeed: 1, fixedDeltaTime: 1 / 60, solverIterations: 5, ...overrides,
  });
}

it("samples only when enabled, at 4 Hz, without changing physics", () => {
  const { world } = createDemoSimulation();
  const before = PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints());
  const notify = vi.fn();
  const monitor = new LiveDiagnostics(notify);
  const capture = vi.spyOn(PhysicsDiagnostics, "capture");
  try {
    monitor.update(world, 0, 0, 0, metadata());
    expect(capture).not.toHaveBeenCalled();
    monitor.setEnabled(true);
    monitor.update(world, 0, 0, 0, metadata());
    monitor.update(world, 1, 1 / 60, 100, metadata());
    monitor.update(world, 15, 0.25, 250, metadata());
    expect(capture).toHaveBeenCalledTimes(2);
    expect(notify.mock.calls[0][0].snapshot).toEqual(before);
    expect(PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints())).toEqual(before);
    monitor.update(world, 15, 0.25, 500, metadata()); // Pausing does not duplicate CSV samples.
    expect(monitor.toCSV().split("\n")).toHaveLength(3);
    monitor.setEnabled(false);
    const calls = capture.mock.calls.length;
    monitor.update(world, 60, 1, 1000, metadata());
    expect(capture).toHaveBeenCalledTimes(calls);
    expect(notify).toHaveBeenLastCalledWith(null);
    monitor.clear();
    expect(monitor.toCSV()).toBe("");
  } finally {
    capture.mockRestore();
  }
});

it("bounds CSV history and clears old state on reset", () => {
  const { world } = createDemoSimulation();
  const monitor = new LiveDiagnostics();
  monitor.setEnabled(true);
  for (let step = 0; step < 1300; step++) monitor.update(world, step, step / 4, step * 250, metadata());
  const rows = monitor.toCSV().split("\n");
  expect(rows).toHaveLength(1201);
  expect(rows[1].split(",")[0]).toBe("100");
  expect(rows.at(-1)!.split(",")[0]).toBe("1299");
  monitor.clear();
  monitor.update(world, 0, 0, 0, metadata());
  expect(monitor.toCSV().split("\n")).toHaveLength(2);
});

it("records the conditions of each sample without rewriting earlier rows", () => {
  const { world } = createDemoSimulation();
  const monitor = new LiveDiagnostics();
  monitor.setEnabled(true);
  monitor.update(world, 0, 0, 0, metadata({ runId: "run-a", experiment: "spin" }));
  world.floorFriction = 0;
  monitor.update(world, 15, 0.25, 250, metadata({
    runId: "run-a", experiment: "spin", manualInput: true, preset: "soft", playbackSpeed: 0.25,
  }));

  const [header, first, second] = monitor.toCSV().split("\n");
  const columns = header.split(",");
  const read = (row: string, name: string) => row.split(",")[columns.indexOf(name)];

  expect(columns.slice(0, 2)).toEqual(["step", "time"]);
  expect(read(first, "formatVersion")).toBe(String(RECORD_FORMAT_VERSION));
  expect(read(first, "runId")).toBe("run-a");
  expect(read(first, "experiment")).toBe("spin");
  expect(read(first, "fixedDeltaTime")).toBe(String(1 / 60));
  expect(read(first, "solverIterations")).toBe("5");

  // Changing friction, speed, preset or grabbing must not alter the first row.
  expect(read(first, "floorFriction")).toBe(String(DEMO_FLOOR_FRICTION));
  expect(read(first, "playbackSpeed")).toBe("1");
  expect(read(first, "manualInput")).toBe("false");
  expect(read(first, "preset")).toBe("standard");
  expect(read(first, "complianceStructural")).toBe("0.001");

  expect(read(second, "floorFriction")).toBe("0");
  expect(read(second, "playbackSpeed")).toBe("0.25");
  expect(read(second, "manualInput")).toBe("true");
  expect(read(second, "preset")).toBe("soft");
  expect(read(second, "complianceStructural")).toBe("0.003");
});

it("drops samples of an earlier run when cleared", () => {
  const { world } = createDemoSimulation();
  const monitor = new LiveDiagnostics();
  monitor.setEnabled(true);
  monitor.update(world, 0, 0, 0, metadata({ runId: "run-a" }));
  monitor.clear();
  monitor.update(world, 0, 0, 0, metadata({ runId: "run-b" }));
  const csv = monitor.toCSV();
  expect(csv.split("\n")).toHaveLength(2);
  expect(csv).not.toContain("run-a");
  expect(csv).toContain("run-b");
});
