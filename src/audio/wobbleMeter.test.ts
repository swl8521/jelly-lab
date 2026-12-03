import { describe, expect, it } from "vitest";
import { WobbleMeter } from "./WobbleMeter";

const DELTA_TIME = 1 / 60;

function at(points: readonly [number, number, number][]) {
  return points.map(([x, y, z]) => ({ position: { x, y, z } }));
}

describe("measuring a jelly's wobble", () => {
  it("hears nothing on the first frame", () => {
    const meter = new WobbleMeter();

    expect(meter.sample("a", at([[0, 0, 0], [1, 0, 0]]), DELTA_TIME)).toBe(0);
  });

  it("hears nothing in a jelly that is standing still", () => {
    const meter = new WobbleMeter();
    const still = at([[0, 0, 0], [1, 0, 0]]);

    meter.sample("a", still, DELTA_TIME);

    expect(meter.sample("a", still, DELTA_TIME)).toBe(0);
  });

  it("ignores a jelly that is only travelling", () => {
    const meter = new WobbleMeter();

    meter.sample("a", at([[0, 0, 0], [1, 0, 0]]), DELTA_TIME);
    // The whole body a step to the right: a slide, not a wobble.
    const moved = meter.sample("a", at([[0.5, 0, 0], [1.5, 0, 0]]), DELTA_TIME);

    expect(moved).toBeCloseTo(0, 12);
  });

  it("hears particles moving against each other", () => {
    const meter = new WobbleMeter();

    meter.sample("a", at([[0, 0, 0], [1, 0, 0]]), DELTA_TIME);
    // Each end moves 0.1 the other way: mean internal speed is 0.1 / dt.
    const squashed = meter.sample("a", at([[0.1, 0, 0], [0.9, 0, 0]]), DELTA_TIME);

    expect(squashed).toBeCloseTo(0.1 / DELTA_TIME, 9);
  });

  it("hears more from a bigger shake", () => {
    const meter = new WobbleMeter();
    const start = at([[0, 0, 0], [1, 0, 0]]);

    meter.sample("a", start, DELTA_TIME);
    const small = meter.sample("a", at([[0.02, 0, 0], [0.98, 0, 0]]), DELTA_TIME);
    meter.sample("b", start, DELTA_TIME);
    const large = meter.sample("b", at([[0.2, 0, 0], [0.8, 0, 0]]), DELTA_TIME);

    expect(large).toBeGreaterThan(small);
  });

  it("keeps jellies apart from each other", () => {
    const meter = new WobbleMeter();

    meter.sample("a", at([[0, 0, 0], [1, 0, 0]]), DELTA_TIME);
    meter.sample("b", at([[9, 0, 0], [8, 0, 0]]), DELTA_TIME);

    expect(meter.sample("a", at([[0, 0, 0], [1, 0, 0]]), DELTA_TIME)).toBe(0);
  });

  it("starts over for a jelly it was told to forget", () => {
    const meter = new WobbleMeter();

    meter.sample("a", at([[0, 0, 0], [1, 0, 0]]), DELTA_TIME);
    meter.forget("a");

    expect(meter.sample("a", at([[0.1, 0, 0], [0.9, 0, 0]]), DELTA_TIME)).toBe(0);

    meter.sample("b", at([[0, 0, 0], [1, 0, 0]]), DELTA_TIME);
    meter.clear();

    expect(meter.sample("b", at([[0.1, 0, 0], [0.9, 0, 0]]), DELTA_TIME)).toBe(0);
  });

  it("says nothing for a frame of no time, or no particles", () => {
    const meter = new WobbleMeter();

    meter.sample("a", at([[0, 0, 0], [1, 0, 0]]), DELTA_TIME);

    expect(meter.sample("a", at([[0.1, 0, 0], [0.9, 0, 0]]), 0)).toBe(0);
    expect(meter.sample("a", [], DELTA_TIME)).toBe(0);
  });

  it("starts over when the jelly is rebuilt with another count", () => {
    const meter = new WobbleMeter();

    meter.sample("a", at([[0, 0, 0], [1, 0, 0]]), DELTA_TIME);

    expect(meter.sample("a", at([[0, 0, 0]]), DELTA_TIME)).toBe(0);
  });
});
