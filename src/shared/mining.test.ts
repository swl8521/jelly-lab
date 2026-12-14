import { describe, expect, it } from "vitest";
import { buyHold, buyArea, collectAnalyses, harvest, harvestMany, harvestTargets, goneRocks, pruneHarvest,
  specimenOf, type MiningSave,
  areaLimit, areaRadius, holdDuration, regrowMs, rockCycle, AREA_TIERS, HOLD_TIERS, REGROW_MS, PRIZE_ROCKS,
  readMiningSave, rockSites,
  ITEMS, MOST_FLAGS, TRAVEL_COST, autoPressing, boosting, buyTimed, plantFlag, pressDuration, refillRegion,
  travelTo, pullFlag, overtaken, setReach, setPrize, stand, wholeGrade } from "./mining";
import { ROCK_KINDS } from "./rockCatalog";
import { towards } from "../world/moon";
import { bandCount, columnCount } from "./sphereCells";
import { spherePartition } from "./partition";

/**
 * Mining a rock and collecting what the lab found, as one step.
 *
 * Since 2026-12-14 those are two halves: the ground gives an unidentified
 * sample and the analysis pays for it. Tests that are about the money say
 * so with this; tests that are about the ground use `harvestMany` alone.
 */
function mineAndCollect(save: MiningSave, ids: readonly string[], now?: number): MiningSave {
  const dug = harvestMany(save, ids, now);
  if (dug === save) return save;
  // The same rule `harvestMany` uses: a rock still in its hole gives nothing.
  const known = goneRocks(save, now ?? Date.now());
  const mined = [...new Set(ids)].filter(id => !known.has(id));
  return collectAnalyses(dug, mined.map(id => ({ id, grade: specimenOf(id)?.rarity ?? "common" })));
}

