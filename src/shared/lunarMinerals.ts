/** Stylized specimens, not a measured mineral distribution map. */
export const LUNAR_MINERALS = [
  { id: "plagioclase", name: "사장석", color: 0xe0ddd4, accent: 0xe8d8b4, roughness: 0.58, metalness: 0.08 },
  { id: "pyroxene", name: "휘석", color: 0x485a50, accent: 0x8ab4a0, roughness: 0.47, metalness: 0.15 },
  { id: "olivine", name: "감람석", color: 0x99a54f, accent: 0xd1df88, roughness: 0.4, metalness: 0.05 },
  { id: "ilmenite", name: "티탄철석", color: 0x505566, accent: 0xb1b8d7, roughness: 0.3, metalness: 0.72 },
] as const;
export type LunarMineral = (typeof LUNAR_MINERALS)[number];

export function mineralAt(roomKey: string, index: number): LunarMineral {
  let hash = 0;
  for (const letter of roomKey) hash = Math.imul(hash, 31) + letter.charCodeAt(0) | 0;
  return LUNAR_MINERALS[((hash >>> 0) + index) % LUNAR_MINERALS.length];
}

export type MineralInventory = Partial<Record<LunarMineral["id"], number>>;
export const MINERAL_INVENTORY_EVENT = "jelly-lab:mineral-inventory";

export function readMineralInventory(value: unknown): MineralInventory {
  if (!value || typeof value !== "object") return {};
  const row = value as Record<string, unknown>;
  const counts: MineralInventory = {};
  for (const mineral of LUNAR_MINERALS) {
    const count = row[mineral.id];
    if (typeof count === "number" && Number.isSafeInteger(count) && count > 0) counts[mineral.id] = count;
  }
  return counts;
}
