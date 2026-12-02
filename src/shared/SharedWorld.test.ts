import { describe, expect, it } from "vitest";
import { SharedWorld, isSharedSnapshot } from "./SharedWorld";
import { SnapshotBuffer } from "./SnapshotBuffer";

describe("authoritative shared world", () => {
  it("provides detached snapshots without advancing physics for each reader", () => {
    const world = new SharedWorld();
    world.advance(1 / 60);
    const a = world.snapshot();
    const b = world.snapshot();
    expect(a.step).toBe(1);
    expect(b.step).toBe(a.step);
    expect(b.positions).toEqual(a.positions);
    a.positions[0] = 999;
    expect(world.snapshot().positions[0]).not.toBe(999);
    expect(isSharedSnapshot(b)).toBe(true);
    expect(isSharedSnapshot({ ...b, positions: [NaN] })).toBe(false);
  });
  it("resets all observers into a new epoch and clamps long stalls", () => {
    const world = new SharedWorld();
    world.advance(30);
    const before = world.snapshot();
    expect(before.step).toBeLessThanOrEqual(6);
    world.reset();
    const after = world.snapshot();
    expect(after.epoch).toBe(before.epoch + 1);
    expect(after.step).toBe(0);
    expect(after.sequence).toBeGreaterThan(before.sequence);
  });
  it("interpolates snapshots, holds on disconnection and snaps resets", () => {
    const world = new SharedWorld();
    const a = world.snapshot();
    const b = { ...world.snapshot(), simulationTime: 0.05, positions: a.positions.map((p) => p + 2) };
    const buffer = new SnapshotBuffer();
    buffer.push(a, 0);
    buffer.push(b, 50);
    expect(buffer.sample(75)?.[0]).toBeCloseTo(a.positions[0] + 1);
    expect(buffer.sample(1000)).toEqual(b.positions);
    world.reset();
    const reset = world.snapshot();
    buffer.push(reset, 1000);
    expect(buffer.sample(1000)).toEqual(reset.positions);
  });
});
