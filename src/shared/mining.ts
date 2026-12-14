import { specimenAt, readRockCollection, wholeGrades,
  type RockCollection, type RockRarity, type RockSpecimen, type SpecimenId } from "./rockCatalog";
import { sphereCellOf } from "./sphereCells";
import { MOON_SPHERE_RADIUS, towards } from "../world/moon";
import { readConquestBook } from "./awakening";
import { regionOf } from "./miningRegions";
import type { LabRecord } from "./labRoom";
import { eventSpecimenOf } from "./miningEvents";

export const MINING_KEY = "jelly-lab.mining.v1";

/**
 * How long one press takes, and how many break a rock.
 *
 * Fixed (2026-12-14 사용자 기획). There used to be a ladder of five shorter
 * presses and a range upgrade that drained twenty rocks at a time; both are
 * gone. A rock is mined **one at a time, in three clicks**, because a rock
 * is now a sample that costs a slot in the analysis queue - mining faster
 * only fills the store sooner. What a player buys is the lab.
 */
export const PRESS_MS = 1_300;

/** The grades above material. A common rock is one rock; these pay more. */
export const PRIZED = ["rare", "hero", "legendary"] as const;
export type Prized = typeof PRIZED[number];
export function isPrized(rarity: RockRarity): rarity is Prized {
  return rarity !== "common";
}
/**
 * What one prized find pays, in plain rocks (2026-12-13 사용자 결정).
 *
 * There used to be a second currency in between: rare and above paid
 * **shards**, and shards bought one item. That item was taken out, the
 * shards had nothing to buy, and trading them back into rocks only made the
 * detour visible - a legendary was 20 shards was 400 rocks. The shards are
 * gone; a prized rock simply pays, and the catalog keeps the record.
 */
export const PRIZE_ROCKS: Record<Prized, number> = { rare: 10, hero: 50, legendary: 400 };
/**
 * What a rock is worth to its country on the ranking board.
 *
 * Not the same table as the shards, because the two answer different
 * questions. Measured 2026-12-12: a player who never moves reaches 21 cells -
 * 157 rare, 16 hero and, at 17 on the whole Moon, **no legendary at all**
 * (0.24 expected). At one, five and twenty the board was simply a count of
 * rare rocks: 77% of the points came from them and legendary contributed
 * nothing anybody would ever see. A hundred makes a legendary the one find
 * that moves a country, without touching what the shards buy.
 */
export const SCORE_VALUE: Record<RockRarity, number> = { common: 0, rare: 1, hero: 5, legendary: 100 };

/**
 * The analysis lab, level by level (2026-12-14 사용자 기획).
 *
 * Two ladders, bought separately: how many samples can be under analysis at
 * once, and how long one takes. They are what the rocks are now spent on,
 * because a rock no longer pays the moment it is mined - it goes into the
 * queue, and the queue is the game.
 *
 * The server holds the clock and clamps both (`server/lab.mjs`), so these
 * numbers have to stay inside its own table: at most 12 slots, and never
 * quicker than four tenths of the plain time.
 */
export const LAB_BASE_SLOTS = 5;
export const LAB_SLOT_TIERS = [
  { cost: 300, slots: 6 },
  { cost: 700, slots: 7 },
  { cost: 1_400, slots: 8 },
  { cost: 2_500, slots: 10 },
  { cost: 4_000, slots: 12 },
] as const;
export const LAB_SPEED_TIERS = [
  { cost: 250, speed: 0.9 },
  { cost: 600, speed: 0.8 },
  { cost: 1_200, speed: 0.7 },
  { cost: 2_200, speed: 0.55 },
  { cost: 3_500, speed: 0.4 },
] as const;

/** How many samples this save's lab runs at once, the catalog's row in. */
export function labSlots(save: MiningSave): number {
  const bought = save.labSlots > 0 ? LAB_SLOT_TIERS[save.labSlots - 1].slots : LAB_BASE_SLOTS;
  return bought + setSlots(save);
}

/** How long an analysis takes here, as a share of the plain time. */
export function labSpeed(save: MiningSave): number {
  const bought = save.labSpeed > 0 ? LAB_SPEED_TIERS[save.labSpeed - 1].speed : 1;
  // Never below the floor the server itself allows, or the page would draw
  // a bar the register will not run.
  return Math.max(0.4, Number((bought * setSpeed(save)).toFixed(3)));
}

/**
 * The record as the lab now holds it, written into this browser's copy.
 *
 * The six numbers the server owns, and nothing else: the holes in the ground
 * and where the view is standing are this browser's own and are left alone.
 * Buying a rung and being paid for a sample both happen on the server
 * (`server/lab.mjs`), and this is how the page hears about either.
 */