describe("mining progression", () => {
  it("reads a flag from an older save as the first level and keeps buying from there", () => {
    const old = readMiningSave(JSON.stringify({ rocks: 80, lifetime: 100, hold: true, harvested: ["old"] }));
    expect(old).toMatchObject({ hold: 1, area: 0 });
    const first = AREA_TIERS[0].cost;
    expect(buyArea({ ...old, rocks: first - 1 }).area).toBe(0);
    const unlocked = buyArea(old);
    expect(unlocked).toMatchObject({ rocks: 80 - first, lifetime: 100, hold: 1, area: 1 });
    expect(readMiningSave(JSON.stringify(unlocked))).toEqual(unlocked);
  });

  it("climbs each ladder one level at a time and stops at the top", () => {
    let save = { ...readMiningSave(null), rocks: 100_000 };
    const spent = (tiers: readonly { cost: number }[]) => tiers.reduce((sum, tier) => sum + tier.cost, 0);
    for (let level = 1; level <= HOLD_TIERS.length; level++) {
      save = buyHold(save);
      expect(save.hold).toBe(level);
    }
    expect(buyHold(save)).toBe(save);
    for (let level = 1; level <= AREA_TIERS.length; level++) {
      save = buyArea(save);
      expect(save.area).toBe(level);
    }
    expect(buyArea(save)).toBe(save);
    expect(save.rocks).toBe(100_000 - spent(HOLD_TIERS) - spent(AREA_TIERS));
    expect(save.lifetime).toBe(0);
  });

  it("reaches further with each level, so a rock outside the first radius joins later", () => {
    const rock = (lon: number, index: number) => ({
      specimen: { kind: "basalt" as const, rarity: "common" as const, id: "basalt:common" as const },
      id: `rock/${index}`, direction: towards(0, lon), size: 1, turn: 0,
    });
    // One degree of longitude is about 3.03 units: outside level 2's 2.6, inside level 3's 3.1.
    const pair = [rock(0, 0), rock(1, 1)];
    expect(areaRadius(2)).toBeLessThan(3.03);
    expect(areaRadius(3)).toBeGreaterThan(3.03);
    expect(harvestTargets(2, pair[0], pair)).toEqual([pair[0]]);
    expect(harvestTargets(3, pair[0], pair)).toEqual(pair);
    expect(AREA_TIERS.map(tier => tier.radius)).toEqual([2.2, 2.6, 3.1, 3.8, 4.4]);
    expect(areaRadius(0)).toBe(areaRadius(1));
  });

  it("shortens the press and widens the reach with every level", () => {
    expect(holdDuration(0)).toBe(0);
    // Five presses to a rock, so 5.0s down to 3.0s of mining (2026-12-14).
    expect(HOLD_TIERS.map((_, level) => holdDuration(level + 1))).toEqual([1000, 900, 800, 700, 600]);
    expect(areaLimit(0)).toBe(1);
    expect(AREA_TIERS.map((_, level) => areaLimit(level + 1))).toEqual([5, 7, 10, 15, 20]);
    // A level past the top, however it got into storage, reads as the top tier.
    expect(holdDuration(99)).toBe(600);
    expect(areaLimit(99)).toBe(20);
  });

  it("keeps a stored level, clamps one past the top and rejects nonsense", () => {
    const base = { rocks: 1, lifetime: 1, harvested: [] };
    expect(readMiningSave(JSON.stringify({ ...base, hold: 3, area: 2 }))).toMatchObject({ hold: 3, area: 2 });
    expect(readMiningSave(JSON.stringify({ ...base, hold: 99, area: 99 })))
      .toMatchObject({ hold: HOLD_TIERS.length, area: AREA_TIERS.length });
    for (const broken of [{ hold: -1 }, { hold: 1.5 }, { hold: "3" }, { hold: 1, area: -2 }]) {
      expect(readMiningSave(JSON.stringify({ ...base, ...broken }))).toEqual(readMiningSave(null));
    }
  });

  it("counts unique new rocks in one batch and never regrants mined rocks", () => {
    const first = mineAndCollect(readMiningSave(null), ["a", "b", "b", "c"]);
    expect(first).toMatchObject({ rocks: 3, lifetime: 3 });
    const second = mineAndCollect(first, ["b", "d"]);
    expect(second).toMatchObject({ rocks: 4, lifetime: 4 });
    expect(harvestMany(second, ["a", "b"])).toBe(second);
  });

  it("gives a sample rather than money, until the lab says what it was", () => {
    const dug = harvestMany(readMiningSave(null), ["17:0/1", "17:0/2"]);
    // The hole is here and the region's tally has grown; the wallet has not.
    expect(dug.harvested.map(taken => taken.id)).toEqual(["17:0/1", "17:0/2"]);
    expect(dug.regions["17:0"]).toBe(2);
    expect(dug.rocks).toBe(0);
    expect(dug.lifetime).toBe(0);
    expect(dug.collection).toEqual({});

    // What the lab found is what pays, and the grade is the lab's to say.
    const paid = collectAnalyses(dug, [
      { id: "17:0/1", grade: "common" },
      { id: "17:0/2", grade: "hero" },
    ]);
    expect(paid.rocks).toBe(1 + PRIZE_ROCKS.hero);
    expect(paid.lifetime).toBe(paid.rocks);
    // The kind is the page's own; the grade came back from the server.
    expect(paid.collection[`${specimenOf("17:0/2")!.kind}:hero`]).toBe(1);
  });

  it("collects only the clicked rock before unlock and up to five nearby rocks afterwards", () => {
    const sites = [0, .1, .2, .3, .4, .5, 3].map((lon, i) => ({
      specimen: { kind: "basalt" as const, rarity: "common" as const, id: "basalt:common" as const },
      id: `rock/${i}`, direction: towards(0, lon), size: 1, turn: 0,
    }));
    expect(harvestTargets(0, sites[0], sites)).toEqual([sites[0]]);
    expect(harvestTargets(1, sites[0], sites.toReversed()).map(site => site.id))
      .toEqual(sites.slice(0, 5).map(site => site.id));
    expect(harvestTargets(1, sites[6], sites)).toEqual([sites[6]]);
    // A later level takes more of the same sorted list; the seventh rock is far away.
    expect(harvestTargets(2, sites[0], sites).map(site => site.id)).toEqual(sites.slice(0, 6).map(site => site.id));
    expect(harvestTargets(5, sites[0], sites).map(site => site.id)).toEqual(sites.slice(0, 6).map(site => site.id));
  });
  it("collects once per persistent rock and retains depletion after reload", () => {
    const id = rockSites("17:0").find(site => site.specimen.rarity === "common")!.id;
    const first = mineAndCollect(readMiningSave(null), [id]);
    expect(first.rocks).toBe(1);
    expect(harvest(first, id)).toBe(first);
    const restored = readMiningSave(JSON.stringify(first));
    expect(harvest(restored, id)).toBe(restored);
  });

  it("spends the upgrade cost once, leaving lifetime collection unchanged", () => {
    let save = readMiningSave(null);
    expect(buyHold(save)).toBe(save);
    const cost = HOLD_TIERS[0].cost;
    for (let i = 0; i < cost; i++) save = mineAndCollect(save, [`rock/${i}`]);
    const upgraded = buyHold(save);
    expect(upgraded).toMatchObject({ rocks: 0, lifetime: cost, hold: 1 });
    expect(buyHold(upgraded)).toBe(upgraded);
    expect(readMiningSave(JSON.stringify(upgraded))).toEqual(upgraded);
  });

  it("migrates existing inventory once and safely handles malformed storage", () => {
    const legacy = JSON.stringify({ rooms: {}, inventory: { olivine: 10, pyroxene: 20 } });
    expect(readMiningSave(null, legacy)).toMatchObject({ rocks: 30, lifetime: 30 });
    const spent = buyHold(readMiningSave(null, legacy));
    expect(readMiningSave(JSON.stringify(spent), legacy).rocks).toBe(5);
    expect(readMiningSave("null")).toEqual(readMiningSave(null));
    expect(readMiningSave('{"rocks":-1}')).toEqual(readMiningSave(null));
  });
});

