import { afterEach, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analysisMs, createLab, BASE_SLOTS, FIRST_MS, LAB_SLOT_TIERS, LAB_SPEED_TIERS,
  MOST_HELD, MOST_SLOTS, PLAIN_MIN_MS, PLAIN_MOST_MS, PRIZE_ROCKS, QUICKEST,
  slotsOf, speedOf, wholeGrades } from "./lab.mjs";
import { createJudge } from "./judge.mjs";
import { EVENT_INTERVAL_MS } from "./rockGrade.mjs";
import { CODE_ALPHABET, CODE_LENGTH, codeGroups } from "./explorerCode.mjs";
import { rockSites, LAB_BASE_SLOTS as PAGE_BASE_SLOTS, LAB_SLOT_TIERS as PAGE_SLOT_TIERS,
  LAB_SPEED_TIERS as PAGE_SPEED_TIERS, PRIZE_ROCKS as PAGE_PRIZE } from "../src/shared/mining";
import { ROCK_KINDS as PAGE_KINDS, wholeGrades as pageWholeGrades } from "../src/shared/rockCatalog";

const TOKEN = "abcdefghijklmnopqrstuv";
const OTHER = "vutsrqponmlkjihgfedcba";

/** Rocks from several cells, so there are enough ids to fill a lab. */
const sites = ["17:0", "17:1", "17:2", "17:3", "17:4", "17:5", "17:6", "17:7", "17:8", "17:9"]
  .flatMap(key => rockSites(key));
const judge = createJudge({ secret: "a-key-for-the-tests-only-0123456789" });
const ids = sites.map(site => site.id);
const rare = ids.find(id => judge.gradeOf(id) === "rare");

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
    judge,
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

