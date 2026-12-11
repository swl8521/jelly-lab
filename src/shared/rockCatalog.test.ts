import { expect, it } from "vitest";
import { SPECIMENS, specimenAt, readRockCollection, rarityAt } from "./rockCatalog";
import { buyArea, buyHold, harvestMany, readMiningSave, rockSites } from "./mining";

it("keeps twelve distinct combinations and stable rare deposits", () => {
  expect(new Set(SPECIMENS.map(specimen => specimen.id)).size).toBe(12);
  for (const key of ["0:0", "17:0", "17:67", "33:0"]) {
    const sites = rockSites(key);
    expect(sites.map(site => site.specimen)).toEqual(sites.map((_, i) => specimenAt(key, i, sites.length)));
  }
});

it("makes every catalog combination discoverable across the world", () => {
  const found = new Set<string>();
  for (let column = 0; column < 68; column++) {
    for (const site of rockSites(`17:${column}`)) found.add(site.specimen.id);
  }
  expect([...found].sort()).toEqual(SPECIMENS.map(specimen => specimen.id).sort());
});

it("keeps rare specimens out of spendable materials, and records batch finds once", () => {
  const sites = rockSites("17:0");
  const ordinary = sites.find(site => site.specimen.rarity === "common")!;
  const legendary = Array.from({ length: 68 }, (_, col) => rockSites(`17:${col}`)).flat().find(site => site.specimen.rarity === "legendary")!;
  const save = harvestMany(readMiningSave(null), [ordinary.id, legendary.id, legendary.id]);
  expect(save.rocks).toBe(1);
  expect(save.lifetime).toBe(2);
  expect(save.collection[legendary.specimen.id]).toBe(1);
  expect(Object.values(save.collection).reduce((a, b) => a + b, 0)).toBe(2);
  expect(harvestMany(save, [ordinary.id, legendary.id])).toBe(save);
  expect(readMiningSave(JSON.stringify(save))).toEqual(save);
  const rich = { ...save, rocks: 100, lifetime: 102 };
  expect(buyArea(buyHold(rich)).collection).toEqual(save.collection);
});

it("preserves older progress without inventing historical specimen identities", () => {
  const old = { rocks: 30, lifetime: 40, hold: true, area: true, harvested: ["17:0/3"] };
  expect(readMiningSave(JSON.stringify(old))).toEqual({ ...old, collection: {} });
  expect(readRockCollection({ "basalt:common": 2, "glass:rare": -1, "basalt:legendary": 1.2, unknown: 99 }))
    .toEqual({ "basalt:common": 2 });
});

it("uses mutually exclusive 0.1% legendary and 30% rare intervals", () => {
  expect(rarityAt(0)).toBe("legendary");
  expect(rarityAt(0.0009999)).toBe("legendary");
  expect(rarityAt(0.001)).toBe("rare");
  expect(rarityAt(0.3009999)).toBe("rare");
  expect(rarityAt(0.301)).toBe("common");
  expect(rarityAt(0.99999)).toBe("common");
});
