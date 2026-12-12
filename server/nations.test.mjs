import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNations } from "./nations.mjs";
import { WEEK_MS, seasonEnd, seasonOf } from "./season.mjs";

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
    { code: "KR", score: 30, miners: 1, players: 1, wins: 0 },
    { code: "JP", score: 7, miners: 1, players: 1, wins: 0 },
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
    { code: "KR", score: 20, miners: 0, players: 0, wins: 0 },
    { code: "US", score: 3, miners: 1, players: 1, wins: 0 },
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
  expect(reopened.board()).toEqual([{ code: "KR", score: 11, miners: 1, players: 1, wins: 0 }]);
  clock += 11_000;
  // The browser is forgotten; the country's score is not.
  expect(reopened.board()).toEqual([{ code: "KR", score: 11, miners: 0, players: 0, wins: 0 }]);
  expect(reopened.mineOf("ada")).toBe(null);
  expect(reopened.size()).toBe(0);
  reopened.close();
});

it("turns the week over: points go, the trophy stays", () => {
  let clock = 1_800_000_000_000;
  const season = seasonOf(clock);
  const nations = store({ now: () => clock });
  nations.join("ada", "KR");
  nations.join("bob", "JP");
  nations.add("ada", 30);
  nations.add("bob", 7);
  expect(nations.current()).toEqual({ season, endsAt: seasonEnd(season) });

  clock = seasonEnd(season);
  // A new week: nobody has points, and both countries are still being mined.
  expect(nations.current().season).toBe(season + 1);
  // A week has passed without a word, so nobody is mining now - but both
  // countries still have the player who chose them.
  expect(nations.board()).toEqual([
    { code: "JP", score: 0, miners: 0, players: 1, wins: 0 },
    { code: "KR", score: 0, miners: 0, players: 1, wins: 1 },
  ]);
  // The week that ended is kept whole, and its winner has a trophy.
  expect(nations.previous()).toEqual({
    season, rows: [{ code: "KR", score: 30 }, { code: "JP", score: 7 }],
  });
  nations.add("bob", 2);
  // Scoring is speaking: bob is mining again.
  expect(nations.board()[0]).toEqual({ code: "JP", score: 2, miners: 1, players: 1, wins: 0 });
  nations.close();
});

it("remembers the trophies and the last week across a restart", () => {
  let clock = 1_800_000_000_000;
  const season = seasonOf(clock);
  const nations = store({ now: () => clock });
  nations.join("ada", "KR");
  nations.add("ada", 30);
  clock = seasonEnd(season);
  nations.board();
  nations.close();

  const reopened = store({ now: () => clock });
  expect(reopened.current().season).toBe(season + 1);
  expect(reopened.previous().rows).toEqual([{ code: "KR", score: 30 }]);
  expect(reopened.board()).toEqual([{ code: "KR", score: 0, miners: 0, players: 1, wins: 1 }]);
  reopened.close();
});

it("gives no trophy for a week nobody scored in, and skips empty weeks", () => {
  let clock = 1_800_000_000_000;
  const season = seasonOf(clock);
  const nations = store({ now: () => clock });
  nations.join("ada", "KR");
  // Three weeks pass with nothing scored at all.
  clock = seasonEnd(season) + 2 * WEEK_MS;
  expect(nations.current().season).toBe(season + 3);
  expect(nations.previous()).toEqual({ season: 0, rows: [] });
  expect(nations.board()).toEqual([{ code: "KR", score: 0, miners: 0, players: 1, wins: 0 }]);
  nations.close();
});

it("counts as mining now only a browser that has spoken lately", () => {
  let clock = 1_800_000_000_000;
  const nations = store({ now: () => clock, activeMs: 10_000 });
  nations.join("ada", "KR");
  expect(nations.board()[0]).toMatchObject({ miners: 1, players: 1 });
  clock += 11_000;
  // Gone quiet: still a player of that country, no longer at the rock face.
  expect(nations.board()[0]).toMatchObject({ miners: 0, players: 1 });
  // Asking for the board is being here.
  nations.seen("ada");
  expect(nations.board()[0]).toMatchObject({ miners: 1, players: 1 });
  // A browser nobody knows is nobody: `seen` invents no player.
  nations.seen("bob");
  nations.seen(7);
  expect(nations.board()).toHaveLength(1);
  nations.close();
});

it("tells where the legendary rocks went, newest first and bounded", () => {
  let clock = 1_800_000_000_000;
  const nations = store({ now: () => clock });
  nations.join("ada", "KR");
  nations.join("bob", "JP");
  nations.found("ada");
  clock += 60_000;
  nations.found("bob");
  expect(nations.told()).toEqual([
    { code: "JP", at: clock },
    { code: "KR", at: clock - 60_000 },
  ]);
  // A browser with no country has nothing to tell.
  nations.found("zoe");
  expect(nations.told()).toHaveLength(2);
  // The log does not grow without end.
  for (let more = 0; more < 40; more++) nations.found("ada");
  expect(nations.told()).toHaveLength(20);
  expect(nations.told()[0].code).toBe("KR");
  nations.close();

  const reopened = store({ now: () => clock });
  expect(reopened.told()).toHaveLength(20);
  reopened.close();
});

it("shows a country somebody mines for even before it has scored", () => {
  const nations = store();
  nations.join("ada", "TV");
  expect(nations.board()).toEqual([{ code: "TV", score: 0, miners: 1, players: 1, wins: 0 }]);
  nations.close();
});
