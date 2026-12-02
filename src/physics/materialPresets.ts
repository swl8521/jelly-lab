export const materialPresets = {
  soft: {
    label: "부드러움",
    description: "쉽게 늘어나고 크게 변형돼요.",
    structural: 0.003,
    shear: 0.006,
    bending: 0.03,
    volume: 0,
  },
  standard: {
    label: "기본",
    description: "적당히 늘어나고 탄력 있게 돌아와요.",
    structural: 0.001,
    shear: 0.002,
    bending: 0.01,
    volume: 0,
  },
  firm: {
    label: "단단함",
    description: "변형이 작고 모양을 더 강하게 유지해요.",
    structural: 0.0003,
    shear: 0.0006,
    bending: 0.003,
    volume: 0,
  },
} as const;

export type MaterialPreset = keyof typeof materialPresets;

/** Compliance of one material. Zero is rigid; larger is softer. */
export interface MaterialSettings {
  structural: number;
  shear: number;
  bending: number;
  volume: number;
}

/**
 * Ranges the advanced panel may expose, roughly one order of magnitude around the presets.
 * Volume compliance is deliberately absent: it has different units from the distance
 * constraints and cannot share a slider range with them.
 */
export const complianceLimits = {
  structural: { min: 0.0001, max: 0.01 },
  shear: { min: 0.0002, max: 0.02 },
  bending: { min: 0.001, max: 0.1 },
} as const;

export type AdjustableCompliance = keyof typeof complianceLimits;

export const adjustableCompliances: AdjustableCompliance[] = ["structural", "shear", "bending"];

export const complianceLabels: Record<AdjustableCompliance, string> = {
  structural: "구조",
  shear: "전단",
  bending: "굽힘",
};

/** A detached copy, so editing a custom material never mutates the preset table. */
export function materialOf(preset: MaterialPreset): MaterialSettings {
  const { structural, shear, bending, volume } = materialPresets[preset];
  return { structural, shear, bending, volume };
}

/** Keeps every adjustable value finite and inside the tested range. */
export function clampMaterial(values: MaterialSettings): MaterialSettings {
  const clamped = { ...values };
  for (const key of adjustableCompliances) {
    const { min, max } = complianceLimits[key];
    const value = values[key];
    if (!Number.isFinite(value)) throw new Error(`Compliance must be finite: ${key}`);
    clamped[key] = Math.min(max, Math.max(min, value));
  }
  if (!Number.isFinite(values.volume) || values.volume < 0) {
    throw new Error("Volume compliance must be finite and non-negative");
  }
  return clamped;
}

export function isSameMaterial(a: MaterialSettings, b: MaterialSettings): boolean {
  return a.structural === b.structural && a.shear === b.shear
    && a.bending === b.bending && a.volume === b.volume;
}

/** The preset a material matches exactly, or null when the values are the user's own. */
export function matchingPreset(material: MaterialSettings): MaterialPreset | null {
  const presets = Object.keys(materialPresets) as MaterialPreset[];
  return presets.find((preset) => isSameMaterial(materialOf(preset), material)) ?? null;
}
