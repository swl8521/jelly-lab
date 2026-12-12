/**
 * The weeks the country ranking is run in.
 *
 * The same three numbers as `src/shared/season.ts`, because the server is
 * what actually clears the board and the page is what counts down to it.
 * `season.test.mjs` holds the two to each other.
 */
export const WEEK_MS = 7 * 24 * 60 * 60_000;
/** Seoul is nine hours ahead, all year round. */
export const SEASON_OFFSET_MS = 9 * 60 * 60_000;
/** 1970-01-05 00:00 KST, a Monday: where the weeks are counted from. */
export const SEASON_ANCHOR_MS = 4 * 24 * 60 * 60_000 - SEASON_OFFSET_MS;

/** Which week this moment belongs to. */
export function seasonOf(now) {
  return Math.floor((now - SEASON_ANCHOR_MS) / WEEK_MS);
}

/** When a week ends, which is when the next one begins. */
export function seasonEnd(season) {
  return SEASON_ANCHOR_MS + (season + 1) * WEEK_MS;
}
