export const WEEK_MS: number;
export const SEASON_OFFSET_MS: number;
export const SEASON_ANCHOR_MS: number;
/** Which week this moment belongs to. */
export function seasonOf(now: number): number;
/** When a week ends, which is when the next one begins. */
export function seasonEnd(season: number): number;
