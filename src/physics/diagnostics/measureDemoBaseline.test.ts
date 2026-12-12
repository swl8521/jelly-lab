import { describe, expect, it } from "vitest";
import baseline from "../../../docs/physics/xpbd-friction-baseline.json";
import pbdBaseline from "../../../docs/physics/pbd-baseline.json";
import { measureDemoBaseline } from "./measureDemoBaseline";

describe("Demo drop baseline measurement", () => {
  it.each([true, false])("reproduces the saved XPBD drop with correction=%s", (enabled) => {
    const measured = measureDemoBaseline(enabled);
    const saved = baseline.runs.find((run) => run.settings.correctionEnabled === enabled)!;
    expect(measured.settings).toEqual(saved.settings);
    expect(measured.samples).toHaveLength(31);
    expect(measured.samples[0].time).toBe(0);
    expect(measured.samples[30].time).toBe(30);
    expect(measured.summary.firstContactTime).toBe(saved.summary.firstContactTime);
    expect(measured.summary.minHeight).toBe(0);
    expect(measured.summary.maxInvertedTetrahedronCount).toBe(0);
    // Numerical tolerance rather than an exact snapshot of floating point output.
    for (const key of [
      "maxAbsAngularMomentumY", "maxRelativeVolumeError",
      "maxAverageRelativeVolumeError", "maxDisplacementAfter2s",
      "maxAbsYawAfter2sRadians", "finalYawRadians", "maxKineticEnergyLast5s",
    ] as const) {
      expect(measured.summary[key]).toBeCloseTo(saved.summary[key], 6);
    }
    expect(measured.summary.settledFromTime).toBe(saved.summary.settledFromTime);
    if (enabled) {
      const pbd = pbdBaseline.runs[0].summary;
      expect(measured.summary.maxRelativeVolumeError).toBeLessThanOrEqual(pbd.maxRelativeVolumeError);
      expect(measured.summary.maxDisplacementAfter2s).toBeLessThanOrEqual(pbd.maxDisplacementAfter2s);
      // Floor friction is an external torque; conservation only applies without it.
      expect(Math.abs(measured.samples.at(-1)!.angularMomentum.y)).toBeLessThan(1e-6);
      expect(measured.summary.maxKineticEnergyLast5s).toBeLessThan(1e-6);
      // Small shape-direction changes are allowed; residual spinning is not.
      expect(measured.summary.maxAbsYawAfter2sRadians).toBeLessThan(0.2 * Math.PI / 180);
      expect(measured.summary.settledFromTime).not.toBeNull();
      expect(measured.summary.settledFromTime!).toBeLessThanOrEqual(pbd.settledFromTime!);
    }
    // 1,800 steps twice: the default 5s timeout fails when the other suites compete for CPU.
  }, 60000);
});