export function applyRecord(save: MiningSave, record: LabRecord): MiningSave {
  if (save.rocks === record.rocks && save.lifetime === record.lifetime
    && save.labSlots === record.labSlots && save.labSpeed === record.labSpeed
    && JSON.stringify(save.collection) === JSON.stringify(record.collection)
    && JSON.stringify(save.regions) === JSON.stringify(record.regions)) return save;
  return {
    ...save,
    rocks: record.rocks, lifetime: record.lifetime,
    collection: { ...record.collection }, regions: { ...record.regions },
    labSlots: record.labSlots, labSpeed: record.labSpeed,
  };
}

/** Whether this browser's copy holds something the server's record does not. */
export function worthSeeding(save: MiningSave, record: LabRecord): boolean {
  const empty = record.lifetime === 0 && record.rocks === 0
    && Object.keys(record.collection).length === 0
    && Object.keys(record.regions).length === 0
    && record.labSlots === 0 && record.labSpeed === 0;
  const held = save.lifetime > 0 || save.rocks > 0
    || Object.keys(save.collection).length > 0 || Object.keys(save.regions).length > 0
    || save.labSlots > 0 || save.labSpeed > 0;
  return empty && held;
}

/**
 * How long a mined rock stays gone before it grows back, by grade.
 *
 * The rarer the rock the longer the Moon takes to make another (2026-12-12
 * 사용자 결정). Plain material is every browser's own and comes back on its
 * own clock; rare and above is the room's, and `server/rockGrade.mjs` holds
 * the same numbers so both sides let go of a rock at the same moment.
 */
export const REGROW_MS: Record<RockRarity, number> = {
  common: 2 * 60 * 60_000,
  rare: 3 * 60 * 60_000,
  hero: 5 * 60 * 60_000,
  legendary: 12 * 60 * 60_000,
};
export function regrowMs(rarity: RockRarity = "common"): number { return REGROW_MS[rarity]; }

/** A rock taken out of the ground, and when the ground has it again. */
export interface TakenRock { id: string; until: number }

/** What one browser's mining looks like on disk. */
export interface MiningSave {
  rocks: number; lifetime: number;
  collection: RockCollection;
  /** What is gone right now. It empties itself as the ground fills in. */
  harvested: TakenRock[];
  /**
   * How many rocks each region has ever given. Region names are earned, so
   * they cannot ride on `harvested` any more - that list now forgets.
   */
  regions: Record<string, number>;
  /**
   * Where the view was standing, in degrees. Null for a save that has never
   * said, which starts at the Apollo 11 site as every save used to.
   */
  stood: { lat: number; lon: number } | null;
  /** The analysis lab's two ladders, as levels into the tiers above. */
  labSlots: number;
  labSpeed: number;
}

/** Remembers where the view is standing, when it has actually moved. */
export function stand(save: MiningSave, lat: number, lon: number): MiningSave {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return save;
  const was = save.stood;
  // A hundredth of a degree is about 300 m of ground: below that it is the
  // same spot, and writing it on every rebuild would be noise.
  if (was && Math.abs(was.lat - lat) < 0.01 && Math.abs(was.lon - lon) < 0.01) return save;
  return { ...save, stood: { lat, lon } };
}



/** The rocks still out of the ground: everything that has not grown back yet. */
export function goneRocks(save: MiningSave, now: number): Set<string> {
  const gone = new Set<string>();
  for (const taken of save.harvested) if (taken.until > now) gone.add(taken.id);
  return gone;
}

/** Drops what has grown back. The same save when nothing has. */
export function pruneHarvest(save: MiningSave, now: number): MiningSave {
  const standing = save.harvested.filter(taken => taken.until > now);
  return standing.length === save.harvested.length ? save : { ...save, harvested: standing };
}

/**
 * Which turn of each grade's clock it is.
 *
 * A rock that grows back stands somewhere else - the Moon does not put it
 * where the last one was. Each grade keeps its own turn, so the view only
 * rearranges as often as that grade comes back.
 */
export function rockCycle(now: number): string {
  return `${Math.floor(now / REGROW_MS.common)}.${Math.floor(now / REGROW_MS.rare)}` +
    `.${Math.floor(now / REGROW_MS.hero)}.${Math.floor(now / REGROW_MS.legendary)}`;
}

/**
 * What a finished row of the catalog pays, for good.
 *
 * Four kinds of one grade found is the only way to earn these, and a found
 * specimen stays found, so they are never lost. One per grade, each paying in
 * a different coin so no single one decides the game:
 *
 * - common: one more analysis slot
 * - rare: a tenth more rocks from every prized find
 * - hero: analyses are a tenth shorter
 * - legendary: a tenth shorter again
 *
 * All but one of these used to pay in mining - a wider press, a shorter
 * press, a glow on the prized rocks. Mining has nothing left to upgrade
 * (2026-12-14 사용자 기획) and the grades are no longer visible in the
 * ground, so the rewards moved to the lab, where the game now is.
 *
 * The legendary row is a dream rather than a plan - the whole Moon holds
 * seventeen legendary rocks, of four kinds between them.
 */
