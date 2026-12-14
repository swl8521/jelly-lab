import { describe, expect, it } from "vitest";
import { applyRecord, harvest, harvestMany, goneRocks, pruneHarvest,
  specimenFound, kindOf, type MiningSave,
  rockCycle, REGROW_MS, PRIZE_ROCKS,
  readMiningSave, rockSites,
  labSlots, labSpeed, LAB_BASE_SLOTS, LAB_SLOT_TIERS, LAB_SPEED_TIERS,
  givesWay, overtaken, setSlots, setSpeed, setPrize, stand, wholeGrade } from "./mining";
import { NO_RECORD } from "./labRoom";
import { ROCK_KINDS } from "./rockCatalog";
import { bandCount, columnCount } from "./sphereCells";
import { spherePartition } from "./partition";

/**
 * What the lab would pay, as this browser's copy of the record.
 *
 * The paying itself is the server's (`server/lab.mjs`, and
 * `server/lab.test.mjs` tests it): what a page can do is take the record the
 * answer carries, so the tests that are about the save say so with this.
 */
function paid(save: MiningSave, rocks: number, collection: MiningSave["collection"] = {}): MiningSave {
  return applyRecord(save, {
    ...NO_RECORD,
    rocks: save.rocks + rocks, lifetime: save.lifetime + rocks,
    collection: { ...save.collection, ...collection },
    regions: save.regions,
    labSlots: save.labSlots, labSpeed: save.labSpeed,
  });
}

