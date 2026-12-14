import { afterEach, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analysisMs, createLab, FIRST_MS, MOST_HELD, MOST_SLOTS, PLAIN_MIN_MS, PLAIN_MOST_MS, QUICKEST } from "./lab.mjs";
import { rockSites } from "../src/shared/mining";

const TOKEN = "abcdefghijklmnopqrstuv";
const OTHER = "vutsrqponmlkjihgfedcba";

/** Rocks from several cells, so there are enough ids to fill a lab. */
const sites = ["17:0", "17:1", "17:2", "17:3", "17:4", "17:5", "17:6", "17:7", "17:8", "17:9"]
  .flatMap(key => rockSites(key));
const ids = sites.map(site => site.id);
const rare = sites.find(site => site.specimen.rarity === "rare").id;

let lab, folder;
let clock = 1_700_000_000_000;

afterEach(() => {
  lab?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
  lab = undefined; folder = undefined;
});

function start(options = {}) {
  folder ??= mkdtempSync(join(tmpdir(), "lab-"));
  clock = options.clock ?? 1_700_000_000_000;
  lab = createLab({
    file: join(folder, "lab.json"),
    now: () => clock,
    saveAfterMs: 1,
    secret: "a-key-for-the-tests-only-0123456789",
    ...options,
  });
  return lab;
}

it("takes a sample, runs it, and gives the grade only when it is done", () => {
  start();
  const first = lab.deposit(TOKEN, [rare]);
  expect(first.taken).toEqual([rare]);
  // In a slot already, and saying nothing about what it is.
  expect(first.running).toHaveLength(1);
  expect(JSON.stringify(first.running)).not.toContain("rare");
  expect(first.done).toEqual([]);

  // The first sample a lab ever sees is quick, so nobody waits to learn.
  expect(first.running[0].endsAt - clock).toBe(FIRST_MS);
  clock += FIRST_MS;
  const after = lab.state(TOKEN);
  expect(after.running).toEqual([]);
  expect(after.done).toEqual([{ id: rare, grade: "rare", at: clock }]);

  // Collected once, and gone from the lab.
  expect(lab.collect(TOKEN, { all: true }).collected).toEqual([{ id: rare, grade: "rare", at: clock }]);
  expect(lab.state(TOKEN).done).toEqual([]);
});

it("runs five at a time and queues the rest", () => {
  start();
  const put = lab.deposit(TOKEN, ids.slice(0, 12));
  expect(put.taken).toHaveLength(12);
  expect(put.running).toHaveLength(5);
  expect(put.queued).toBe(7);
  expect(put.held).toBe(12);
});

it("takes more at once when the page has bought the slots, and no more than the table allows", () => {
  start();
  expect(lab.deposit(TOKEN, ids.slice(0, 30), { slots: 8 }).running).toHaveLength(8);
  lab.collect(OTHER, { all: true });
  expect(lab.deposit(OTHER, ids.slice(0, 40), { slots: 900 }).running).toHaveLength(MOST_SLOTS);
});

it("keeps working while the browser is shut", () => {
  start();
  // Eleven samples, five slots: left alone for an hour they should all be
  // done, because a slot that frees takes the next one then and there.
  lab.deposit(TOKEN, ids.slice(0, 11));
  clock += 60 * 60_000;
  const back = lab.state(TOKEN);
  expect(back.done).toHaveLength(11);
  expect(back.running).toEqual([]);
  expect(back.queued).toBe(0);
  // And each one finished at its own moment, not all at the hour mark.
  expect(new Set(back.done.map(one => one.at)).size).toBeGreaterThan(1);
  for (const one of back.done) expect(one.at).toBeLessThanOrEqual(clock);
});

it("holds a hundred samples and no more", () => {
  start();
  const many = Array.from({ length: 140 }, (_, index) => `40:0/${index}`);
  const put = lab.deposit(TOKEN, many);
  expect(put.taken).toHaveLength(MOST_HELD);
  expect(put.held).toBe(MOST_HELD);
  // A full lab takes nothing, so the page knows to leave the rock standing.
  expect(lab.deposit(TOKEN, ["40:0/900"]).taken).toEqual([]);
});

it("refuses an id that is not one, and the same sample twice", () => {
  start();
  expect(lab.deposit(TOKEN, ["", "rock", null, 7, "9".repeat(50), { id: rare }]).taken).toEqual([]);
  expect(lab.deposit(TOKEN, [rare, rare]).taken).toEqual([rare]);
  expect(lab.deposit(TOKEN, [rare]).taken).toEqual([]);
});

it("keeps one browser's lab away from another's", () => {
  start();
  lab.deposit(TOKEN, [rare]);
  expect(lab.state(OTHER).held).toBe(0);
  expect(lab.state(TOKEN).held).toBe(1);
});

it("remembers the labs across a restart, and writes no cookies", () => {
  folder = mkdtempSync(join(tmpdir(), "lab-"));
  const file = join(folder, "lab.json");
  start({ file });
  lab.deposit(TOKEN, ids.slice(0, 3));
  lab.close();

  const written = readFileSync(file, "utf8");
  expect(written).not.toContain(TOKEN);

  lab = createLab({ file, now: () => clock, saveAfterMs: 1, secret: "a-key-for-the-tests-only-0123456789" });
  expect(lab.state(TOKEN).held).toBe(3);
});

it("forgets a lab nobody has opened in a long time", () => {
  start({ keepMs: 1_000 });
  lab.deposit(TOKEN, [rare]);
  expect(lab.size()).toBe(1);
  clock += 2_000;
  lab.state(OTHER);
  expect(lab.size()).toBe(1);
  expect(lab.state(TOKEN).held).toBe(0);
});

it("sweeps a row that holds nothing long before one that holds a sample", () => {
  start({ keepMs: 100_000, keepEmptyMs: 1_000 });
  // Asking is enough to make a row, and a crawler asks once.
  lab.state(OTHER);
  lab.deposit(TOKEN, [rare]);
  expect(lab.size()).toBe(2);

  clock += 2_000;
  lab.state(TOKEN);
  expect(lab.size()).toBe(1);
  expect(lab.state(TOKEN).held).toBe(1);

  // The row with the sample goes at its own term, not the empty one's.
  clock += 101_000;
  lab.state(OTHER);
  expect(lab.peek(TOKEN)).toBe(undefined);
});

it("gives an analysis a time of its own, inside the table", () => {
  for (const id of ids.slice(0, 40)) {
    const plain = analysisMs(id);
    expect(plain).toBeGreaterThanOrEqual(PLAIN_MIN_MS);
    expect(plain).toBeLessThanOrEqual(PLAIN_MOST_MS);
    // The same rock always takes the same time.
    expect(analysisMs(id)).toBe(plain);
    // A faster lab is faster, and never below the floor the table allows.
    expect(analysisMs(id, QUICKEST)).toBe(Math.round(plain * QUICKEST));
    expect(analysisMs(id, 0.01)).toBeGreaterThanOrEqual(1_000);
  }
  expect(analysisMs(ids[0], 1, true)).toBe(FIRST_MS);
});
