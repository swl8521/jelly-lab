import { describe, expect, it } from "vitest";
import { buyHold, buyArea, harvest, harvestMany, harvestTargets, sweep, sweepTargets, goneRocks, pruneHarvest,
  areaLimit, areaRadius, holdDuration, regrowMs, rockCycle, AREA_TIERS, HOLD_TIERS, REGROW_MS, SHARD_VALUE,
  SWEEP_COST, SWEEP_RADIUS, readMiningSave, rockSites } from "./mining";
import { towards } from "../world/moon";
import { bandCount, columnCount } from "./sphereCells";
import { spherePartition } from "./partition";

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
    expect(HOLD_TIERS.map((_, level) => holdDuration(level + 1))).toEqual([1500, 1250, 1000, 750, 500]);
    expect(areaLimit(0)).toBe(1);
    expect(AREA_TIERS.map((_, level) => areaLimit(level + 1))).toEqual([5, 7, 10, 15, 20]);
    // A level past the top, however it got into storage, reads as the top tier.
    expect(holdDuration(99)).toBe(500);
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
    const first = harvestMany(readMiningSave(null), ["a", "b", "b", "c"]);
    expect(first).toMatchObject({ rocks: 3, lifetime: 3 });
    const second = harvestMany(first, ["b", "d"]);
    expect(second).toMatchObject({ rocks: 4, lifetime: 4 });
    expect(harvestMany(second, ["a", "b"])).toBe(second);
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
    const first = harvest(readMiningSave(null), id);
    expect(first.rocks).toBe(1);
    expect(harvest(first, id)).toBe(first);
    const restored = readMiningSave(JSON.stringify(first));
    expect(harvest(restored, id)).toBe(restored);
  });

  it("spends the upgrade cost once, leaving lifetime collection unchanged", () => {
    let save = readMiningSave(null);
    expect(buyHold(save)).toBe(save);
    const cost = HOLD_TIERS[0].cost;
    for (let i = 0; i < cost; i++) save = harvest(save, `rock/${i}`);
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

it("places over a hundred stable rocks inside every cell, including poles and seam", () => {
  const partition = spherePartition();
  for (let band = 0; band < bandCount(); band++) {
    for (let column = 0; column < columnCount(band); column++) {
      const key = `${band}:${column}`;
      const sites = rockSites(key);
      expect(sites.length).toBeGreaterThanOrEqual(110);
      expect(sites.length).toBeLessThanOrEqual(180);
      expect(new Set(sites.map(site => site.id)).size).toBe(sites.length);
      for (const site of sites) expect(partition.keyOf(site.direction)).toBe(key);
    }
  }
  expect(rockSites("17:0")).toEqual(rockSites("17:0"));
  expect(rockSites("17:0")).not.toEqual(rockSites("17:1"));
});

// The sweep item: shards from the rarer finds clear one wide circle at once.
describe("sweep item", () => {
  const sites = rockSites("17:0");
  const pick = (rarity: string, skip = 0) =>
    sites.filter(site => site.specimen.rarity === rarity)[skip];

  it("earns shards from rare finds only, and never from plain material", () => {
    const common = sites.filter(site => site.specimen.rarity === "common").slice(0, 3);
    const earned = harvestMany(readMiningSave(null), common.map(site => site.id));
    expect(earned).toMatchObject({ rocks: 3, shards: 0 });
    const prized = pick("rare");
    const richer = harvestMany(earned, [prized.id]);
    expect(richer.shards).toBe(SHARD_VALUE.rare);
    expect(richer.rocks).toBe(3);
    expect(readMiningSave(JSON.stringify(richer))).toEqual(richer);
    expect(SHARD_VALUE.hero).toBeGreaterThan(SHARD_VALUE.rare);
    expect(SHARD_VALUE.legendary).toBeGreaterThan(SHARD_VALUE.hero);
  });

  it("takes every rock within reach of the view's centre, and nothing beyond it", () => {
    const centre = towards(0, 0);
    const near = { id: "near", direction: towards(0, 1), size: 1, turn: 0, specimen: sites[0].specimen };
    const far = { id: "far", direction: towards(0, 20), size: 1, turn: 0, specimen: sites[0].specimen };
    const taken = sweepTargets(centre, [near, far]);
    expect(taken.map(site => site.id)).toEqual(["near"]);
    expect(sweepTargets(centre, []).length).toBe(0);
    expect(SWEEP_RADIUS).toBeGreaterThan(areaRadius(AREA_TIERS.length));
  });

  it("charges the shards once, and only when the sweep took something", () => {
    const poor = { ...readMiningSave(null), shards: SWEEP_COST - 1 };
    expect(sweep(poor, ["17:0/0"])).toBe(poor);
    const ready = { ...readMiningSave(null), shards: SWEEP_COST + 2 };
    const used = sweep(ready, [sites[0].id, sites[1].id]);
    expect(used.shards).toBe(ready.shards - SWEEP_COST + (SHARD_VALUE[sites[0].specimen.rarity] + SHARD_VALUE[sites[1].specimen.rarity]));
    expect(used.lifetime).toBe(2);
    // Nothing left to take: the shards stay in the purse.
    expect(sweep(used, [sites[0].id])).toBe(used);
    expect(sweep(used, [])).toBe(used);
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
    // Once it is back it is a rock again, and pays again.
    const second = harvest(save, plain[0], start + hold);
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
    for (const id of plain.slice(0, 3)) save = harvest(save, id, start);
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
