import { expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJudge, PRIZED_BELOW, SCORE_VALUE } from "./judge.mjs";
import { kindOf } from "./rockGrade.mjs";
import { rockSites, PRIZE_ROCKS, SCORE_VALUE as PAGE_SCORE } from "../src/shared/mining";
import { bandCount, columnCount } from "../src/shared/sphereCells";

const KEY = "a-key-for-the-tests-only-0123456789";
const judge = createJudge({ secret: KEY });

/** Every rock in a few bands, which is enough to count proportions by. */
function sample(bands = [16, 17, 18]) {
  const rocks = [];
  for (const band of bands) {
    for (let column = 0; column < columnCount(band); column++) {
      for (const site of rockSites(`${band}:${column}`)) rocks.push(site.id);
    }
  }
  return rocks;
}

it("keeps the Moon's proportions: a twentieth prized, and a few hundred plain to a hero", () => {
  const ids = sample();
  expect(ids.length).toBeGreaterThan(1_500);
  const count = { common: 0, rare: 0, hero: 0, legendary: 0 };
  for (const id of ids) count[judge.gradeOf(id)]++;
  const prized = (count.rare + count.hero + count.legendary) / ids.length;
  // 5.51% of rolls are prized. A sample of a couple of thousand lands near it.
  expect(prized).toBeGreaterThan(PRIZED_BELOW * 0.6);
  expect(prized).toBeLessThan(PRIZED_BELOW * 1.6);
  expect(count.rare).toBeGreaterThan(count.hero);
  expect(count.common).toBeGreaterThan(ids.length * 0.9);
  // The roll is even across the whole range, which is what those shares rest on.
  const rolls = ids.slice(0, 500).map(id => judge.rollOf(id));
  expect(Math.min(...rolls)).toBeLessThan(0.05);
  expect(Math.max(...rolls)).toBeGreaterThan(0.95);
  expect(rolls.reduce((sum, one) => sum + one, 0) / rolls.length).toBeGreaterThan(0.4);
  expect(rolls.reduce((sum, one) => sum + one, 0) / rolls.length).toBeLessThan(0.6);
});

it("says the same thing about a rock for ever, and a different thing under another key", () => {
  const ids = sample([17]).slice(0, 200);
  const again = createJudge({ secret: KEY });
  for (const id of ids) expect(again.gradeOf(id)).toBe(judge.gradeOf(id));
  // The key is the Moon: change it and every rock is something else. A
  // handful of rocks keeping their grade by chance is expected; most moving
  // is the point.
  const other = createJudge({ secret: "another-key-entirely-0123456789ab" });
  const moved = ids.filter(id => other.rollOf(id) !== judge.rollOf(id));
  expect(moved).toHaveLength(ids.length);
});

it("tells nobody what a rock is: the roll is not in the id", () => {
  // The page can read an id, a kind and a region out of `17:0/3`. What it
  // cannot do is get from there to a grade, which is the whole of 3단계.
  const id = sample([17])[0];
  expect(kindOf(id)).toBeTruthy();
  const bare = createJudge({ secret: "0".repeat(32) });
  expect(bare.gradeOf(id)).toBeTypeOf("string");
  // Two ids that differ by one letter do not roll near each other.
  expect(Math.abs(judge.rollOf("17:0/1") - judge.rollOf("17:0/2"))).toBeGreaterThan(0.01);
});

it("calls a pile rare throughout, and anything it cannot read common", () => {
  expect(judge.gradeOf("e:12345/7")).toBe("rare");
  expect(judge.isPrized("e:12345/7")).toBe(true);
  for (const nonsense of ["", "rock", "17:0", "e:x/1", null, 7]) {
    expect(judge.gradeOf(nonsense)).toBe("common");
    expect(judge.isPrized(nonsense)).toBe(false);
    expect(judge.specimenOf(nonsense)).toBe(null);
  }
});

it("scores a claim the way the page says it will", () => {
  expect(SCORE_VALUE).toEqual(PAGE_SCORE);
  // The board and what the player is paid are different tables on purpose: a
  // legendary rock is a hundred points to its country and 400 rocks to the
  // player who took it.
  expect(SCORE_VALUE.legendary).toBe(100);
  expect(PRIZE_ROCKS.legendary).toBe(400);
  const ids = sample([17]);
  const rare = ids.find(id => judge.gradeOf(id) === "rare");
  const plain = ids.find(id => judge.gradeOf(id) === "common");
  expect(judge.worthOf([rare, plain])).toBe(SCORE_VALUE.rare);
  expect(judge.worthOf(["e:12345/7"])).toBe(SCORE_VALUE.rare);
  expect(judge.worthOf(["rock", null, 7])).toBe(0);
  expect(judge.worthOf("rare")).toBe(0);
  // A catalog row is the kind and the grade together.
  expect(judge.specimenOf(rare)).toBe(`${kindOf(rare)}:rare`);
});

it("keeps its key in a file of its own, and finds the same Moon again", () => {
  const folder = mkdtempSync(join(tmpdir(), "judge-"));
  try {
    const file = join(folder, "judge.json");
    const first = createJudge({ file });
    const id = sample([17])[0];
    const grade = first.gradeOf(id);
    // Written down, and read back: the same key, so the same Moon.
    expect(JSON.parse(readFileSync(file, "utf8")).secret).toHaveLength(64);
    expect(createJudge({ file }).gradeOf(id)).toBe(grade);
    // The key is not something the page could have: it is not in any build.
    expect(readFileSync(file, "utf8")).not.toContain(id);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

it("still leaves a legendary rock somewhere on the Moon", () => {
  // One in ten thousand, over a Moon of about two hundred thousand rocks.
  let legendary = 0;
  for (let band = 0; band < bandCount(); band += 3) {
    for (let column = 0; column < columnCount(band); column++) {
      for (const site of rockSites(`${band}:${column}`)) {
        if (judge.gradeOf(site.id) === "legendary") legendary++;
      }
    }
  }
  expect(legendary).toBeGreaterThan(0);
});
