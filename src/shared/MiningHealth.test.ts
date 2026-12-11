import { describe, expect, it } from "vitest";
import { CLICKS_PER_ROCK, MiningHealth } from "./MiningHealth";
import { holdDuration } from "./mining";

const HOLD_DURATION_MS = holdDuration(1);

describe("mining health", () => {
  it("empties a rock after exactly five clicks", () => {
    const health = new MiningHealth();
    for (let click = 1; click < CLICKS_PER_ROCK; click++) {
      expect(health.damage("a", 1 / CLICKS_PER_ROCK)).toBeGreaterThan(0);
    }
    expect(health.damage("a", 1 / CLICKS_PER_ROCK)).toBe(0);
  });

  it("empties a rock after one hold duration, in frame-sized steps", () => {
    const health = new MiningHealth();
    const step = 1000 / 60;
    let elapsed = 0;
    while (health.hp("a") > 0 && elapsed < HOLD_DURATION_MS * 2) {
      elapsed += step;
      health.damage("a", step / HOLD_DURATION_MS);
    }
    expect(health.hp("a")).toBe(0);
    expect(elapsed).toBeGreaterThan(HOLD_DURATION_MS - step);
    expect(elapsed).toBeLessThan(HOLD_DURATION_MS + step);
  });

  it("keeps each rock's progress apart and ignores nonsense damage", () => {
    const health = new MiningHealth();
    health.damage("a", 0.4);
    expect(health.hp("b")).toBe(1);
    expect(health.damage("a", 0)).toBeCloseTo(0.6);
    expect(health.damage("a", Number.NaN)).toBeCloseTo(0.6);
    expect(health.damage("a", -1)).toBeCloseTo(0.6);
  });

  it("forgets collected rocks so a fresh rock on the same spot starts full", () => {
    const health = new MiningHealth();
    health.damage("a", 1);
    health.forget(["a"]);
    expect(health.hp("a")).toBe(1);
  });
});
