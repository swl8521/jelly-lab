import { describe, expect, it } from "vitest";
import { FrameProfile } from "./FrameProfile";

describe("FrameProfile", () => {
  it("counts zero-step frames in CPU averages and computes interval-based FPS", () => {
    const profile = new FrameProfile();
    profile.add({ interval: 10, simulation: 4, mesh: 2, render: 1 });
    profile.add({ interval: 30, simulation: 0, mesh: 0, render: 1 });
    expect(profile.snapshot()).toEqual({ fps: 50, frame: 20, p95: 30, simulation: 2, mesh: 1, render: 1, samples: 2 });
  });
  it("bounds the window, rejects invalid intervals, and clears comparisons", () => {
    const profile = new FrameProfile();
    profile.add({ interval: 1000, simulation: 99, mesh: 0, render: 0 });
    for (let i = 0; i < 120; i++) profile.add({ interval: 10, simulation: 0, mesh: 0, render: 0 });
    profile.add({ interval: 0, simulation: 0, mesh: 0, render: 0 });
    expect(profile.snapshot()?.samples).toBe(120);
    expect(profile.snapshot()?.fps).toBe(100);
    expect(profile.snapshot()?.simulation).toBe(0);
    profile.reset();
    expect(profile.snapshot()).toBeNull();
  });
});
