import { describe, expect, it } from "vitest";
import { WobblePulse } from "./WobblePulse";

const DELTA_TIME = 1 / 60;

/** Feeds a run of levels and collects the swings it reported. */
function run(pulse: WobblePulse, levels: readonly number[]): number[] {
  const fired: number[] = [];
  for (const level of levels) {
    const strength = pulse.feed(level, DELTA_TIME);
    if (strength > 0) fired.push(strength);
  }
  return fired;
}

describe("picking out each swing of a wobble", () => {
  it("rejects settings that describe nothing", () => {
    expect(() => new WobblePulse(0)).toThrow("Threshold");
    expect(() => new WobblePulse(0.1, -1)).toThrow("Gap");
  });

  it("reports the top of a rise, once, as it turns over", () => {
    const pulse = new WobblePulse(0.1, 0);

    expect(run(pulse, [0.1, 0.4, 0.8, 0.5, 0.2, 0.05])).toEqual([0.8]);
  });

  it("stays silent while the wobble is still growing", () => {
    const pulse = new WobblePulse(0.1, 0);

    expect(run(pulse, [0.1, 0.3, 0.6, 0.9])).toEqual([]);
  });

  it("reports every swing of a jiggle", () => {
    const pulse = new WobblePulse(0.1, 0);
    const jiggle = [0.2, 0.8, 0.3, 0.1, 0.5, 0.2, 0.05, 0.4, 0.1];

    expect(run(pulse, jiggle)).toEqual([0.8, 0.5, 0.4]);
  });

  it("ignores swings too small to hear", () => {
    const pulse = new WobblePulse(0.3, 0);

    expect(run(pulse, [0.05, 0.2, 0.05, 0.4, 0.1])).toEqual([0.4]);
  });

  it("will not fire twice inside its own gap", () => {
    const pulse = new WobblePulse(0.1, 1);
    // Two swings a frame apart: the second is the same shake, not a new one.
    expect(run(pulse, [0.2, 0.8, 0.2, 0.7, 0.2])).toEqual([0.8]);
  });

  it("fires again once the gap has passed", () => {
    const pulse = new WobblePulse(0.1, 0.05);

    expect(run(pulse, [0.2, 0.8, 0.2])).toEqual([0.8]);
    for (let i = 0; i < 6; i++) pulse.feed(0.05, DELTA_TIME);

    expect(run(pulse, [0.2, 0.6, 0.2])).toEqual([0.6]);
  });

  it("ignores a level that makes no sense", () => {
    const pulse = new WobblePulse(0.1, 0);

    expect(run(pulse, [0.5, NaN, -1, 0.1])).toEqual([0.5]);
  });

  it("forgets where it was when it is reset", () => {
    const pulse = new WobblePulse(0.1, 0);

    pulse.feed(0.9, DELTA_TIME);
    pulse.reset();

    // Without the reset the fall from 0.9 would have reported a swing.
    expect(pulse.feed(0.2, DELTA_TIME)).toBe(0);
  });
});
