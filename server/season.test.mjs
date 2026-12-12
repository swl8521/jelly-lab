import { expect, it } from "vitest";
import { SEASON_ANCHOR_MS, WEEK_MS, seasonEnd, seasonOf } from "./season.mjs";
import { seasonDate, seasonLeft, seasonOf as pageSeasonOf, seasonEnd as pageSeasonEnd } from "../src/shared/season";

it("counts the same weeks as the page", () => {
  for (const now of [0, 1_000_000_000, 1_700_000_000_000, 1_800_000_000_000, Date.now()]) {
    expect(seasonOf(now)).toBe(pageSeasonOf(now));
    expect(seasonEnd(seasonOf(now))).toBe(pageSeasonEnd(pageSeasonOf(now)));
  }
});

it("starts a week on Monday at midnight in Seoul", () => {
  // The anchor itself is a Monday, 00:00 KST.
  expect(new Date(SEASON_ANCHOR_MS).toISOString()).toBe("1970-01-04T15:00:00.000Z");
  expect(seasonDate(seasonOf(SEASON_ANCHOR_MS))).toBe("1970-01-05");
  // A moment just before midnight still belongs to the week that is ending.
  const season = seasonOf(1_800_000_000_000);
  expect(seasonOf(seasonEnd(season) - 1)).toBe(season);
  expect(seasonOf(seasonEnd(season))).toBe(season + 1);
  // Every week starts on a Monday, as Seoul reads the clock.
  for (let step = 0; step < 5; step++) {
    const date = new Date(SEASON_ANCHOR_MS + (season + step) * WEEK_MS + 9 * 60 * 60_000);
    expect(date.getUTCDay()).toBe(1);
    expect(date.toISOString().slice(11)).toBe("00:00:00.000Z");
  }
});

it("counts down the days and hours that are left", () => {
  const end = 1_800_000_000_000;
  expect(seasonLeft(end, end)).toEqual({ days: 0, hours: 0, minutes: 0 });
  expect(seasonLeft(end, end - 1)).toEqual({ days: 0, hours: 0, minutes: 0 });
  expect(seasonLeft(end, end - (26 * 60 + 5) * 60_000)).toEqual({ days: 1, hours: 2, minutes: 5 });
  // Past the end there is nothing left, never a negative.
  expect(seasonLeft(end, end + WEEK_MS)).toEqual({ days: 0, hours: 0, minutes: 0 });
});
