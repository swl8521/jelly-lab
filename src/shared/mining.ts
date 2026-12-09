import { sphereCellOf } from "./sphereCells";
import { towards } from "../world/moon";
import { readConquestBook } from "./awakening";

export const MINING_KEY = "jelly-lab.mining.v1";
export const HOLD_COST = 25;
export const HOLD_INTERVAL = 180;
export interface MiningSave { rocks: number; lifetime: number; hold: boolean; harvested: string[] }

export function readMiningSave(raw: string | null, legacy: string | null = null): MiningSave {
  const initial = readConquestBook(legacy).inventory.rock ?? 0;
  const fresh = { rocks: initial, lifetime: initial, hold: false, harvested: [] };
  if (!raw) return fresh;
  try {
    const value = JSON.parse(raw);
    if (!value || !Number.isSafeInteger(value.rocks) || value.rocks < 0
      || !Number.isSafeInteger(value.lifetime) || value.lifetime < value.rocks
      || typeof value.hold !== "boolean" || !Array.isArray(value.harvested)) return fresh;
    return { rocks: value.rocks, lifetime: value.lifetime, hold: value.hold,
      harvested: [...new Set<string>(value.harvested.filter((id: unknown) => typeof id === "string"))] };
  } catch { return fresh; }
}

export function harvest(save: MiningSave, id: string): MiningSave {
  if (save.harvested.includes(id)) return save;
  return { ...save, rocks: save.rocks + 1, lifetime: save.lifetime + 1, harvested: [...save.harvested, id] };
}
export function buyHold(save: MiningSave): MiningSave {
  return save.hold || save.rocks < HOLD_COST ? save : { ...save, rocks: save.rocks - HOLD_COST, hold: true };
}

/** Stable deposits per spherical cell; revisits never reroll mined rocks. */
export function rockSites(key: string) {
  const cell = sphereCellOf(key);
  let seed = 2166136261;
  for (const letter of key) seed = Math.imul(seed ^ letter.charCodeAt(0), 16777619) >>> 0;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const count = 110 + Math.floor(random() * 71);
  return Array.from({ length: count }, (_, index) => {
    const lat = cell.minLat + (cell.maxLat - cell.minLat) * (0.02 + random() * 0.96);
    const lon = cell.minLon + (cell.maxLon - cell.minLon) * (0.02 + random() * 0.96);
    return { id: `${key}/${index}`, direction: towards(lat, lon), size: 0.65 + random() * 0.8, turn: random() * Math.PI * 2 };
  });
}