it("places a few dozen stable rocks inside every cell, including poles and seam", () => {
  const partition = spherePartition();
  for (let band = 0; band < bandCount(); band++) {
    for (let column = 0; column < columnCount(band); column++) {
      const key = `${band}:${column}`;
      const sites = rockSites(key);
      expect(sites.length).toBeGreaterThanOrEqual(18);
      expect(sites.length).toBeLessThanOrEqual(34);
      expect(new Set(sites.map(site => site.id)).size).toBe(sites.length);
      for (const site of sites) expect(partition.keyOf(site.direction)).toBe(key);
    }
  }
  expect(rockSites("17:0")).toEqual(rockSites("17:0"));
  expect(rockSites("17:0")).not.toEqual(rockSites("17:1"));
});

// Shards: what the rarer finds pay, since they are no use as material.
describe("what a prized rock pays", () => {
  const sites = rockSites("17:0");
  const pick = (rarity: string, skip = 0) =>
    sites.filter(site => site.specimen.rarity === rarity)[skip];

  it("pays a plain rock for material and its grade's own count for a prized find", () => {
    const common = sites.filter(site => site.specimen.rarity === "common").slice(0, 3);
    const earned = mineAndCollect(readMiningSave(null), common.map(site => site.id));
    expect(earned.rocks).toBe(3);
    const prized = pick("rare");
    const richer = mineAndCollect(earned, [prized.id]);
    expect(richer.rocks).toBe(3 + PRIZE_ROCKS.rare);
    // `lifetime` counts what the Moon paid, prizes included: it can never sit
    // below `rocks`, or the save is read as broken and thrown away.
    expect(richer.lifetime).toBe(richer.rocks);
    expect(readMiningSave(JSON.stringify(richer))).toEqual(richer);
    expect(PRIZE_ROCKS.hero).toBeGreaterThan(PRIZE_ROCKS.rare);
    expect(PRIZE_ROCKS.legendary).toBeGreaterThan(PRIZE_ROCKS.hero);
  });

  it("drops the shards a save was keeping, since nothing is paid in them now", () => {
    const old = { ...readMiningSave(null), rocks: 20, lifetime: 20, shards: 12 };
    const read = readMiningSave(JSON.stringify(old));
    expect(read.rocks).toBe(20);
    expect("shards" in read).toBe(false);
  });

  it("lifts a save's gathered count to its rocks instead of throwing it away", () => {
    const broken = { ...readMiningSave(null), rocks: 900, lifetime: 500 };
    const read = readMiningSave(JSON.stringify(broken));
    expect(read.rocks).toBe(900);
    expect(read.lifetime).toBe(900);
  });
});

