import { describe, expect, it } from "vitest";
import {
  adjustableCompliances, clampMaterial, complianceLimits, isSameMaterial,
  materialOf, materialPresets, matchingPreset,
} from "./materialPresets";

describe("Material settings", () => {
  it("copies preset values instead of sharing them", () => {
    const material = materialOf("standard");
    expect(material).toEqual({ structural: 0.001, shear: 0.002, bending: 0.01, volume: 0 });
    material.structural = 0.005;
    expect(materialPresets.standard.structural).toBe(0.001);
    expect(materialOf("standard").structural).toBe(0.001);
  });

  it("keeps every preset inside the range the panel exposes", () => {
    for (const preset of ["soft", "standard", "firm"] as const) {
      const material = materialOf(preset);
      for (const key of adjustableCompliances) {
        expect(material[key]).toBeGreaterThanOrEqual(complianceLimits[key].min);
        expect(material[key]).toBeLessThanOrEqual(complianceLimits[key].max);
      }
    }
  });

  it("clamps values outside the tested range and rejects unusable numbers", () => {
    const clamped = clampMaterial({ structural: 10, shear: -1, bending: 0, volume: 0 });
    expect(clamped.structural).toBe(complianceLimits.structural.max);
    expect(clamped.shear).toBe(complianceLimits.shear.min);
    expect(clamped.bending).toBe(complianceLimits.bending.min);
    expect(clamped.volume).toBe(0);
    expect(() => clampMaterial({ structural: NaN, shear: 0.002, bending: 0.01, volume: 0 }))
      .toThrow(/finite/);
    expect(() => clampMaterial({ structural: 0.001, shear: 0.002, bending: 0.01, volume: -1 }))
      .toThrow(/non-negative/);
  });

  it("tells a preset material apart from the user's own", () => {
    expect(matchingPreset(materialOf("firm"))).toBe("firm");
    expect(matchingPreset({ ...materialOf("firm"), shear: 0.004 })).toBeNull();
    expect(isSameMaterial(materialOf("soft"), materialOf("soft"))).toBe(true);
    expect(isSameMaterial(materialOf("soft"), materialOf("firm"))).toBe(false);
  });
});
