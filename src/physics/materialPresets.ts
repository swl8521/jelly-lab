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