// A mined rock is gone for a while, not for good - and it comes back elsewhere.
describe("rocks growing back", () => {
  const sites = rockSites("17:0");
  const plain = sites.filter(site => site.specimen.rarity === "common").map(site => site.id);
  const prized = sites.find(site => site.specimen.rarity !== "common")!;

  it("keeps a rock out of the ground for its grade's time, then puts it back", () => {
    const start = 1_000_000;
    const hold = REGROW_MS.common;
    const save = harvest(readMiningSave(null), plain[0], start);
    expect([...goneRocks(save, start)]).toEqual([plain[0]]);
    expect([...goneRocks(save, start + hold - 1)]).toEqual([plain[0]]);
    expect([...goneRocks(save, start + hold)]).toEqual([]);
    // Mining it again before it is back earns nothing.
    expect(harvest(save, plain[0], start + 10)).toBe(save);
    // Once it is back it is a rock again, and gives a sample again.
    const second = mineAndCollect(mineAndCollect(readMiningSave(null), [plain[0]], start), [plain[0]], start + hold);
    expect(second.rocks).toBe(2);
    expect(second.lifetime).toBe(2);
    expect(second.harvested).toEqual([{ id: plain[0], until: start + 2 * hold }]);
  });

  it("makes the Moon slower to replace the rarer grades", () => {
    expect(regrowMs("common")).toBe(2 * 60 * 60_000);
    expect(regrowMs("rare")).toBe(3 * 60 * 60_000);
    expect(regrowMs("hero")).toBe(5 * 60 * 60_000);
    expect(regrowMs("legendary")).toBe(12 * 60 * 60_000);
    const start = 1_000_000;
    const save = harvest(readMiningSave(null), prized.id, start);
    const hold = regrowMs(prized.specimen.rarity);
    expect(hold).toBeGreaterThan(REGROW_MS.common);
    expect([...goneRocks(save, start + REGROW_MS.common)]).toEqual([prized.id]);
    expect([...goneRocks(save, start + hold)]).toEqual([]);
  });

  it("stands a regrown rock somewhere else, never in the hole it left", () => {
    const start = 1_000_000;
    const before = rockSites("17:0", start);
    expect(rockSites("17:0", start + 1000)).toBe(before);
    const after = rockSites("17:0", start + REGROW_MS.common);
    // The same rocks, in the same order, of the same grades.
    expect(after.map(site => site.id)).toEqual(before.map(site => site.id));
    expect(after.map(site => site.specimen.id)).toEqual(before.map(site => site.specimen.id));
    // Standing somewhere new: every common rock has moved.
    const moved = after.filter((site, index) =>
      site.specimen.rarity === "common" && site.direction.x !== before[index].direction.x);
    expect(moved).toHaveLength(after.filter(site => site.specimen.rarity === "common").length);
    // A rarer rock keeps its place until its own clock comes round.
    const stillThere = after.find(site => site.specimen.rarity === "legendary" || site.specimen.rarity === "hero");
    if (stillThere) {
      const was = before.find(site => site.id === stillThere.id)!;
      expect(stillThere.direction).toEqual(was.direction);
    }
    expect(rockCycle(start)).not.toBe(rockCycle(start + REGROW_MS.legendary));
  });

  it("forgets what has grown back, but never what a region has given", () => {
    const start = 1_000_000;
    let save = readMiningSave(null);
    for (const id of plain.slice(0, 3)) save = mineAndCollect(save, [id], start);
    expect(save.regions["17:0"]).toBe(3);
    expect(pruneHarvest(save, start + 1)).toBe(save);
    const grown = pruneHarvest(save, start + REGROW_MS.common);
    expect(grown.harvested).toEqual([]);
    // The tally that earns a region its name is untouched.
    expect(grown.regions["17:0"]).toBe(3);
    expect(grown.lifetime).toBe(3);
    expect(readMiningSave(JSON.stringify(grown))).toEqual(grown);
  });

  it("drops what has grown back as it writes the next rock down", () => {
    const start = 1_000_000;
    const first = harvest(readMiningSave(null), plain[0], start);
    const later = harvest(first, plain[1], start + REGROW_MS.common + 1);
    expect(later.harvested).toEqual([{ id: plain[1], until: start + 2 * REGROW_MS.common + 1 }]);
  });
});

