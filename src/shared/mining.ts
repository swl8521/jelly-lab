import { specimenAt, readRockCollection, type RockCollection, type RockRarity, type RockSpecimen } from "./rockCatalog";
import { sphereCellOf } from "./sphereCells";
import { MOON_SPHERE_RADIUS, towards } from "../world/moon";
import { readConquestBook } from "./awakening";
import { eventSpecimenOf } from "./miningEvents";

export const MINING_KEY = "jelly-lab.mining.v1";
/** Hold mining, level by level: a shorter press for a steeper price. */
export const HOLD_TIERS = [
  { cost: 25, duration: 1500 },
  { cost: 50, duration: 1250 },
  { cost: 100, duration: 1000 },
  { cost: 250, duration: 750 },
  { cost: 500, duration: 500 },
] as const;
/**
 * Range mining, level by level: how many rocks one press drains, and how far it
 * reaches for them. Rocks lie about 0.6 to a square unit, so a radius that only
 * grew with the count would leave the later levels pressing the same nine rocks:
 * the reach goes as the square root of the count, keeping level one as it was.
 */
export const AREA_TIERS = [
  { cost: 50, limit: 5, radius: 2.2 },
  { cost: 100, limit: 7, radius: 2.6 },
  { cost: 300, limit: 10, radius: 3.1 },
  { cost: 600, limit: 15, radius: 3.8 },
  { cost: 1200, limit: 20, radius: 4.4 },
] as const;
export const AREA_RADIUS = AREA_TIERS[0].radius;
/**
 * The sweep item: shards clear one wide circle around the middle of the view at
 * once. Shards come from the specimens that are no use as material, so the rarer
 * finds pay for it. The reach is fixed, so zooming out buys nothing.
 */
export const SHARD_VALUE: Record<RockRarity, number> = { common: 0, rare: 1, hero: 5, legendary: 20 };
export const SWEEP_COST = 25;
export const SWEEP_RADIUS = 12;
export const AREA_LIMIT_MAX = AREA_TIERS[AREA_TIERS.length - 1].limit;
/** Upgrade levels, not flags: 0 is locked, 1 the first tier bought. */
export interface MiningSave { rocks: number; lifetime: number; hold: number; area: number; shards: number; collection: RockCollection; harvested: string[] }

/** How long one rock takes to mine by holding; 0 while the upgrade is locked. */
export function holdDuration(level: number): number {
  return level >= 1 ? HOLD_TIERS[Math.min(level, HOLD_TIERS.length) - 1].duration : 0;
}
/** How many rocks one press drains: just the one until the upgrade is bought. */
export function areaLimit(level: number): number {
  return level >= 1 ? AREA_TIERS[Math.min(level, AREA_TIERS.length) - 1].limit : 1;
}
/** How far around the clicked rock a press reaches, in world units. */
export function areaRadius(level: number): number {
  return level >= 1 ? AREA_TIERS[Math.min(level, AREA_TIERS.length) - 1].radius : AREA_RADIUS;
}

/** A stored level, or null for a save we should not trust. A legacy save holds a flag. */
function levelOf(value: unknown, tiers: number, missing: number | null): number | null {
  if (value === true) return 1;
  if (value === false) return 0;
  if (value === undefined) return missing;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
  return Math.min(value, tiers);
}

export function readMiningSave(raw: string | null, legacy: string | null = null): MiningSave {
  const initial = readConquestBook(legacy).inventory.rock ?? 0;
  const fresh = { rocks: initial, lifetime: initial, hold: 0, area: 0, shards: 0, collection: {}, harvested: [] };
  if (!raw) return fresh;
  try {
    const value = JSON.parse(raw);
    if (!value || !Number.isSafeInteger(value.rocks) || value.rocks < 0
      || !Number.isSafeInteger(value.lifetime) || value.lifetime < value.rocks
      || !Array.isArray(value.harvested)) return fresh;
    const hold = levelOf(value.hold, HOLD_TIERS.length, null);
    const area = levelOf(value.area, AREA_TIERS.length, 0);
    if (hold === null || area === null) return fresh;
    // A save from before the sweep item simply starts with no shards.
    const shards = value.shards ?? 0;
    if (!Number.isSafeInteger(shards) || shards < 0) return fresh;
    return { rocks: value.rocks, lifetime: value.lifetime, hold, area, shards, collection: readRockCollection(value.collection),
      harvested: [...new Set<string>(value.harvested.filter((id: unknown) => typeof id === "string"))] };
  } catch { return fresh; }
}

