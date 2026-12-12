import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNations } from "./nations.mjs";

let folder;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "nations-")); });
afterEach(() => { rmSync(folder, { recursive: true, force: true }); });

const store = (options = {}) => createNations({ file: join(folder, "nations.json"), saveAfterMs: 1, ...options });

it("keeps score for the country a browser says it mines for", () => {
  const nations = store();
  expect(nations.mineOf("ada")).toBe(null);
  expect(nations.join("ada", "kr")).toBe("KR");
  expect(nations.mineOf("ada")).toBe("KR");
  expect(nations.add("ada", 25)).toBe(25);
  expect(nations.add("ada", 5)).toBe(30);
  // Somebody else's country keeps its own tally.
  nations.join("bob", "JP");
  nations.add("bob", 7);
  expect(nations.board()).toEqual([
    { code: "KR", score: 30, miners: 1 },
    { code: "JP", score: 7, miners: 1 },
  ]);
  nations.close();
});

it("refuses anything that is not a country, and scores nothing for nobody", () => {
  const nations = store();
  expect(nations.join("ada", "ZZ")).toBe(null);
  expect(nations.join("ada", 7)).toBe(null);
  expect(nations.join("", "KR")).toBe(null);
  // A browser that has not chosen cannot earn: there is nowhere to put it.
  expect(nations.add("ada", 50)).toBe(0);
  expect(nations.board()).toEqual([]);
  nations.join("ada", "KR");
  expect(nations.add("ada", -5)).toBe(0);
  expect(nations.add("ada", "쉰")).toBe(0);
  nations.close();
});

it("lets a browser change country and leaves the score where it was earned", () => {
  const nations = store();
  nations.join("ada", "KR");
  nations.add("ada", 20);
  expect(nations.join("ada", "US")).toBe("US");
  nations.add("ada", 3);
  expect(nations.board()).toEqual([
    { code: "KR", score: 20, miners: 0 },
    { code: "US", score: 3, miners: 1 },
  ]);
  nations.close();
});

it("remembers the board across a restart, and forgets a browser after a month", () => {
  let clock = 1_000_000;
  const nations = store({ now: () => clock, forgetMs: 10_000 });
  nations.join("ada", "KR");
  nations.add("ada", 11);
  nations.close();

  const reopened = store({ now: () => clock, forgetMs: 10_000 });
  expect(reopened.mineOf("ada")).toBe("KR");
  expect(reopened.board()).toEqual([{ code: "KR", score: 11, miners: 1 }]);
  clock += 11_000;
  // The browser is forgotten; the country's score is not.
  expect(reopened.board()).toEqual([{ code: "KR", score: 11, miners: 0 }]);
  expect(reopened.mineOf("ada")).toBe(null);
  expect(reopened.size()).toBe(0);
  reopened.close();
});

it("shows a country somebody mines for even before it has scored", () => {
  const nations = store();
  nations.join("ada", "TV");
  expect(nations.board()).toEqual([{ code: "TV", score: 0, miners: 1 }]);
  nations.close();
});