// Plain rocks have somewhere to go once both ladders are bought.
describe("the items", () => {
  const sites = rockSites("17:0");
  const plain = sites.filter(site => site.specimen.rarity === "common").map(site => site.id);
  const prized = sites.find(site => site.specimen.rarity !== "common")!.id;
  const rich = (rocks: number) => ({ ...readMiningSave(null), rocks, lifetime: rocks });

  it("adds a second boost to the end of the first rather than wasting it", () => {
    const start = 1_000_000;
    const save = buyTimed(rich(2_500), "boost", start);
    expect(save.rocks).toBe(2_500 - ITEMS.boost.cost);
    expect(boosting(save, start)).toBe(true);
    expect(boosting(save, start + ITEMS.boost.lasts)).toBe(false);
    const again = buyTimed(save, "boost", start + 60_000);
    expect(again.boostUntil).toBe(save.boostUntil + ITEMS.boost.lasts);
    // Too few rocks buys nothing at all.
    expect(buyTimed(rich(10), "boost", start)).toEqual(rich(10));
  });

  it("keeps a click pressed for the five minutes the auto item lasts", () => {
    const start = 2_000_000;
    const save = buyTimed(rich(1_200), "auto", start);
    expect(save.rocks).toBe(1_200 - ITEMS.auto.cost);
    expect(autoPressing(save, start)).toBe(true);
    expect(autoPressing(save, start + ITEMS.auto.lasts - 1)).toBe(true);
    expect(autoPressing(save, start + ITEMS.auto.lasts)).toBe(false);
    // It is its own clock: buying one does not light the other.
    expect(boosting(save, start)).toBe(false);
    expect(autoPressing(buyTimed(rich(1_200), "boost", start), start)).toBe(false);
    // Too few rocks buys nothing at all.
    expect(buyTimed(rich(10), "auto", start)).toEqual(rich(10));
  });

  it("halves a press while the boost runs, and never goes below a quarter second", () => {
    const start = 1_000_000;
    const top = { ...rich(5_000), hold: HOLD_TIERS.length };
    expect(pressDuration(top, start)).toBe(holdDuration(HOLD_TIERS.length));
    const boosted = buyTimed(top, "boost", start);
    expect(boosting(boosted, start)).toBe(true);
    expect(pressDuration(boosted, start)).toBe(Math.max(250, holdDuration(HOLD_TIERS.length) / 2));
    expect(pressDuration(boosted, start + ITEMS.boost.lasts)).toBe(holdDuration(HOLD_TIERS.length));
    // At the first level the press is a second, so the boost is a real 500ms.
    expect(pressDuration({ ...boosted, hold: 1 }, start)).toBe(500);
  });

  it("stands this region's plain rocks up again, and leaves the room's alone", () => {
    const start = 1_000_000;
    let save = { ...rich(5_000) };
    for (const id of plain.slice(0, 3)) save = harvest(save, id, start);
    save = harvest(save, prized, start);
    expect(goneRocks(save, start).size).toBe(4);
    const filled = refillRegion(save, "17:0", start);
    expect(filled.rocks).toBe(save.rocks - ITEMS.refill.cost + 0);
    // Only the rare one is still out of the ground.
    expect([...goneRocks(filled, start)]).toEqual([prized]);
    // Nothing of this region is gone, so there is nothing to pay for.
    expect(refillRegion(filled, "0:0", start)).toBe(filled);
    expect(refillRegion(save, "17:0", start + REGROW_MS.legendary)).toBe(save);
    expect(refillRegion({ ...save, rocks: 10 }, "17:0", start)).toEqual({ ...save, rocks: 10 });
  });

  it("plants a flag on a region once, and keeps the list short", () => {
    const save = plantFlag(rich(5_000), "17:0");
    expect(save.flags).toEqual(["17:0"]);
    expect(save.rocks).toBe(5_000 - ITEMS.flag.cost);
    // The same region twice buys nothing, and neither does nonsense.
    expect(plantFlag(save, "17:0")).toBe(save);
    expect(plantFlag(save, "away")).toBe(save);
    expect(plantFlag({ ...save, rocks: 10 }, "0:0")).toEqual({ ...save, rocks: 10 });
    const many = { ...rich(500_000), flags: Array.from({ length: MOST_FLAGS }, (_, at) => `${at}:0`) };
    expect(plantFlag(many, "17:3")).toBe(many);
  });

  it("reads the items out of an older save as nothing bought", () => {
    const old = readMiningSave(JSON.stringify({ rocks: 80, lifetime: 120, hold: 1, area: 0, harvested: [] }));
    expect(old.boostUntil).toBe(0);
    expect(old.autoUntil).toBe(0);
    expect(old.flags).toEqual([]);
    // And a save with nonsense in those fields reads the same way.
    const odd = readMiningSave(JSON.stringify({ rocks: 1, lifetime: 1, hold: 0, area: 0, harvested: [],
      boostUntil: -5, flags: ["17:0", "away", 7] }));
    expect(odd.boostUntil).toBe(0);
    expect(odd.flags).toEqual(["17:0"]);
  });
});

