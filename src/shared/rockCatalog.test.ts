import { expect, it } from "vitest";
import { ROCK_KINDS, SPECIMENS, specimenAt, readRockCollection, rarityAt, wholeGrades } from "./rockCatalog";
import { applyRecord, harvestMany, readMiningSave, rockSites, specimenFound, PRIZE_ROCKS } from "./mining";
import { NO_RECORD } from "./labRoom";
import { bandCount, columnCount } from "./sphereCells";

it("keeps sixteen distinct combinations and stable rare deposits", () => {
  expect(new Set(SPECIMENS.map(specimen => specimen.id)).size).toBe(16);
  for (const key of ["0:0", "17:0", "17:67", "33:0"]) {
    const sites = rockSites(key);
    expect(sites.map(site => site.specimen)).toEqual(sites.map((_, i) => specimenAt(key, i, sites.length)));
  }
});

// Legendary is 0.01%: a couple of dozen rocks on the whole Moon, so a band of
// 68 cells holds every combination below it but rarely a legendary one.
it("makes every combination below legendary discoverable within a few bands", () => {
  const found = new Set<string>();
  // Three bands rather than one: the ground was thinned to a sixth
  // (2026-12-14), and a hero is one rock in two hundred, so a single band no
  // longer holds all four kinds of one.
  for (const band of [16, 17, 18]) {
    for (let column = 0; column < columnCount(band); column++) {
      for (const site of rockSites(`${band}:${column}`)) found.add(site.specimen.id);
    }
  }
  const reachable = SPECIMENS.filter(specimen => specimen.rarity.id !== "legendary").map(specimen => specimen.id);
  expect(reachable.filter(id => !found.has(id))).toEqual([]);
  expect(found.size).toBeGreaterThanOrEqual(reachable.length);
});

it("still leaves a legendary specimen somewhere on the Moon", () => {
  const bands = bandCount();
  let legendary = 0;
  for (let band = 0; band < bands; band++) {
    for (let column = 0; column < columnCount(band); column++) {
      legendary += rockSites(`${band}:${column}`).filter(site => site.specimen.rarity === "legendary").length;
    }
  }
  expect(legendary).toBeGreaterThan(0);
});

it("reads a batch of results as catalog rows, and keeps the save it is written into", () => {
  // Several cells: one holds a couple of dozen rocks, and a rare is one in
  // twenty, so a single cell is a lucky cell rather than a sample.
  const sites = [0, 1, 2, 3, 4, 5, 6, 7].flatMap(column => rockSites(`17:${column}`));
  const ordinary = sites.find(site => site.specimen.rarity === "common")!;
  // A rare rock, not a legendary one: legendary is too thin on the ground to rely on here.
  const prized = sites.find(site => site.specimen.rarity === "rare")!;
  const dug = harvestMany(readMiningSave(null), [ordinary.id, prized.id, prized.id]);
  // What the lab found: the grade is the server's word, the kind is read
  // from the id. The rocks come back in the record (`server/lab.test.mjs`).
  expect(specimenFound({ id: ordinary.id, grade: "common" })).toBe(ordinary.specimen.id);
  expect(specimenFound({ id: prized.id, grade: "rare" })).toBe(prized.specimen.id);
  const paid = 1 + PRIZE_ROCKS.rare;
  const save = applyRecord(dug, {
    ...NO_RECORD, rocks: paid, lifetime: paid,
    collection: { [ordinary.specimen.id]: 1, [prized.specimen.id]: 1 },
  });
  expect(save.collection[prized.specimen.id]).toBe(1);
  expect(Object.values(save.collection).reduce((a: number, b: number) => a + b, 0)).toBe(2);
  expect(harvestMany(save, [ordinary.id, prized.id])).toBe(save);
  expect(readMiningSave(JSON.stringify(save))).toEqual(save);
});

it("preserves older progress without inventing historical specimen identities", () => {
  const old = { rocks: 30, lifetime: 40, hold: true, area: true, harvested: ["17:0/3"] };
  // The mining upgrades are gone (2026-12-14), so an older save's levels are
  // dropped and it holds no shards. Its mined rocks have had long enough to grow
  // back, but what they earned towards a region's name is kept.
  expect(readMiningSave(JSON.stringify(old)))
    .toEqual({
      rocks: 30, lifetime: 40, collection: {}, harvested: [], regions: { "17:0": 1 },
      stood: null, labSlots: 0, labSpeed: 0,
    });
  expect(readRockCollection({ "basalt:common": 2, "glass:rare": -1, "basalt:legendary": 1.2, unknown: 99 }))
    .toEqual({ "basalt:common": 2 });
});

it("uses mutually exclusive 0.01% legendary, 0.5% hero and 5% rare intervals", () => {
  expect(rarityAt(0)).toBe("legendary");
  expect(rarityAt(0.0000999)).toBe("legendary");
  expect(rarityAt(0.0001)).toBe("hero");
  expect(rarityAt(0.0050999)).toBe("hero");
  expect(rarityAt(0.0051)).toBe("rare");
  expect(rarityAt(0.0550999)).toBe("rare");
  expect(rarityAt(0.0551)).toBe("common");
  expect(rarityAt(0.99999)).toBe("common");
});

it("counts a grade's row as whole only when all four kinds are in it", () => {
  const three = Object.fromEntries(ROCK_KINDS.slice(0, 3).map(kind => [`${kind.id}:rare`, 1]));
  expect(wholeGrades(three)).toEqual([]);
  const four = { ...three, [`${ROCK_KINDS[3].id}:rare`]: 1 };
  expect(wholeGrades(four)).toEqual(["rare"]);
  // A record is what counts, so a specimen spent on shards still holds the row.
  expect(wholeGrades({ ...four, [`${ROCK_KINDS[0].id}:rare`]: 7 })).toEqual(["rare"]);
});
