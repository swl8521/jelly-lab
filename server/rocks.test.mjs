import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRocks, REGROW_MS } from "./rocks.mjs";
import { rockSites } from "../src/shared/mining";

/**
 * Rocks from several cells. One cell holds a few dozen, one in twenty is
 * prized and one in two hundred is a hero, so a single cell is a lucky cell
 * rather than a sample.
 */
const sites = ["17:0", "17:1", "17:2", "17:3", "17:4", "17:5", "17:6", "17:7", "17:8", "17:9",
  "16:0", "16:1", "16:2", "16:3", "16:4", "18:0", "18:1", "18:2", "18:3", "18:4"].flatMap(key => rockSites(key));
const prized = sites.filter(site => site.specimen.rarity !== "common").map(site => site.id);
const plain = sites.find(site => site.specimen.rarity === "common").id;

let folder;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "rocks-")); });
afterEach(() => { rmSync(folder, { recursive: true, force: true }); });

const store = (options = {}) => createRocks({ file: join(folder, "rocks.json"), saveAfterMs: 1, ...options });

it("gives a rare rock to whoever asks first, and says no to the next", () => {
  const rocks = store();
  expect(rocks.claim([prized[0], plain], "ada")).toMatchObject({ granted: [prized[0]], denied: [] });
  // Plain material is nobody's business: it is neither granted nor denied.
  expect(rocks.claim([prized[0]], "bob").denied).toEqual([prized[0]]);
  // Asking again for one's own is not a refusal.
  expect(rocks.claim([prized[0]], "ada").granted).toEqual([prized[0]]);
  expect(rocks.size()).toBe(1);
  rocks.close();
});

it("hands over the whole register once, then only what changed", () => {
  const rocks = store();
  const first = rocks.since(0);
  expect(first.full).toBe(true);
  expect(first.taken).toEqual([]);
  rocks.claim([prized[0]], "ada");
  const next = rocks.since(first.version);
  expect(next.full).toBe(false);
  expect(next.taken).toEqual([prized[0]]);
  expect(rocks.since(next.version).taken).toEqual([]);
  // A mark from a register that has been started over reads as everything.
  expect(rocks.since(next.version + 99).full).toBe(true);
  rocks.close();
});

it("keeps one pile standing, and forgets the rocks of piles that have gone", () => {
  let clock = 1_000;
  const rocks = store({ now: () => clock, life: 10_000, seed: () => 42 });
  const standing = rocks.since(0);
  expect(standing.events).toEqual([{ seed: 42, endsAt: 11_000 }]);
  expect(rocks.claim([`e:42/0`], "ada").granted).toEqual(["e:42/0"]);
  // A pile that never stood is not claimable.
  expect(rocks.claim(["e:7/0"], "ada")).toMatchObject({ granted: [], denied: [] });
  clock = 12_000;
  const later = rocks.since(standing.version);
  expect(later.events[0].seed).toBe(42);
  expect(later.events[0].endsAt).toBe(22_000);
  expect(rocks.size()).toBe(0);
  rocks.close();
});

it("keeps the rarer grades out of the ground for longer", () => {
  let clock = 1_000;
  const rocks = store({ now: () => clock, life: 1_000_000 });
  const rare = sites.find(site => site.specimen.rarity === "rare").id;
  const hero = sites.find(site => site.specimen.rarity === "hero").id;
  expect(rocks.claim([rare, hero], "ada").granted.sort()).toEqual([rare, hero].sort());
  clock = 1_000 + REGROW_MS.rare + 1;
  // The rare rock is back for everyone; the hero one is still Ada's.
  expect(rocks.claim([rare], "bob").granted).toEqual([rare]);
  expect(rocks.claim([hero], "bob").denied).toEqual([hero]);
  clock = 1_000 + REGROW_MS.hero + 1;
  expect(rocks.claim([hero], "bob").granted).toEqual([hero]);
  rocks.close();
});

it("remembers who took what across a restart", () => {
  const rocks = store();
  rocks.claim([prized[0], prized[1]], "ada");
  rocks.close();
  const reopened = store();
  expect(reopened.since(0).taken.sort()).toEqual([prized[0], prized[1]].sort());
  expect(reopened.claim([prized[0]], "bob").denied).toEqual([prized[0]]);
  reopened.close();
});

it("lets a rare rock grow back, and hands the register over whole after it", () => {
  let clock = 1_000;
  const rocks = store({ now: () => clock, regrow: 10_000, life: 1_000_000 });
  rocks.claim([prized[0]], "ada");
  const mark = rocks.since(0).version;
  clock = 5_000;
  expect(rocks.since(mark)).toMatchObject({ full: false, taken: [] });
  expect(rocks.claim([prized[0]], "bob").denied).toEqual([prized[0]]);
  clock = 11_000;
  // Grown back: nobody holds it, and a delta would have had no way to say so.
  const after = rocks.since(mark);
  expect(after.full).toBe(true);
  expect(after.taken).toEqual([]);
  expect(rocks.claim([prized[0]], "bob").granted).toEqual([prized[0]]);
  rocks.close();
});