it("takes more at once once the slots have been bought, and never more than the table allows", () => {
  start();
  // The ladder is climbed with rocks the register itself holds, so the
  // rocks are put there the only way they ever arrive: by being paid.
  lab.seed(TOKEN, { rocks: 100_000, lifetime: 100_000 });
  for (let rung = 0; rung < LAB_SLOT_TIERS.length; rung++) lab.upgrade(TOKEN, "slots");
  expect(lab.deposit(TOKEN, ids.slice(0, 30)).running).toHaveLength(MOST_SLOTS);
  // A record that has bought nothing runs the plain five.
  expect(lab.deposit(OTHER, ids.slice(0, 40)).running).toHaveLength(BASE_SLOTS);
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

  lab = createLab({ file, now: () => clock, saveAfterMs: 1, secret: "a-key-for-the-tests-only-0123456789", judge });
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

/**
 * The record: the wallet, the catalog and the tallies the register now holds.
 *
 * These moved here from the page on 2026-12-14 (`docs/SAMPLE_ANALYSIS.md`,
 * 4-b단계), because an explorer code has to be able to put a record on a
 * browser that has never held one. The page's own tests keep what a page
 * still does: the holes, the regrowth and the drawing.
 */
it("pays a plain sample one rock and a prized one its grade, and writes the catalog", () => {
  start();
  const plain = ids.find(id => judge.gradeOf(id) === "common");
  lab.deposit(TOKEN, [plain, rare]);
  clock += PLAIN_MOST_MS * 2;
  const got = lab.collect(TOKEN, { all: true });
  expect(got.collected.map(one => one.grade).sort()).toEqual(["common", "rare"]);
  expect(got.paid).toBe(1 + PRIZE_ROCKS.rare);
  expect(got.record.rocks).toBe(got.paid);
  // `lifetime` counts every rock the Moon has ever paid, and only grows.
  expect(got.record.lifetime).toBe(got.paid);
  expect(got.record.collection[judge.specimenOf(rare)]).toBe(1);
  // Collecting again pays nothing: a result is handed over once.
  expect(lab.collect(TOKEN, { all: true }).paid).toBe(0);
  expect(lab.peek(TOKEN).record.rocks).toBe(got.paid);
});

it("pays a tenth more for a prized sample once the rare row of the catalog is whole", () => {
  start();
  const row = {};
  for (const kind of ["basalt", "anorthosite", "breccia", "glass"]) row[`${kind}:rare`] = 1;
  lab.seed(TOKEN, { collection: row });
  expect(wholeGrades(row)).toEqual(["rare"]);
  lab.deposit(TOKEN, [rare]);
  clock += PLAIN_MOST_MS * 2;
  expect(lab.collect(TOKEN, { all: true }).paid).toBe(Math.round(PRIZE_ROCKS.rare * 1.1));
});

it("takes a pile's rock while its pile stands, and not one from another half hour", () => {
  start();
  const turn = Math.floor(clock / EVENT_INTERVAL_MS);
  // A pile's rock is rare by its id alone, so an id from a pile that is not
  // standing would be a rare rock anybody could write out by hand.
  const standing = `e:${turn}/3`;
  const before = `e:${turn - 1}/3`;
  const ancient = `e:${turn - 2}/3`;
  const ahead = `e:${turn + 1}/3`;
  expect(lab.deposit(TOKEN, [standing, before, ancient, ahead]).taken)
    .toEqual([standing, before]);
});

it("counts what a region has given as the sample is taken, and never for a pile", () => {
  start();
  const taken = lab.deposit(TOKEN, ["17:0/1", "17:0/2", "17:1/0",
    `e:${Math.floor(clock / EVENT_INTERVAL_MS)}/0`]);
  expect(taken.taken).toHaveLength(4);
  expect(taken.record.regions).toEqual({ "17:0": 2, "17:1": 1 });
  // A full lab turns a rock away, and a rock it turned away earns nothing.
  const full = createLab({
    file: join(folder, "full.json"), now: () => clock, saveAfterMs: 1,
    mostHeld: 1, secret: "a-key-for-the-tests-only-0123456789", judge,
  });
  try {
    const some = full.deposit(TOKEN, ["17:5/0", "17:5/1"]);
    expect(some.taken).toHaveLength(1);
    expect(some.record.regions).toEqual({ "17:5": 1 });
  } finally { full.close(); }
});

it("buys a rung with the rocks it holds, and refuses one it cannot pay for", () => {
  start();
  expect(lab.upgrade(TOKEN, "slots").bought).toBe(false);
  lab.seed(TOKEN, { rocks: LAB_SLOT_TIERS[0].cost, lifetime: LAB_SLOT_TIERS[0].cost });
  const bought = lab.upgrade(TOKEN, "slots");
  expect(bought.bought).toBe(true);
  expect(bought.record.rocks).toBe(0);
  expect(bought.record.labSlots).toBe(1);
  expect(bought.slots).toBe(LAB_SLOT_TIERS[0].slots);
  // Spending does not touch what was ever earned.
  expect(bought.record.lifetime).toBe(LAB_SLOT_TIERS[0].cost);
  // Nothing left to pay the next rung with, and a ladder that is not one.
  expect(lab.upgrade(TOKEN, "slots").bought).toBe(false);
  expect(lab.upgrade(TOKEN, "wider").bought).toBe(false);
  expect(lab.peek(TOKEN).record.labSlots).toBe(1);
});

it("fills an empty record from the page once, and never a record with anything in it", () => {
  start();
  expect(lab.seed(TOKEN, { rocks: 40, lifetime: 60 }).seeded).toBe(true);
  expect(lab.peek(TOKEN).record).toMatchObject({ rocks: 40, lifetime: 60 });
  // A second helping is refused: this is the one number a page ever writes.
  expect(lab.seed(TOKEN, { rocks: 9_000_000, lifetime: 9_000_000 }).seeded).toBe(false);
  expect(lab.peek(TOKEN).record.rocks).toBe(40);
});

it("works the slots and the speed out from the record, catalog rows included", () => {
  const row = (grade) => Object.fromEntries(
    ["basalt", "anorthosite", "breccia", "glass"].map(kind => [`${kind}:${grade}`, 1]));
  const plain = { rocks: 0, lifetime: 0, collection: {}, regions: {}, labSlots: 0, labSpeed: 0 };
  expect(slotsOf(plain)).toBe(BASE_SLOTS);
  expect(speedOf(plain)).toBe(1);
  // A whole common row is one more slot; the table's own ceiling still holds.
  expect(slotsOf({ ...plain, collection: row("common") })).toBe(BASE_SLOTS + 1);
  expect(slotsOf({ ...plain, labSlots: LAB_SLOT_TIERS.length, collection: row("common") })).toBe(MOST_SLOTS);
  // A whole hero row and a whole legendary row take a tenth each.
  expect(speedOf({ ...plain, collection: { ...row("hero"), ...row("legendary") } })).toBeCloseTo(0.81);
  expect(speedOf({ ...plain, labSpeed: LAB_SPEED_TIERS.length, collection: row("hero") })).toBe(QUICKEST);
});

/** The explorer code: 4-c단계와 4-d단계. */
it("issues a code once, keeps only its hash, and reads a copied-out code back", () => {
  start();
  const { code, has } = lab.issueCode(TOKEN);
  expect(has).toBe(true);
  expect(code).toHaveLength(CODE_LENGTH);
  for (const letter of code) expect(CODE_ALPHABET).toContain(letter);
  // Asking again does not issue another: the one written down has to work.
  expect(lab.issueCode(TOKEN)).toEqual({ code: null, has: true });
  // Written down in fours, in lower case, with the letters people put for
  // the ones this alphabet leaves out - and it is still the same code.
  const scrawled = codeGroups(code).toLowerCase().replace(/1/g, "l").replace(/0/g, "o");
  expect(lab.restore(OTHER, scrawled).ok).toBe(true);
  expect(lab.peek(OTHER).id).toBe(lab.peek(TOKEN).id);

  lab.close();
  // The file holds no code, in any spelling of it.
  const written = readFileSync(join(folder, "lab.json"), "utf8");
  expect(written).not.toContain(code);
  expect(written).not.toContain(codeGroups(code));
});

it("cuts the old code off the moment a new one is issued", () => {
  start();
  const first = lab.issueCode(TOKEN).code;
  const second = lab.issueCode(TOKEN, { rotate: true }).code;
  expect(second).not.toBe(first);
  expect(lab.restore(OTHER, first).ok).toBe(false);
  expect(lab.restore(OTHER, second).ok).toBe(true);
});

it("answers a wrong code and a code that is not one the same way, and changes nothing", () => {
  start();
  lab.deposit(OTHER, [rare]);
  const mine = lab.peek(OTHER).id;
  for (const wrong of ["", "nonsense", "ZZZZ-ZZZZ-ZZZZ-ZZZZ", "0123456789ABCDEF0", null, 7]) {
    expect(lab.restore(OTHER, wrong)).toEqual({ ok: false });
  }
  expect(lab.peek(OTHER).id).toBe(mine);
});

it("hands a record to another browser, and leaves the one it left behind reachable", () => {
  start();
  // One browser mines and takes a code; a second does the same.
  lab.deposit(TOKEN, [rare]);
  const mine = lab.issueCode(TOKEN).code;
  lab.deposit(OTHER, ids.slice(0, 3));
  const theirs = lab.issueCode(OTHER).code;
  expect(lab.size()).toBe(2);

  // The second browser takes up the first one's record: the store it sees is
  // the first one's, and its own numbers are not mixed in.
  const moved = lab.restore(OTHER, mine);
  expect(moved.ok).toBe(true);
  expect(moved.held).toBe(1);
  expect(lab.state(OTHER).held).toBe(1);
  // The record it walked away from is still there, and its own code still
  // opens it. Nothing was deleted to make room for the restore.
  expect(lab.size()).toBe(2);
  expect(lab.restore(OTHER, theirs).ok).toBe(true);
  expect(lab.state(OTHER).held).toBe(3);
});

it("forgets everything written before the judge's key, and keeps what it writes after", () => {
  const file = join(mkdtempSync(join(tmpdir(), "lab-old-")), "lab.json");
  const secret = "a-key-for-the-tests-only-0123456789";
  // What a server wrote before 2026-12-14: rows named by the browser's token
  // hash (`format: 1`) or by an id of their own (`format: 2`). Both describe
  // a Moon whose grades were a plain hash of the id, and every one of those
  // grades has just changed - so there is nothing to carry over
  // (2026-12-14 사용자 결정: "기존 기록 모두 초기화 해도 상관없음").
  const key = createHmac("sha256", secret).update(TOKEN).digest("base64url").slice(0, 32);
  for (const format of [1, 2]) {
    writeFileSync(file, JSON.stringify({
      format, saved: clock, secret,
      labs: [{ key, id: key, queue: [rare], running: [], done: [], learned: true, seen: clock,
        codeHash: "whatever-it-was", record: { rocks: 9_000, lifetime: 9_000 } }],
      owners: { [key]: key },
    }), "utf8");
    const read = createLab({ file, now: () => clock, saveAfterMs: 1, secret, judge });
    try {
      expect(read.size()).toBe(0);
      expect(read.state(TOKEN)).toMatchObject({ held: 0, named: false });
      expect(read.state(TOKEN).record.rocks).toBe(0);
    } finally { read.close(); }
  }

  // What it writes now is `format: 3`, and it reads that back whole.
  lab = createLab({ file, now: () => clock, saveAfterMs: 1, secret, judge });
  lab.deposit(TOKEN, [rare]);
  const code = lab.issueCode(TOKEN).code;
  const id = lab.peek(TOKEN).id;
  lab.close();

  const written = JSON.parse(readFileSync(file, "utf8"));
  expect(written.format).toBe(3);
  expect(written.owners[createHmac("sha256", secret).update(TOKEN).digest("base64url").slice(0, 32)]).toBe(id);
  lab = createLab({ file, now: () => clock, saveAfterMs: 1, secret, judge });
  expect(lab.state(TOKEN).held).toBe(1);
  expect(lab.state(TOKEN).named).toBe(true);
  expect(lab.restore(OTHER, code).ok).toBe(true);
});

it("keeps the page's two ladders and its prize table, rung for rung", () => {
  // The page draws these and this register spends them, so a change to one
  // and not the other would show a price nobody is charged.
  expect(LAB_SLOT_TIERS).toEqual(PAGE_SLOT_TIERS.map(tier => ({ ...tier })));
  expect(LAB_SPEED_TIERS).toEqual(PAGE_SPEED_TIERS.map(tier => ({ ...tier })));
  expect(PRIZE_ROCKS).toEqual(PAGE_PRIZE);
  expect(BASE_SLOTS).toBe(PAGE_BASE_SLOTS);
  // And the page's reading of a whole row agrees with this one's.
  const row = Object.fromEntries(PAGE_KINDS.map(kind => [`${kind.id}:hero`, 1]));
  expect(wholeGrades(row)).toEqual(pageWholeGrades(row));
});