describe("travelling to a planted flag", () => {
  const rich = (rocks: number) => ({ ...readMiningSave(null), rocks, lifetime: rocks });

  it("charges the trip, and only to a flag of one's own", () => {
    const planted = plantFlag(rich(ITEMS.flag.cost + TRAVEL_COST), "17:0");
    const gone = travelTo(planted, "17:0");
    expect(gone.rocks).toBe(planted.rocks - TRAVEL_COST);
    expect(gone.flags).toEqual(["17:0"]);
    // A region nobody has staked is not a place to jump to.
    expect(travelTo(planted, "18:0")).toBe(planted);
  });

  it("does nothing at all when the rocks are short", () => {
    const planted = plantFlag(rich(ITEMS.flag.cost + TRAVEL_COST - 1), "17:0");
    expect(travelTo(planted, "17:0")).toBe(planted);
  });
});

describe("what a whole catalog row pays", () => {
  const rowOf = (rarity: string) =>
    Object.fromEntries(ROCK_KINDS.map(kind => [`${kind.id}:${rarity}`, 1]));
  const withRow = (rarity: string) => ({ ...readMiningSave(null), collection: rowOf(rarity) });

  it("pays nothing while no row is whole", () => {
    const empty = readMiningSave(null);
    expect(wholeGrade(empty, "common")).toBe(false);
    expect(setReach(empty)).toBe(0);
    expect(setPrize(empty)).toBe(0);
  });

  it("adds a rock to a press for the common row, and a tenth of a prize for the rare one", () => {
    expect(setReach(withRow("common"))).toBe(1);
    expect(setPrize(withRow("common"))).toBe(0);
    expect(setPrize(withRow("rare"))).toBeCloseTo(0.1);
  });

  it("takes a tenth off the press for the hero row", () => {
    const plain = { ...readMiningSave(null), hold: 1 };
    const hero = { ...plain, collection: rowOf("hero") };
    expect(pressDuration(hero, 0)).toBe(Math.round(pressDuration(plain, 0) * 0.9));
  });

  it("takes another tenth off the press for the legendary row", () => {
    // It used to pay in a glow on the prized rocks. With the grades hidden
    // until the analysis says otherwise, that reward would have been the
    // one thing on screen giving the answer away.
    const plain = { ...readMiningSave(null), hold: 1 };
    const both = { ...plain, collection: { ...rowOf("hero"), ...rowOf("legendary") } };
    expect(pressDuration(both, 0)).toBe(Math.round(Math.round(pressDuration(plain, 0) * 0.9) * 0.9));
  });

  it("pays the rare row's tenth on every prized rock it takes", () => {
    const sites = rockSites("17:0");
    const rare = sites.find(site => site.specimen.rarity === "rare")!;
    const plain = mineAndCollect(readMiningSave(null), [rare.id]);
    const paid = mineAndCollect(withRow("rare"), [rare.id]);
    expect(paid.rocks).toBe(Math.round(PRIZE_ROCKS.rare * 1.1));
    expect(paid.rocks).toBeGreaterThan(plain.rocks);
  });
});

