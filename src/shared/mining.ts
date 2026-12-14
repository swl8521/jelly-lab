import { specimenAt, readRockCollection, wholeGrades,
  type RockCollection, type RockRarity, type RockSpecimen } from "./rockCatalog";
import { sphereCellOf } from "./sphereCells";
import { MOON_SPHERE_RADIUS, towards } from "../world/moon";
import { readConquestBook } from "./awakening";
import { regionOf } from "./miningRegions";
import { eventSpecimenOf } from "./miningEvents";

export const MINING_KEY = "jelly-lab.mining.v1";
/** Hold mining, level by level: a shorter press for a steeper price. */
/**
 * How long one press takes, by level.
 *
 * Five presses break a rock, so these are 5.0s down to 3.0s a rock
 * (2026-12-14 사용자 기획: 채집 간격 3~5초). The ladder used to run 7.5s to
 * 2.5s; it was shortened at the top and lengthened at the bottom because
 * what a rock is worth is no longer known when it is taken - it goes into
 * the analysis queue, and a queue five rocks wide is not helped by mining
 * them twice as fast.
 */
export const HOLD_TIERS = [
  { cost: 25, duration: 1000 },
  { cost: 50, duration: 900 },
  { cost: 100, duration: 800 },
  { cost: 250, duration: 700 },
  { cost: 500, duration: 600 },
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
 * What plain rocks can be spent on once both ladders are bought.
 *
 * Measured 2026-12-12: the two ladders cost 3,175 rocks in all, and the 21
 * cells a player reaches hold 2,814 plain rocks that all grow back every two
 * hours. So within an afternoon the upgrades are finished and 94.5% of what
 * the Moon gives has nowhere to go. These are where it goes.
 *
 * - boost: a press takes half as long, past the top of the hold ladder.
 * - auto: a click goes on pressing by itself, so a long sitting at one patch
 *   is not a finger held down. It carries the hold, so it needs one bought.
 * - refill: this region's plain rocks stand up again now. Rare and above are
 *   the room's business and are not touched.
 * - flag: a mark on the moon map. It buys nothing at all.
 */
export const ITEMS = {
  boost: { cost: 1_000, lasts: 5 * 60_000 },
  auto: { cost: 1_000, lasts: 5 * 60_000 },
  refill: { cost: 1_500 },
  flag: { cost: 2_000 },
} as const;
export type ItemName = keyof typeof ITEMS;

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

/** How many samples this save's lab runs at once. */
export function labSlots(save: MiningSave): number {
  return save.labSlots > 0 ? LAB_SLOT_TIERS[save.labSlots - 1].slots : LAB_BASE_SLOTS;
}

/** How long an analysis takes here, as a share of the plain time. */
export function labSpeed(save: MiningSave): number {
  return save.labSpeed > 0 ? LAB_SPEED_TIERS[save.labSpeed - 1].speed : 1;
}

export function buyLabSlots(save: MiningSave): MiningSave {
  const next = LAB_SLOT_TIERS[save.labSlots];
  return !next || save.rocks < next.cost ? save
    : { ...save, rocks: save.rocks - next.cost, labSlots: save.labSlots + 1 };
}

export function buyLabSpeed(save: MiningSave): MiningSave {
  const next = LAB_SPEED_TIERS[save.labSpeed];
  return !next || save.rocks < next.cost ? save
    : { ...save, rocks: save.rocks - next.cost, labSpeed: save.labSpeed + 1 };
}

/** As many flags as a save keeps. A map of five hundred dots says nothing. */
export const MOST_FLAGS = 50;

/**
 * What one jump to a planted flag costs, in plain rocks.
 *
 * A flag on the map was only a mark until now. Travel is what it is for, and
 * a price is what keeps it from flattening the Moon: walking is still free,
 * and the flag buys back a place already worked for.
 */
export const TRAVEL_COST = 300;
export const AREA_LIMIT_MAX = AREA_TIERS[AREA_TIERS.length - 1].limit;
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

/** Upgrade levels, not flags: 0 is locked, 1 the first tier bought. */
export interface MiningSave {
  rocks: number; lifetime: number; hold: number; area: number;
  collection: RockCollection;
  /** What is gone right now. It empties itself as the ground fills in. */
  harvested: TakenRock[];
  /**
   * How many rocks each region has ever given. Region names are earned, so
   * they cannot ride on `harvested` any more - that list now forgets.
   */
  regions: Record<string, number>;
  /** When the boost and the auto press run out. In the past means off. */
  boostUntil: number;
  autoUntil: number;
  /** The regions this browser has planted a flag on, newest last. */
  flags: string[];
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



/** Whether a click goes on pressing by itself right now. */
export function autoPressing(save: MiningSave, now = Date.now()): boolean {
  return save.autoUntil > now;
}

/** Whether a press is running at double speed right now. */
export function boosting(save: MiningSave, now = Date.now()): boolean {
  return save.boostUntil > now;
}

/** How long a press takes, boost and all. Never quicker than a quarter second. */
export function pressDuration(save: MiningSave, now = Date.now()): number {
  // A whole hero row takes a tenth off the press, and the legendary row
  // another tenth, before the boost halves it. The legendary row used to pay
  // in a glow on the prized rocks; with the grades hidden until the analysis
  // says otherwise (2026-12-14 사용자 기획) that reward would have been the
  // one thing on screen giving the answer away, so it pays in time instead.
  let plain = holdDuration(save.hold);
  if (wholeGrade(save, "hero")) plain = Math.round(plain * 0.9);
  if (wholeGrade(save, "legendary")) plain = Math.round(plain * 0.9);
  return boosting(save, now) ? Math.max(250, Math.round(plain / 2)) : plain;
}

/**
 * Buys the timed item.
 *
 * Buying again while it is lit adds to the end rather than throwing the rest
 * away, so somebody who buys two in a row gets what they paid for.
 */
export function buyTimed(save: MiningSave, name: "boost" | "auto", now = Date.now()): MiningSave {
  const item = ITEMS[name];
  if (save.rocks < item.cost) return save;
  const field = name === "boost" ? "boostUntil" : "autoUntil";
  const from = Math.max(now, save[field]);
  return { ...save, rocks: save.rocks - item.cost, [field]: from + item.lasts };
}

/**
 * This region's plain rocks stand up again, now.
 *
 * Only the common ones: rare and above belong to the room, and the server
 * would simply say no - letting the page hide them again would be a lie.
 */
export function refillRegion(save: MiningSave, key: string, now = Date.now()): MiningSave {
  if (save.rocks < ITEMS.refill.cost || !/^\d+:\d+$/.test(key)) return save;
  const kept = save.harvested.filter(taken =>
    taken.until <= now || regionOf(taken.id) !== key || isShared(taken.id));
  if (kept.length === save.harvested.length) return save;
  return { ...save, rocks: save.rocks - ITEMS.refill.cost, harvested: kept };
}

/**
 * Pays for a jump to one of the planted flags.
 *
 * The same save back when there is no flag there or the rocks are short, so
 * the caller can tell "nothing happened" without a second check.
 */
export function travelTo(save: MiningSave, key: string): MiningSave {
  if (!save.flags.includes(key)) return save;
  if (save.rocks < TRAVEL_COST) return save;
  return { ...save, rocks: save.rocks - TRAVEL_COST };
}

/** Plants a flag on a region, once. */
export function plantFlag(save: MiningSave, key: string): MiningSave {
  if (save.rocks < ITEMS.flag.cost || !/^\d+:\d+$/.test(key)) return save;
  if (save.flags.includes(key) || save.flags.length >= MOST_FLAGS) return save;
  return { ...save, rocks: save.rocks - ITEMS.flag.cost, flags: [...save.flags, key] };
}

/**
 * Takes a flag down. Nothing comes back for it.
 *
 * Fifty is the most one can stand, so a flag planted by mistake would block
 * the fiftieth good one for ever without this. The rocks are spent, as they
 * are on anything else already used.
 */
export function pullFlag(save: MiningSave, key: string): MiningSave {
  if (!save.flags.includes(key)) return save;
  return { ...save, flags: save.flags.filter(one => one !== key) };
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
 * - common: one more rock to a press, on top of the area upgrade
 * - rare: one more shard from every prized rock
 * - hero: presses are a tenth shorter
 * - legendary: the rare rocks and above glow hard, with nothing to pay
 *
 * The legendary row is a dream rather than a plan - the whole Moon holds
 * seventeen legendary rocks, of four kinds between them.
 */
export function wholeGrade(save: MiningSave, rarity: RockRarity): boolean {
  return wholeGrades(save.collection).includes(rarity);
}
/** How many rocks the catalog adds to a press: one, once the common row is whole. */
export function setReach(save: MiningSave): number {
  return wholeGrade(save, "common") ? 1 : 0;
}
/** What a prized rock pays over its grade once the rare row is whole: a tenth. */
export function setPrize(save: MiningSave): number {
  return wholeGrade(save, "rare") ? 0.1 : 0;
}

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
  const fresh = { rocks: initial, lifetime: initial, hold: 0, area: 0, collection: {},
    harvested: [], regions: {}, boostUntil: 0, autoUntil: 0, flags: [], stood: null,
    labSlots: 0, labSpeed: 0 };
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
    const hold = levelOf(value.hold, HOLD_TIERS.length, null);
    const area = levelOf(value.area, AREA_TIERS.length, 0);
    if (hold === null || area === null) return fresh;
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
    // A save from before the items has no timers and no flags.
    const when = (raw: unknown) => Number.isFinite(raw) && (raw as number) > 0 ? raw as number : 0;
    const flags = (Array.isArray(value.flags) ? value.flags : [])
      .filter((key: unknown): key is string => typeof key === "string" && /^\d+:\d+$/.test(key))
      .slice(0, MOST_FLAGS);
    const spot = value.stood;
    const stood = spot && Number.isFinite(spot.lat) && Number.isFinite(spot.lon)
      && Math.abs(spot.lat) <= 90 && Math.abs(spot.lon) <= 180
      ? { lat: spot.lat as number, lon: spot.lon as number } : null;
    // A save from before the lab has neither ladder, which reads as level 0:
    // five slots at the plain speed, exactly as a new lab.
    const labSlots = levelOf(value.labSlots, LAB_SLOT_TIERS.length, 0) ?? 0;
    const labSpeed = levelOf(value.labSpeed, LAB_SPEED_TIERS.length, 0) ?? 0;
    return { rocks: value.rocks, lifetime, hold, area, collection: readRockCollection(value.collection),
      harvested, regions, boostUntil: when(value.boostUntil), autoUntil: when(value.autoUntil), flags, stood,
      labSlots, labSpeed };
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
  const regions = { ...save.regions };
  for (const id of added) {
    // The grade still sets how long the ground takes to fill in. It is the
    // last thing the page reads a grade for, and it goes when the judging
    // moves to the server (`docs/SAMPLE_ANALYSIS.md`, 3단계).
    const specimen = specimenOf(id);
    const region = regionOf(id);
    if (region) regions[region] = (regions[region] ?? 0) + 1;
    grown.push({ id, until: now + regrowMs(specimen?.rarity) });
  }
  // What grew back is dropped here, so the list stays the size of a few hours' work.
  const standing = save.harvested.filter(taken => taken.until > now);
  return { ...save, regions, harvested: [...standing, ...grown] };
}
export function harvest(save: MiningSave, id: string, now = Date.now()): MiningSave { return harvestMany(save, [id], now); }

/**
 * Writes down what the lab found, and pays for it.
 *
 * The grade comes from the server, which worked it out from the rock's id;
 * the kind is the page's own and says nothing about worth. A result is
 * handed over once, so this is where the rocks and the catalog grow.
 */
export function collectAnalyses(save: MiningSave,
  results: readonly { id: string; grade: RockRarity }[]): MiningSave {
  if (results.length === 0) return save;
  const collection = { ...save.collection };
  let paid = 0;
  // Read before the collection grows: the row that was whole is what pays.
  const bonus = setPrize(save);
  for (const result of results) {
    if (!isPrized(result.grade)) paid++;
    else paid += Math.round(PRIZE_ROCKS[result.grade] * (1 + bonus));
    const kind = specimenOf(result.id)?.kind;
    if (kind) collection[`${kind}:${result.grade}`] = (collection[`${kind}:${result.grade}`] ?? 0) + 1;
  }
  // `lifetime` counts every rock the Moon has paid, prizes included.
  return { ...save, rocks: save.rocks + paid, lifetime: save.lifetime + paid, collection };
}
export function buyArea(save: MiningSave): MiningSave {
  const next = AREA_TIERS[save.area];
  return !next || save.rocks < next.cost ? save : { ...save, rocks: save.rocks - next.cost, area: save.area + 1 };
}

/** How far apart two rocks stand, in world units. */
export function siteGap(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * MOON_SPHERE_RADIUS;
}

/** The rocks one press drains at this level: the clicked one, then its nearest neighbours. */
export function harvestTargets(level: number, centre: ReturnType<typeof rockSites>[number],
  sites: ReturnType<typeof rockSites>, extra = 0) {
  const limit = areaLimit(level) + extra;
  if (limit <= 1) return [centre];
  const reach = areaRadius(level);
  const distance = (site: typeof centre) => siteGap(site.direction, centre.direction);
  return [centre, ...sites.filter(site => site.id !== centre.id && distance(site) <= reach)
    .sort((a, b) => distance(a) - distance(b)).slice(0, limit - 1)];
}
export function buyHold(save: MiningSave): MiningSave {
  const next = HOLD_TIERS[save.hold];
  return !next || save.rocks < next.cost ? save : { ...save, rocks: save.rocks - next.cost, hold: save.hold + 1 };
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
