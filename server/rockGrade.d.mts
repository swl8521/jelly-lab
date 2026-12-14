/** What a rock's id says about it without a key. The grade is in judge.d.mts. */

export const ROCK_KINDS: readonly string[];

/** Whether this is an id the Moon could have made at all. */
export function isRockId(id: unknown): boolean;
/** What kind of rock an id stands for, or null for an id we cannot read. */
export function kindOf(id: unknown): string | null;
/** Which region a rock came from, or null for an id we cannot read. */
export function regionOf(id: unknown): string | null;
