import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRocks } from "./rocks.mjs";
import { rockSites } from "../src/shared/mining";

const sites = rockSites("17:0");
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

it("remembers who took what across a restart", () => {
  const rocks = store();
  rocks.claim([prized[0], prized[1]], "ada");
  rocks.close();
  const reopened = store();
  expect(reopened.since(0).taken.sort()).toEqual([prized[0], prized[1]].sort());
  expect(reopened.claim([prized[0]], "bob").denied).toEqual([prized[0]]);
  reopened.close();
});
