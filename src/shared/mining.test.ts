import { describe, expect, it } from "vitest";
import { buyHold, buyArea, harvest, harvestMany, harvestTargets, HOLD_COST, AREA_COST, readMiningSave, rockSites } from "./mining";
import { towards } from "../world/moon";
import { bandCount, columnCount } from "./sphereCells";
import { spherePartition } from "./partition";

describe("mining progression", () => {
  it("unlocks area collection once, preserves hold and restores older saves", () => {
    const old = readMiningSave(JSON.stringify({ rocks: 80, lifetime: 100, hold: true, harvested: ["old"] }));
    expect(old.area).toBe(false);
    expect(buyArea({ ...old, rocks: AREA_COST - 1 }).area).toBe(false);
    const unlocked = buyArea(old);
    expect(unlocked).toMatchObject({ rocks: 80 - AREA_COST, lifetime: 100, hold: true, area: true });
    expect(buyArea(unlocked)).toBe(unlocked);
    expect(readMiningSave(JSON.stringify(unlocked))).toEqual(unlocked);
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
    expect(harvestTargets(false, sites[0], sites)).toEqual([sites[0]]);
    expect(harvestTargets(true, sites[0], sites.toReversed()).map(site => site.id))
      .toEqual(sites.slice(0, 5).map(site => site.id));
    expect(harvestTargets(true, sites[6], sites)).toEqual([sites[6]]);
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
    for (let i = 0; i < HOLD_COST; i++) save = harvest(save, `rock/${i}`);
    const upgraded = buyHold(save);
    expect(upgraded).toMatchObject({ rocks: 0, lifetime: HOLD_COST, hold: true });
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
