import { afterEach, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apart, createStones, VISIT_MS, ADDRESS_MS, WITHIN } from "./stones.mjs";

let folder;
afterEach(() => {
  if (folder) rmSync(folder, { recursive: true, force: true });
  folder = undefined;
});

/** A register on a file of its own, with a clock and a dice the test holds. */
function register(options = {}) {
  folder ??= mkdtempSync(join(tmpdir(), "stones-"));
  const file = join(folder, "stones.jsonl");
  const clock = { at: options.at ?? 1_000_000 };
  const rolls = options.rolls ?? [0.5, 0.5];
  let roll = 0;
  const stones = createStones({
    file,
    now: () => clock.at,
    random: () => rolls[roll++ % rolls.length],
    ...options.options,
  });
  return { stones, clock, file };
}

it("starts on an empty Moon and gives the first visitor MoonStone 1", () => {
  const { stones, file } = register();
  expect(stones.size()).toBe(0);
  expect(stones.since(0).placed).toBe(0);

  const here = stones.visit("tokenA", "addressA");
  expect(here.stone).toBe(1);
  expect(stones.size()).toBe(1);
  // The stone is at the visitor's feet, which is the whole of where it is.
  expect(stones.peek(1).lat).toBeCloseTo(here.lat, 3);
  expect(stones.peek(1).lon).toBeCloseTo(here.lon, 3);
  // Appended, a line a stone, so a growing file is never rewritten whole.
  expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(1);
});

it("stands the same browser in the same place, with the same stone, for half an hour", () => {
  const { stones, clock } = register({ rolls: [0.2, 0.3, 0.8, 0.9] });
  const first = stones.visit("tokenA", "addressA");
  clock.at += VISIT_MS - 1;
  expect(stones.visit("tokenA", "addressA")).toEqual(first);
  expect(stones.size()).toBe(1);

  // Past it, somewhere else, with a stone of its own.
  clock.at += 2;
  const next = stones.visit("tokenA", "addressA");
  expect(next.stone).toBe(2);
  expect(next.lat).not.toBeCloseTo(first.lat, 3);
  expect(stones.size()).toBe(2);
});

it("still gives a place to a browser whose address has just had a stone", () => {
  const { stones, clock } = register({ rolls: [0.2, 0.3, 0.8, 0.9] });
  stones.visit("tokenA", "addressA");
  // A second browser on the same address, inside the address's ten minutes:
  // it lands somewhere of its own, and no stone is placed for it.
  clock.at += ADDRESS_MS - 1;
  const second = stones.visit("tokenB", "addressA");
  expect(second.stone).toBe(null);
  expect(Number.isFinite(second.lat)).toBe(true);
  expect(stones.size()).toBe(1);

  clock.at += 2;
  expect(stones.visit("tokenC", "addressA").stone).toBe(2);
});

it("sends a page only what it has not heard, and the total placed", () => {
  const { stones, clock } = register({ rolls: [0.2, 0.3, 0.8, 0.9] });
  stones.visit("tokenA", "addressA");
  const whole = stones.since(0);
  expect(whole.whole).toBe(true);
  expect(whole.stones.map(one => one.n)).toEqual([1]);
  expect(whole.placed).toBe(1);

  // Nothing new since that revision.
  expect(stones.since(whole.clock).stones).toEqual([]);
  clock.at += VISIT_MS + 1;
  stones.visit("tokenB", "addressB");
  const next = stones.since(whole.clock);
  expect(next.stones.map(one => one.n)).toEqual([2]);
  expect(next.placed).toBe(2);
});

it("cuts a first answer down to what is near, and never a later one", () => {
  const { stones } = register();
  // Two stones a quarter of the Moon apart, written by hand so the test owns
  // where they are.
  folder ??= mkdtempSync(join(tmpdir(), "stones-"));
  stones.close();
  const file = join(folder, "near.jsonl");
  writeFileSync(file, [
    JSON.stringify({ n: 1, lat: 0, lon: 0, at: 1 }),
    JSON.stringify({ n: 2, lat: 0, lon: 90, at: 2 }),
  ].join("\n") + "\n", "utf8");
  const near = createStones({ file, now: () => 2 });

  expect(near.since(0, { lat: 0, lon: 0 }).stones.map(one => one.n)).toEqual([1]);
  // 90 degrees is a quarter of the way round: well past the 1,200km reach.
  expect(apart({ lat: 0, lon: 0 }, { lat: 0, lon: 90 })).toBeGreaterThan(WITHIN);
  // With no view to go by, everything comes.
  expect(near.since(0).stones.map(one => one.n)).toEqual([1, 2]);
  near.close();
});

it("reads a file with stones taken out of it, and skips a line that is torn", () => {
  folder ??= mkdtempSync(join(tmpdir(), "stones-"));
  const file = join(folder, "taken.jsonl");
  writeFileSync(file, [
    JSON.stringify({ n: 1, lat: 1, lon: 1, at: 1 }),
    JSON.stringify({ n: 2, lat: 2, lon: 2, at: 2 }),
    JSON.stringify({ "-": 1, by: "c3", at: 3 }),
    '{"n":3,"lat":3,"lo',
  ].join("\n") + "\n", "utf8");
  const stones = createStones({ file, now: () => 4, random: () => 0.5 });

  // The taken stone is gone, the torn line is skipped, the rest stands.
  expect(stones.size()).toBe(1);
  expect(stones.peek(2).lat).toBeCloseTo(2, 5);
  expect(stones.peek(1)).toBe(undefined);
  // **A number is never given out twice**, not even one whose stone is gone:
  // the next is read off the highest number seen, taken ones included.
  expect(stones.visit("tokenA", "addressA").stone).toBe(3);
  stones.close();
});

it("drops stones anywhere on the Moon, with the poles getting only their share", () => {
  folder ??= mkdtempSync(join(tmpdir(), "stones-"));
  const file = join(folder, "spread.jsonl");
  let seed = 1;
  const dice = () => {
    // A plain repeatable generator: the point is the distribution, not luck.
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  let at = 0;
  const stones = createStones({ file, now: () => (at += VISIT_MS + 1), random: dice });
  const lats = [];
  for (let visit = 0; visit < 2000; visit++) lats.push(stones.visit(`token${visit}`).lat);
  stones.close();

  // Uniform on the sphere means half of them fall between 30°S and 30°N,
  // because that band is half the surface. A flat latitude would give a third.
  const middle = lats.filter(lat => Math.abs(lat) <= 30).length / lats.length;
  expect(middle).toBeGreaterThan(0.44);
  expect(middle).toBeLessThan(0.56);
  expect(Math.max(...lats)).toBeGreaterThan(80);
  expect(Math.min(...lats)).toBeLessThan(-80);
});
