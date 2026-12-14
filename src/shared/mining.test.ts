import { describe, expect, it } from "vitest";
import { collectAnalyses, harvest, harvestMany, goneRocks, pruneHarvest,
  specimenOf, type MiningSave,
  regrowMs, rockCycle, REGROW_MS, PRIZE_ROCKS,
  readMiningSave, rockSites,
  buyLabSlots, buyLabSpeed, labSlots, labSpeed, LAB_BASE_SLOTS, LAB_SLOT_TIERS, LAB_SPEED_TIERS,
  overtaken, setSlots, setSpeed, setPrize, stand, wholeGrade } from "./mining";
import { ROCK_KINDS } from "./rockCatalog";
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
  it("climbs each lab ladder one level at a time and stops at the top", () => {
    let save = { ...readMiningSave(null), rocks: 100_000 };
    const spent = (tiers: readonly { cost: number }[]) => tiers.reduce((sum, tier) => sum + tier.cost, 0);
    for (let level = 1; level <= LAB_SLOT_TIERS.length; level++) {
      save = buyLabSlots(save);
      expect(save.labSlots).toBe(level);
    }
    expect(buyLabSlots(save)).toBe(save);
    for (let level = 1; level <= LAB_SPEED_TIERS.length; level++) {
      save = buyLabSpeed(save);
      expect(save.labSpeed).toBe(level);
    }
    expect(buyLabSpeed(save)).toBe(save);
    expect(save.rocks).toBe(100_000 - spent(LAB_SLOT_TIERS) - spent(LAB_SPEED_TIERS));
    expect(save.lifetime).toBe(0);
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
    expect(buyLabSlots(save)).toBe(save);
    const cost = LAB_SLOT_TIERS[0].cost;
    for (let i = 0; i < cost; i++) save = mineAndCollect(save, [`rock/${i}`]);
    const upgraded = buyLabSlots(save);
    expect(upgraded).toMatchObject({ rocks: 0, lifetime: cost, labSlots: 1 });
    expect(readMiningSave(JSON.stringify(upgraded))).toEqual(upgraded);
  });

  it("migrates existing inventory once and safely handles malformed storage", () => {
    const legacy = JSON.stringify({ rooms: {}, inventory: { olivine: 10, pyroxene: 20 } });
    expect(readMiningSave(null, legacy)).toMatchObject({ rocks: 30, lifetime: 30 });
    // Once the migrated save is stored, the legacy inventory is never added again.
    const rich = { ...readMiningSave(null, legacy), rocks: 500, lifetime: 500 };
    const spent = buyLabSlots(rich);
    expect(readMiningSave(JSON.stringify(spent), legacy).rocks).toBe(500 - LAB_SLOT_TIERS[0].cost);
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

  it("pays the rare row's tenth on every prized rock it takes", () => {
    const sites = rockSites("17:0");
    const rare = sites.find(site => site.specimen.rarity === "rare")!;
    const plain = mineAndCollect(readMiningSave(null), [rare.id]);
    const paid = mineAndCollect(withRow("rare"), [rare.id]);
    expect(paid.rocks).toBe(Math.round(PRIZE_ROCKS.rare * 1.1));
    expect(paid.rocks).toBeGreaterThan(plain.rocks);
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
});