export function wholeGrade(save: MiningSave, rarity: RockRarity): boolean {
  return wholeGrades(save.collection).includes(rarity);
}
/** How many slots the catalog adds: one, once the common row is whole. */
export function setSlots(save: MiningSave): number {
  return wholeGrade(save, "common") ? 1 : 0;
}
/** What the catalog takes off an analysis: a tenth a row, hero and legendary. */
export function setSpeed(save: MiningSave): number {
  let share = 1;
  if (wholeGrade(save, "hero")) share *= 0.9;
  if (wholeGrade(save, "legendary")) share *= 0.9;
  return share;
}
/** What a prized rock pays over its grade once the rare row is whole: a tenth. */
export function setPrize(save: MiningSave): number {
  return wholeGrade(save, "rare") ? 0.1 : 0;
}

/** A stored level, or null for a save we should not trust. A legacy save holds a flag. */
function levelOf(value: unknown, tiers: number, missing: number | null): number | null {
  if (value === true) return 1;
  if (value === false) return 0;
  if (value === undefined) return missing;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
  return Math.min(value, tiers);
}

/**
 * Whether what is already stored is further on than what is about to be
 * written - another tab of the same page having mined while this one sat.
 *
 * `lifetime` is the one number that only ever grows: rocks are spent and
 * shards are spent, but the count of everything ever mined is not. So a
 * stored save with a higher one is newer, whatever else it says, and writing
 * over it would throw that work away. Read from the raw text rather than a
 * parsed save, because this runs on every write.
 */
export function overtaken(raw: string | null, next: MiningSave): boolean {
  if (!raw) return false;
  const found = /"lifetime"\s*:\s*(\d+)/.exec(raw);
  return !!found && Number(found[1]) > next.lifetime;
}