/** The specimen a rock id stands for, or undefined for an id we cannot read. */
export function specimenOf(id: string): RockSpecimen | undefined {
  const fromEvent = eventSpecimenOf(id);
  if (fromEvent) return fromEvent;
  const match = /^(\d+:\d+)\/(\d+)$/.exec(id);
  if (!match) return undefined;
  try { return rockSites(match[1])[Number(match[2])]?.specimen; } catch { return undefined; }
}

/**
 * Whether a rock is one the whole Moon competes for.
 *
 * Plain material is every browser's own; rare and above exists once, so the
 * room decides who took it. An id nobody can read is nobody's business.
 */
export function isShared(id: string): boolean {
  const grade = specimenOf(id);
  return !!grade && grade.rarity !== "common";
}

export function harvestMany(save: MiningSave, ids: readonly string[]): MiningSave {
  const known = new Set(save.harvested);
  const added = [...new Set(ids)].filter(id => !known.has(id));
  if (!added.length) return save;
  const collection = { ...save.collection };
  let materials = 0, shards = 0;
  for (const id of added) {
    // An event pile's rocks carry their own ids, and keep their grade after a reload.
    const specimen = specimenOf(id);
    if (!specimen || specimen.rarity === "common") materials++;
    else shards += SHARD_VALUE[specimen.rarity];
    if (specimen) collection[specimen.id] = (collection[specimen.id] ?? 0) + 1;
  }
  return { ...save, rocks: save.rocks + materials, shards: save.shards + shards,
    lifetime: save.lifetime + added.length, collection, harvested: [...save.harvested, ...added] };
}
export function harvest(save: MiningSave, id: string): MiningSave { return harvestMany(save, [id]); }
export function buyArea(save: MiningSave): MiningSave {
  const next = AREA_TIERS[save.area];
  return !next || save.rocks < next.cost ? save : { ...save, rocks: save.rocks - next.cost, area: save.area + 1 };
}

/** How far apart two rocks stand, in world units. */
export function siteGap(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * MOON_SPHERE_RADIUS;
}

/** The rocks one press drains at this level: the clicked one, then its nearest neighbours. */
export function harvestTargets(level: number, centre: ReturnType<typeof rockSites>[number], sites: ReturnType<typeof rockSites>) {
  const limit = areaLimit(level);
  if (limit <= 1) return [centre];
  const reach = areaRadius(level);
  const distance = (site: typeof centre) => siteGap(site.direction, centre.direction);
  return [centre, ...sites.filter(site => site.id !== centre.id && distance(site) <= reach)
    .sort((a, b) => distance(a) - distance(b)).slice(0, limit - 1)];
}
/** The rocks a sweep clears: every one standing within reach of the view's centre. */
export function sweepTargets(centre: { x: number; y: number; z: number }, sites: ReturnType<typeof rockSites>) {
  return sites.filter(site => siteGap(site.direction, centre) <= SWEEP_RADIUS);
}
/** Spend the shards only if the sweep actually took something. */
export function sweep(save: MiningSave, ids: readonly string[]): MiningSave {
  if (save.shards < SWEEP_COST) return save;
  const next = harvestMany(save, ids);
  return next === save ? save : { ...next, shards: next.shards - SWEEP_COST };
}
export function buyHold(save: MiningSave): MiningSave {
  const next = HOLD_TIERS[save.hold];
  return !next || save.rocks < next.cost ? save : { ...save, rocks: save.rocks - next.cost, hold: save.hold + 1 };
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
