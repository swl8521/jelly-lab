import type { MaterialPreset, MaterialSettings } from "../materialPresets";

/** Free fall unless a repeatable experiment seeded the run. */
export type RunKind = "free" | "push" | "spin";

/** Bump when columns are added or their meaning changes, so old CSV files stay readable. */
export const RECORD_FORMAT_VERSION = 5;

/** Korean labels for the UI; the CSV keeps the plain identifiers. */
export const runKindLabels: Record<RunKind, string> = {
  free: "자유 낙하",
  push: "밀기 낙하",
  spin: "회전 낙하",
};

/**
 * Settings a single sample was taken under. Captured per sample, so changing
 * friction or playback speed mid-recording never rewrites earlier rows.
 */
export interface RunMetadata {
  formatVersion: number;
  runId: string;
  experiment: RunKind;
  /** Whether the user had grabbed the jelly at or before this sample. */
  manualInput: boolean;
  /** `custom` when the user set compliance by hand; the compliance columns hold the real values. */
  preset: MaterialPreset | "custom";
  /**
   * Jellies in the world for this run. Above one, the physics columns are sums
   * or mass-weighted averages over every jelly, not one jelly's values.
   */
  jellyCount: number;
  complianceStructural: number;
  complianceShear: number;
  complianceBending: number;
  complianceVolume: number;
  playbackSpeed: number;
  fixedDeltaTime: number;
  solverIterations: number;
}

export function createRunMetadata(values: {
  runId: string;
  experiment: RunKind;
  manualInput: boolean;
  preset: MaterialPreset | "custom";
  jellyCount: number;
  /** The values actually used, so a run can be reproduced from the record alone. */
  material: MaterialSettings;
  playbackSpeed: number;
  fixedDeltaTime: number;
  solverIterations: number;
}): RunMetadata {
  const material = values.material;
  return {
    formatVersion: RECORD_FORMAT_VERSION,
    runId: values.runId,
    experiment: values.experiment,
    manualInput: values.manualInput,
    preset: values.preset,
    jellyCount: values.jellyCount,
    complianceStructural: material.structural,
    complianceShear: material.shear,
    complianceBending: material.bending,
    complianceVolume: material.volume,
    playbackSpeed: values.playbackSpeed,
    fixedDeltaTime: values.fixedDeltaTime,
    solverIterations: values.solverIterations,
  };
}