export function readMiningSave(raw: string | null, legacy: string | null = null): MiningSave {
  const initial = readConquestBook(legacy).inventory.rock ?? 0;
  const fresh = { rocks: initial, lifetime: initial, collection: {},
    harvested: [], regions: {}, stood: null, labSlots: 0, labSpeed: 0 };
  if (!raw) return fresh;
  try {
    const value = JSON.parse(raw);
    if (!value || !Number.isSafeInteger(value.rocks) || value.rocks < 0
      || !Number.isSafeInteger(value.lifetime) || value.lifetime < 0
      || !Array.isArray(value.harvested)) return fresh;
    // A save holding more rocks than it ever gathered used to be thrown away
    // whole, and one trade's worth of rocks was enough to do it. Nothing a
    // player did is worth that: the count is lifted to meet the rocks.
    const lifetime = Math.max(value.lifetime, value.rocks);
    // A save from before rocks grew back holds plain ids: its ground has had
    // long enough to fill in, and what those rocks earned is in `regions`.
    const legacyIds = value.harvested.filter((id: unknown) => typeof id === "string") as string[];
    const harvested = (value.harvested as unknown[])
      .filter((taken): taken is { id: string; until?: number; at?: number } => !!taken && typeof taken === "object"
        && typeof (taken as TakenRock).id === "string")
      .map(taken => ({
        id: taken.id,
        // A save written before the grades had their own clocks holds the hour it was mined.
        until: Number.isFinite(taken.until) ? taken.until as number
          : Number.isFinite(taken.at) ? (taken.at as number) + REGROW_MS.common : 0,
      }))
      .filter(taken => Number.isFinite(taken.until));
    const regions = readRegions(value.regions, legacyIds);
    const spot = value.stood;
    const stood = spot && Number.isFinite(spot.lat) && Number.isFinite(spot.lon)
      && Math.abs(spot.lat) <= 90 && Math.abs(spot.lon) <= 180
      ? { lat: spot.lat as number, lon: spot.lon as number } : null;
    // A save from before the lab has neither ladder, which reads as level 0:
    // five slots at the plain speed, exactly as a new lab.
    const labSlots = levelOf(value.labSlots, LAB_SLOT_TIERS.length, 0);
    const labSpeed = levelOf(value.labSpeed, LAB_SPEED_TIERS.length, 0);
    if (labSlots === null || labSpeed === null) return fresh;
    // A save from before 2026-12-14 holds mining upgrades, item timers and
    // flags. None of those exist any more; what it mined and found is kept.
    return { rocks: value.rocks, lifetime, collection: readRockCollection(value.collection),
      harvested, regions, stood, labSlots, labSpeed };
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

/** The region tally as it is stored, counting an older save's rocks once. */
function readRegions(value: unknown, legacyIds: readonly string[]): Record<string, number> {
  const regions: Record<string, number> = {};
  if (value && typeof value === "object") {
    for (const [key, count] of Object.entries(value as Record<string, unknown>)) {
      if (/^\d+:\d+$/.test(key) && Number.isSafeInteger(count) && (count as number) > 0) regions[key] = count as number;
    }
  }
  for (const id of legacyIds) {
    const region = regionOf(id);
    if (region) regions[region] = (regions[region] ?? 0) + 1;
  }
  return regions;
}

/**
 * Takes rocks out of the ground, and pays nothing for them.
 *
 * Mining used to be the whole transaction: the page read the grade off the
 * id, paid itself and wrote the catalog. Since 2026-12-14 a rock is an
 * **unidentified sample** - the hole is here, the tally of what this region
 * has given is here, and what the rock was comes back from the analysis
 * lab later ({@link collectAnalyses}).
 */
export function harvestMany(save: MiningSave, ids: readonly string[], now = Date.now()): MiningSave {
  const grown: TakenRock[] = [];
  const known = goneRocks(save, now);
  const added = [...new Set(ids)].filter(id => !known.has(id));
  if (!added.length) return save;
  for (const id of added) {
    // The grade still sets how long the ground takes to fill in. It is the
    // last thing the page reads a grade for, and it goes when the judging
    // moves to the server (`docs/SAMPLE_ANALYSIS.md`, 3단계).
    const specimen = specimenOf(id);
    grown.push({ id, until: now + regrowMs(specimen?.rarity) });
  }
  // What grew back is dropped here, so the list stays the size of a few hours' work.
  const standing = save.harvested.filter(taken => taken.until > now);
  // The region tally is the lab's now: it counts a sample when the lab takes
  // it, so a rock a full lab turned away earns its region nothing.
  return { ...save, harvested: [...standing, ...grown] };
}
export function harvest(save: MiningSave, id: string, now = Date.now()): MiningSave { return harvestMany(save, [id], now); }

/**
 * What a finished analysis turned out to be, as a catalog row.
 *
 * The page no longer pays itself for this - the server does, when it hands
 * the result over (`server/lab.mjs`), and the record comes back with the
 * answer. This is only for saying what was found, in the language the page
 * is speaking.
 */
export function specimenFound(result: { id: string; grade: RockRarity }): SpecimenId | null {
  const kind = specimenOf(result.id)?.kind;
  return kind ? `${kind}:${result.grade}` : null;
}
/** How far apart two rocks stand, in world units. */
export function siteGap(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * MOON_SPHERE_RADIUS;
}

function fnv(text: string): number {
  let value = 2166136261;
  for (const letter of text) value = Math.imul(value ^ letter.charCodeAt(0), 16777619) >>> 0;
  return value;
}

/** A cell's rocks, built once per turn of the clocks and kept for a while. */
const cells = new Map<string, ReturnType<typeof buildSites>>();
const MOST_CELLS = 400;

function buildSites(key: string, now: number) {
  const cell = sphereCellOf(key);
  let seed = fnv(key);
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  // How many rocks a cell holds, and what each one is, never change. Thinned
  // to about a sixth of what it was (2026-12-14 사용자 기획, 두 차례): a rock
  // now costs a slot in the analysis queue rather than a click, so ground
  // packed with them read as work rather than as a place.
  const count = 18 + Math.floor(random() * 17);
  return Array.from({ length: count }, (_, index) => {
    const specimen = specimenAt(key, index, count);
    // Where it stands does, every time its grade comes back round.
    let place = fnv(`${key}/${index}:place:${Math.floor(now / regrowMs(specimen.rarity))}`);
    const roll = () => { place = (Math.imul(place, 1664525) + 1013904223) >>> 0; return place / 4294967296; };
    const lat = cell.minLat + (cell.maxLat - cell.minLat) * (0.02 + roll() * 0.96);
    const lon = cell.minLon + (cell.maxLon - cell.minLon) * (0.02 + roll() * 0.96);
    return { id: `${key}/${index}`, direction: towards(lat, lon), size: 0.65 + roll() * 0.8, turn: roll() * Math.PI * 2, specimen };
  });
}

/**
 * A cell's deposits: the same rocks, standing somewhere new each time they
 * grow back.
 *
 * How many a cell holds and what grade each is are fixed, so a rock's id means
 * the same thing for ever and the room can keep a register of them. Where each
 * one stands comes from its grade's turn of the clock, so ground that has been
 * worked out fills in somewhere else rather than in the same holes. The result
 * is held for the turn it was built for - a rebuild reads fifty cells.
 *
 * Treat the array as read-only: callers share it.
 */
export function rockSites(key: string, now = Date.now()) {
  const stamp = `${key}|${rockCycle(now)}`;
  const held = cells.get(stamp);
  if (held) return held;
  const built = buildSites(key, now);
  if (cells.size >= MOST_CELLS) cells.clear();
  cells.set(stamp, built);
  return built;
}
