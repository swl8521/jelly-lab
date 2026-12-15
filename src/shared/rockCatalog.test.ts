import { expect, it } from "vitest";
import { ROCK_KINDS, SPECIMENS, kindAt, readRockCollection, wholeGrades } from "./rockCatalog";
import { applyRecord, harvestMany, readMiningSave, rockSites, specimenFound, PRIZE_ROCKS } from "./mining";
import { NO_RECORD } from "./labRoom";
import { bandCount, columnCount } from "./sphereCells";

it("keeps sixteen catalog rows, and reads a rock's kind the same way every time", () => {
  expect(new Set(SPECIMENS.map(specimen => specimen.id)).size).toBe(16);
  for (const key of ["0:0", "17:0", "17:67", "33:0"]) {
    const sites = rockSites(key);
    expect(sites.map(site => site.kind)).toEqual(sites.map((_, i) => kindAt(key, i)));
  }
});

// What grade a rock is, and how many of each the Moon holds, is not something
// this side can work out any more: it is keyed to a secret the server keeps
// (2026-12-14, 3단계). `server/judge.test.mjs` is where those are tested.
it("tells which of the four kinds a rock is, and nothing else about it", () => {
  const kinds = new Set<string>();
  for (let column = 0; column < columnCount(17); column++) {
    for (const site of rockSites(`17:${column}`)) {
      expect(ROCK_KINDS.map(kind => kind.id)).toContain(site.kind);
      // The site says nothing about worth: there is no grade on it at all.
      expect("specimen" in site).toBe(false);
      expect("rarity" in site).toBe(false);
      kinds.add(site.kind);
    }
  }
  // All four turn up within a band, which is what the catalog needs of them.
  expect(kinds.size).toBe(ROCK_KINDS.length);
  expect(bandCount()).toBeGreaterThan(17);
});

it("reads a batch of results as catalog rows, and keeps the save it is written into", () => {
  // Several cells: one holds a couple of dozen rocks, and a rare is one in
  // twenty, so a single cell is a lucky cell rather than a sample.
  const sites = [0, 1, 2, 3, 4, 5, 6, 7].flatMap(column => rockSites(`17:${column}`));
  const ordinary = sites[0];
  const prized = sites.find(site => site.kind !== ordinary.kind)!;
  const dug = harvestMany(readMiningSave(null), [ordinary.id, prized.id, prized.id]);
  // What the lab found: the grade is the server's word, the kind is read
  // from the id. The rocks come back in the record (`server/lab.test.mjs`).
  expect(specimenFound({ id: ordinary.id, grade: "common" })).toBe(`${ordinary.kind}:common`);
  expect(specimenFound({ id: prized.id, grade: "rare" })).toBe(`${prized.kind}:rare`);
  const paid = 1 + PRIZE_ROCKS.rare;
  const save = applyRecord(dug, {
    ...NO_RECORD, rocks: paid, lifetime: paid,
    collection: { [`${ordinary.kind}:common`]: 1, [`${prized.kind}:rare`]: 1 },
  });
  expect(save.collection[`${prized.kind}:rare`]).toBe(1);
  expect(Object.values(save.collection).reduce((a: number, b: number) => a + b, 0)).toBe(2);
  expect(harvestMany(save, [ordinary.id, prized.id])).toBe(save);
  expect(readMiningSave(JSON.stringify(save))).toEqual(save);
});

it("preserves older progress without inventing historical specimen identities", () => {
  const old = { rocks: 30, lifetime: 40, hold: true, area: true, harvested: ["17:0/3"] };
  // The mining upgrades are gone (2026-12-14), so an older save's levels are
  // dropped and it holds no shards. Its mined rocks have had long enough to grow
  // back, but what they dug in each region is kept, for the map's glow. Names
  // are earned by standing now (2026-12-15), so this one has opened none.
  expect(readMiningSave(JSON.stringify(old)))
    .toEqual({
      rocks: 30, lifetime: 40, collection: {}, harvested: [], regions: { "17:0": 1 },
      named: [], stood: null, labSlots: 0, labSpeed: 0,
    });
  expect(readRockCollection({ "basalt:common": 2, "glass:rare": -1, "basalt:legendary": 1.2, unknown: 99 }))
    .toEqual({ "basalt:common": 2 });
});

it("counts a grade's row as whole only when all four kinds are in it", () => {
  const three = Object.fromEntries(ROCK_KINDS.slice(0, 3).map(kind => [`${kind.id}:rare`, 1]));
  expect(wholeGrades(three)).toEqual([]);
  const four = { ...three, [`${ROCK_KINDS[3].id}:rare`]: 1 };
  expect(wholeGrades(four)).toEqual(["rare"]);
  // A record is what counts, so a specimen spent on shards still holds the row.
  expect(wholeGrades({ ...four, [`${ROCK_KINDS[0].id}:rare`]: 7 })).toEqual(["rare"]);
});