it("pulls a flag back down, without paying anything back", () => {
  const rich = { ...readMiningSave(null), rocks: ITEMS.flag.cost, lifetime: ITEMS.flag.cost };
  const planted = plantFlag(rich, "17:0");
  const pulled = pullFlag(planted, "17:0");
  expect(pulled.flags).toEqual([]);
  expect(pulled.rocks).toBe(planted.rocks);
  // Nothing to pull is nothing done, so the caller can tell by identity.
  expect(pullFlag(pulled, "17:0")).toBe(pulled);
});

describe("remembering where the view stands", () => {
  it("starts out saying nothing, so an old save opens at the landing site", () => {
    expect(readMiningSave(null).stood).toBe(null);
    expect(readMiningSave(JSON.stringify({ rocks: 3, lifetime: 3, harvested: [] })).stood).toBe(null);
  });

  it("writes a move, and lets a step of a few metres pass", () => {
    const moved = stand(readMiningSave(null), 12.5, -40.25);
    expect(moved.stood).toEqual({ lat: 12.5, lon: -40.25 });
    // Under a hundredth of a degree is the same spot; it must not write again.
    expect(stand(moved, 12.505, -40.252)).toBe(moved);
    expect(stand(moved, 12.6, -40.25).stood).toEqual({ lat: 12.6, lon: -40.25 });
  });

  it("reads a stored spot back, and refuses one off the globe", () => {
    const save = { rocks: 0, lifetime: 0, hold: 0, harvested: [], stood: { lat: 12.5, lon: -40.25 } };
    expect(readMiningSave(JSON.stringify(save)).stood).toEqual({ lat: 12.5, lon: -40.25 });
    expect(readMiningSave(JSON.stringify({ ...save, stood: { lat: 91, lon: 0 } })).stood).toBe(null);
    expect(readMiningSave(JSON.stringify({ ...save, stood: "home" })).stood).toBe(null);
  });
});

describe("a second tab writing over the first", () => {
  const atLifetime = (lifetime: number) => ({ ...readMiningSave(null), rocks: lifetime, lifetime });

  it("knows a stored save that has mined more", () => {
    const mine = atLifetime(40);
    expect(overtaken(JSON.stringify(atLifetime(90)), mine)).toBe(true);
    // The same or behind is this tab's own work, or news it already has.
    expect(overtaken(JSON.stringify(atLifetime(40)), mine)).toBe(false);
    expect(overtaken(JSON.stringify(atLifetime(3)), mine)).toBe(false);
  });

  it("lets the first write through, and is not fooled by junk", () => {
    expect(overtaken(null, atLifetime(0))).toBe(false);
    expect(overtaken("not json at all", atLifetime(0))).toBe(false);
    // Spending rocks lowers the balance but never the count ever mined.
    expect(overtaken(JSON.stringify({ rocks: 0, lifetime: 40 }), atLifetime(40))).toBe(false);
  });
});
