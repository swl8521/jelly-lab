/**
 * The weeks the country ranking is run in.
 *
 * Without a reset the country that scored first stays first for good, so the
 * board starts again every Monday at midnight in Seoul - the clock the people
 * playing keep. What survives a reset is the roll of winners: the points go,
 * the trophies stay.
 *
 * The arithmetic is epoch milliseconds only, with no timezone database: the
 * offset never changes in Korea, and `server/season.mjs` holds the same three
 * numbers so the two sides cannot drift (`server/season.test.mjs`).
 */
export const WEEK_MS = 7 * 24 * 60 * 60_000;
/** Seoul is nine hours ahead, all year round. */
export const SEASON_OFFSET_MS = 9 * 60 * 60_000;
/** 1970-01-05 00:00 KST, a Monday: where the weeks are counted from. */
export const SEASON_ANCHOR_MS = 4 * 24 * 60 * 60_000 - SEASON_OFFSET_MS;

/** Which week this moment belongs to. */
export function seasonOf(now: number): number {
  return Math.floor((now - SEASON_ANCHOR_MS) / WEEK_MS);
}

/** When a week begins: Monday, midnight in Seoul. */
export function seasonStart(season: number): number {
  return SEASON_ANCHOR_MS + season * WEEK_MS;
}

/** When a week ends, which is when the next one begins. */
export function seasonEnd(season: number): number {
  return seasonStart(season + 1);
}

/** The Monday a week starts on, as `2026-12-14` in Seoul. */
export function seasonDate(season: number): string {
  return new Date(seasonStart(season) + SEASON_OFFSET_MS).toISOString().slice(0, 10);
}

/** How much of a week is left, cut into days and hours for a countdown. */
export function seasonLeft(endsAt: number, now: number): { days: number; hours: number; minutes: number } {
  const left = Math.max(0, endsAt - now);
  return {
    days: Math.floor(left / (24 * 60 * 60_000)),
    hours: Math.floor(left / (60 * 60_000)) % 24,
    minutes: Math.floor(left / 60_000) % 60,
  };
}