describe("mining progression", () => {
  it("keeps both ladders in rising order, as the panel draws them", () => {
    // Climbing them is the lab's now (`server/lab.test.mjs`). What is here is
    // the table the buttons are drawn from: a rung must cost more than the
    // one below it and give more than it, or the panel reads as a mistake.
    const rising = (numbers: readonly number[]) => numbers.every((one, at) => at === 0 || one > numbers[at - 1]);
    expect(rising(LAB_SLOT_TIERS.map(tier => tier.cost))).toBe(true);
    expect(rising(LAB_SLOT_TIERS.map(tier => tier.slots))).toBe(true);
    expect(rising(LAB_SPEED_TIERS.map(tier => tier.cost))).toBe(true);
    expect(rising(LAB_SPEED_TIERS.map(tier => -tier.speed))).toBe(true);
    expect(LAB_SLOT_TIERS[0].slots).toBeGreaterThan(LAB_BASE_SLOTS);
  });

  it("opens a slot and shortens the wait with every lab level", () => {
    const base = readMiningSave(null);
    expect(labSlots(base)).toBe(LAB_BASE_SLOTS);
    expect(labSpeed(base)).toBe(1);
    expect(LAB_SLOT_TIERS.map((_, level) => labSlots({ ...base, labSlots: level + 1 })))
      .toEqual([6, 7, 8, 10, 12]);
    expect(LAB_SPEED_TIERS.map((_, level) => labSpeed({ ...base, labSpeed: level + 1 })))
      .toEqual([0.9, 0.8, 0.7, 0.55, 0.4]);
    // The catalog's common row adds a slot on top of whatever was bought.
    expect(labSlots({ ...base, collection: Object.fromEntries(ROCK_KINDS.map(kind => [`${kind.id}:common`, 1])) }))
      .toBe(LAB_BASE_SLOTS + 1);
  });

  it("keeps a stored lab level, clamps one past the top and rejects nonsense", () => {
    const base = { rocks: 1, lifetime: 1, harvested: [] };
    expect(readMiningSave(JSON.stringify({ ...base, labSlots: 3, labSpeed: 2 })))
      .toMatchObject({ labSlots: 3, labSpeed: 2 });
    expect(readMiningSave(JSON.stringify({ ...base, labSlots: 99, labSpeed: 99 })))
      .toMatchObject({ labSlots: LAB_SLOT_TIERS.length, labSpeed: LAB_SPEED_TIERS.length });
    for (const broken of [{ labSlots: -1 }, { labSlots: 1.5 }, { labSlots: "3" }, { labSlots: 1, labSpeed: -2 }]) {
      expect(readMiningSave(JSON.stringify({ ...base, ...broken }))).toEqual(readMiningSave(null));
    }
  });

  it("digs each rock's hole once in a batch, and never digs a standing hole again", () => {
    const first = harvestMany(readMiningSave(null), ["a", "b", "b", "c"]);
    expect(first.harvested.map(taken => taken.id)).toEqual(["a", "b", "c"]);
    const second = harvestMany(first, ["b", "d"]);
    expect(second.harvested.map(taken => taken.id)).toEqual(["a", "b", "c", "d"]);
    expect(harvestMany(second, ["a", "b"])).toBe(second);
  });

  it("gives a sample rather than money, and leaves the wallet to the lab", () => {
    const dug = harvestMany(readMiningSave(null), ["17:0/1", "17:0/2"]);
    // The hole is the page's. Everything a hole is worth is the lab's, and
    // the region's tally is counted when the lab takes the sample.
    expect(dug.harvested.map(taken => taken.id)).toEqual(["17:0/1", "17:0/2"]);
    expect(dug.regions).toEqual({});
    expect(dug.rocks).toBe(0);
    expect(dug.lifetime).toBe(0);
    expect(dug.collection).toEqual({});

    // What a result turned out to be, for the notice the page shows. The
    // grade came from the server; the kind is read from the id, and the kind
    // is the only thing about a rock this side can read at all.
    expect(specimenFound({ id: "17:0/2", grade: "hero" }))
      .toBe(`${kindOf("17:0/2")}:hero`);
    expect(specimenFound({ id: "not-a-rock", grade: "hero" })).toBe(null);
  });

  it("takes the record the lab sends, and keeps its own holes", () => {
    const dug = harvestMany(readMiningSave(null), ["17:0/1"]);
    const told = applyRecord(dug, {
      ...NO_RECORD, rocks: 40, lifetime: 60,
      collection: { "basalt:rare": 2 }, regions: { "17:0": 3 }, labSlots: 1, labSpeed: 2,
    });
    expect(told).toMatchObject({ rocks: 40, lifetime: 60, labSlots: 1, labSpeed: 2 });
    expect(told.regions).toEqual({ "17:0": 3 });
    expect(told.harvested).toEqual(dug.harvested);
    // The same record again changes nothing, so nothing is written again.
    expect(applyRecord(told, {
      ...NO_RECORD, rocks: 40, lifetime: 60,
      collection: { "basalt:rare": 2 }, regions: { "17:0": 3 }, labSlots: 1, labSpeed: 2,
    })).toBe(told);
    expect(readMiningSave(JSON.stringify(told))).toEqual(told);
  });

  it("digs a standing hole once, and still knows it after a reload", () => {
    const id = rockSites("17:0")[0].id;
    const first = harvest(readMiningSave(null), id);
    expect(harvest(first, id)).toBe(first);
    const restored = readMiningSave(JSON.stringify(first));
    expect(harvest(restored, id)).toBe(restored);
  });

  it("migrates existing inventory once and safely handles malformed storage", () => {
    const legacy = JSON.stringify({ rooms: {}, inventory: { olivine: 10, pyroxene: 20 } });
    expect(readMiningSave(null, legacy)).toMatchObject({ rocks: 30, lifetime: 30 });
    // Once the migrated save is stored, the legacy inventory is never added again.
    const rich = { ...readMiningSave(null, legacy), rocks: 500, lifetime: 500 };
    expect(readMiningSave(JSON.stringify(rich), legacy).rocks).toBe(500);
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
  it("keeps the table a prized find is paid from, in the order it is paid in", () => {
    // The paying is the lab's (`server/lab.test.mjs` holds the two tables to
    // each other). What a page still does is draw these numbers.
    expect(PRIZE_ROCKS.hero).toBeGreaterThan(PRIZE_ROCKS.rare);
    expect(PRIZE_ROCKS.legendary).toBeGreaterThan(PRIZE_ROCKS.hero);
    const richer = paid(readMiningSave(null), PRIZE_ROCKS.rare, { "basalt:rare": 1 });
    // `lifetime` counts what the Moon paid, prizes included: it can never sit
    // below `rocks`, or the save is read as broken and thrown away.
    expect(richer.lifetime).toBe(richer.rocks);
    expect(readMiningSave(JSON.stringify(richer))).toEqual(richer);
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
  // Any rocks at all: this side cannot tell one from another any more, which
  // is the point of the change that made them all take the same two hours.
  const plain = rockSites("17:0").map(site => site.id);

  it("keeps a rock out of the ground for its two hours, then puts it back", () => {
    const start = 1_000_000;
    const hold = REGROW_MS;
    const save = harvest(readMiningSave(null), plain[0], start);
    expect([...goneRocks(save, start)]).toEqual([plain[0]]);
    expect([...goneRocks(save, start + hold - 1)]).toEqual([plain[0]]);
    expect([...goneRocks(save, start + hold)]).toEqual([]);
    // Mining it again before it is back earns nothing.
    expect(harvest(save, plain[0], start + 10)).toBe(save);
    // Once it is back it is a rock again, and gives a sample again.
    const second = harvestMany(harvestMany(readMiningSave(null), [plain[0]], start), [plain[0]], start + hold);
    expect(second.harvested).toEqual([{ id: plain[0], until: start + 2 * hold }]);
  });

  it("gives every rock on the Moon the same two hours, whatever it turns out to be", () => {
    // Four clocks, one a grade, until 2026-12-14. A hole that outlasts the
    // others is a hole that says what was in it, and this side does not even
    // know - the grade is worked out on the server now.
    expect(REGROW_MS).toBe(2 * 60 * 60_000);
    const start = 1_000_000;
    const save = harvestMany(readMiningSave(null), plain.slice(0, 5), start);
    expect(new Set(save.harvested.map(taken => taken.until - start))).toEqual(new Set([REGROW_MS]));
  });

  it("stands a regrown rock somewhere else, never in the hole it left", () => {
    const start = 1_000_000;
    const before = rockSites("17:0", start);
    expect(rockSites("17:0", start + 1000)).toBe(before);
    const after = rockSites("17:0", start + REGROW_MS);
    // The same rocks, in the same order, of the same kinds.
    expect(after.map(site => site.id)).toEqual(before.map(site => site.id));
    expect(after.map(site => site.kind)).toEqual(before.map(site => site.kind));
    // Standing somewhere new: every rock has moved, because every rock in
    // the ground grew back at the same moment.
    const moved = after.filter((site, index) => site.direction.x !== before[index].direction.x);
    expect(moved).toHaveLength(after.length);
    expect(rockCycle(start)).not.toBe(rockCycle(start + REGROW_MS));
    expect(rockCycle(start)).toBe(rockCycle(start + 1000));
  });

  it("forgets what has grown back, but never what a region has given", () => {
    const start = 1_000_000;
    let save = readMiningSave(null);
    for (const id of plain.slice(0, 3)) save = harvestMany(save, [id], start);
    // The tally is the lab's; a page holds the copy it was last sent.
    save = applyRecord(save, { ...NO_RECORD, regions: { "17:0": 3 } });
    expect(pruneHarvest(save, start + 1)).toBe(save);
    const grown = pruneHarvest(save, start + REGROW_MS);
    expect(grown.harvested).toEqual([]);
    // The tally that earns a region its name is untouched.
    expect(grown.regions["17:0"]).toBe(3);
    expect(readMiningSave(JSON.stringify(grown))).toEqual(grown);
  });

  it("drops what has grown back as it writes the next rock down", () => {
    const start = 1_000_000;
    const first = harvest(readMiningSave(null), plain[0], start);
    const later = harvest(first, plain[1], start + REGROW_MS + 1);
    expect(later.harvested).toEqual([{ id: plain[1], until: start + 2 * REGROW_MS + 1 }]);
  });
});

// Plain rocks have somewhere to go once both ladders are bought.
describe("what a whole catalog row pays", () => {
  const rowOf = (rarity: string) =>
    Object.fromEntries(ROCK_KINDS.map(kind => [`${kind.id}:${rarity}`, 1]));
  const withRow = (rarity: string) => ({ ...readMiningSave(null), collection: rowOf(rarity) });

  it("pays nothing while no row is whole", () => {
    const empty = readMiningSave(null);
    expect(wholeGrade(empty, "common")).toBe(false);
    expect(setSlots(empty)).toBe(0);
    expect(setSpeed(empty)).toBe(1);
    expect(setPrize(empty)).toBe(0);
  });

  it("adds a lab slot for the common row, and a tenth of a prize for the rare one", () => {
    expect(setSlots(withRow("common"))).toBe(1);
    expect(setPrize(withRow("common"))).toBe(0);
    expect(setPrize(withRow("rare"))).toBeCloseTo(0.1);
  });

  it("takes a tenth off an analysis for the hero row, and another for the legendary one", () => {
    // It used to pay in a glow on the prized rocks. With the grades hidden
    // until the analysis says otherwise, that reward would have been the
    // one thing on screen giving the answer away.
    expect(setSpeed(withRow("hero"))).toBeCloseTo(0.9);
    const both = { ...readMiningSave(null), collection: { ...rowOf("hero"), ...rowOf("legendary") } };
    expect(setSpeed(both)).toBeCloseTo(0.81);
    expect(labSpeed(both)).toBeCloseTo(0.81);
    // The server's own floor holds, however many rows and tiers pile up.
    expect(labSpeed({ ...both, labSpeed: LAB_SPEED_TIERS.length })).toBe(0.4);
  });

  it("asks for a tenth more on a prized rock once the rare row is whole", () => {
    // What the tenth is worth is worked out where the paying happens
    // (`server/lab.test.mjs`); this is the share itself.
    expect(Math.round(PRIZE_ROCKS.rare * (1 + setPrize(withRow("rare")))))
      .toBeGreaterThan(PRIZE_ROCKS.rare);
  });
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

  it("never holds the lab's answer back, however much this browser had", () => {
    const stored = JSON.stringify(atLifetime(8_615));
    // This tab's own work gives way to a tab that has mined more.
    expect(givesWay(stored, atLifetime(40), true)).toBe(true);
    // The record does not: the server wiped it, or a code pointed this
    // browser at another record, and both read as "fewer than I had".
    expect(givesWay(stored, atLifetime(0), false)).toBe(false);
    expect(givesWay(stored, atLifetime(9_000), true)).toBe(false);
  });
});
