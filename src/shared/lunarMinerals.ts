/** Stylized specimens, not a measured mineral distribution map. */
export const LUNAR_MINERALS = [
  { id: "rock", name: "돌멩이", color: 0x898982, accent: 0xd5d0bd, roughness: 0.92, metalness: 0.02 },
] as const;
export type LunarMineral = (typeof LUNAR_MINERALS)[number];

export function mineralAt(_roomKey: string, _index: number): LunarMineral {
  void _roomKey;
  void _index;
  return LUNAR_MINERALS[0];
}

export type MineralInventory = Partial<Record<LunarMineral["id"], number>>;
export const MINERAL_INVENTORY_EVENT = "jelly-lab:mineral-inventory";

export function readMineralInventory(value: unknown): MineralInventory {
  if (!value || typeof value !== "object") return {};
  const row = value as Record<string, unknown>;
  let total = 0;
  // Preserve collected specimens when migrating the previous four mineral types.
  for (const id of ["rock", "plagioclase", "pyroxene", "olivine", "ilmenite"]) {
    const count = row[id];
    if (typeof count === "number" && Number.isSafeInteger(count) && count > 0) total += count;
  }
  return total > 0 ? { rock: Math.min(total, Number.MAX_SAFE_INTEGER) } : {};
}
