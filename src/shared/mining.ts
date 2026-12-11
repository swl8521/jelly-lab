import { specimenAt, readRockCollection, type RockCollection } from "./rockCatalog";
import { sphereCellOf } from "./sphereCells";
import { MOON_SPHERE_RADIUS, towards } from "../world/moon";
import { readConquestBook } from "./awakening";

export const MINING_KEY = "jelly-lab.mining.v1";
export const HOLD_COST = 25;
export const HOLD_INTERVAL = 180;
export const AREA_COST = 75;
export const AREA_RADIUS = 2.2;
export const AREA_LIMIT = 5;
export interface MiningSave { rocks: number; lifetime: number; hold: boolean; area: boolean; collection: RockCollection; harvested: string[] }

export function readMiningSave(raw: string | null, legacy: string | null = null): MiningSave {
  const initial = readConquestBook(legacy).inventory.rock ?? 0;
  const fresh = { rocks: initial, lifetime: initial, hold: false, area: false, collection: {}, harvested: [] };
  if (!raw) return fresh;
  try {
    const value = JSON.parse(raw);
    if (!value || !Number.isSafeInteger(value.rocks) || value.rocks < 0
      || !Number.isSafeInteger(value.lifetime) || value.lifetime < value.rocks
      || typeof value.hold !== "boolean" || !Array.isArray(value.harvested)) return fresh;
    return { rocks: value.rocks, lifetime: value.lifetime, hold: value.hold, area: value.area === true, collection: readRockCollection(value.collection),
      harvested: [...new Set<string>(value.harvested.filter((id: unknown) => typeof id === "string"))] };
  } catch { return fresh; }
}

export function harvestMany(save: MiningSave, ids: readonly string[]): MiningSave {
  const known = new Set(save.harvested);
  const added = [...new Set(ids)].filter(id => !known.has(id));
  if (!added.length) return save;
  const collection = { ...save.collection };
  let materials = 0;
  for (const id of added) {
    const match = /^(\d+:\d+)\/(\d+)$/.exec(id);
    let specimen;
    try { if (match) specimen = rockSites(match[1])[Number(match[2])]?.specimen; } catch { /* Legacy IDs remain generic material. */ }
    if (!specimen || specimen.rarity === "common") materials++;
    if (specimen) collection[specimen.id] = (collection[specimen.id] ?? 0) + 1;
  }
  return { ...save, rocks: save.rocks + materials, lifetime: save.lifetime + added.length, collection,
    harvested: [...save.harvested, ...added] };
}
export function harvest(save: MiningSave, id: string): MiningSave { return harvestMany(save, [id]); }
export function buyArea(save: MiningSave): MiningSave {
  return save.area || save.rocks < AREA_COST ? save : { ...save, rocks: save.rocks - AREA_COST, area: true };
}

export function harvestTargets(area: boolean, centre: ReturnType<typeof rockSites>[number], sites: ReturnType<typeof rockSites>) {
  if (!area) return [centre];
  const distance = (site: typeof centre) => Math.hypot(site.direction.x - centre.direction.x,
    site.direction.y - centre.direction.y, site.direction.z - centre.direction.z) * MOON_SPHERE_RADIUS;
  return [centre, ...sites.filter(site => site.id !== centre.id && distance(site) <= AREA_RADIUS)
    .sort((a, b) => distance(a) - distance(b)).slice(0, AREA_LIMIT - 1)];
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
    return { id: `${key}/${index}`, direction: towards(lat, lon), size: 0.65 + random() * 0.8, turn: random() * Math.PI * 2, specimen: specimenAt(key, index, count) };
  });
}
