/** What a rock's id says about it without a key. The grade is in judge.d.mts. */

export const ROCK_KINDS: readonly string[];

/** How long one pile of rare rocks stands, and how often the next drops. */
export const EVENT_INTERVAL_MS: number;
/** The seed of the pile standing at this moment. */
export function eventSeedAt(now: number): number;
/** When the pile of a seed goes, as a wall clock reading. */
export function eventEndsAt(seed: number): number;

/** Whether this is an id the Moon could have made at all. */
export function isRockId(id: unknown): boolean;
/** The seed of the pile an id belongs to, or null for an ordinary rock. */
export function eventSeedOf(id: unknown): number | null;
/** What kind of rock an id stands for, or null for an id we cannot read. */
export function kindOf(id: unknown): string | null;
/** Which region a rock came from, or null for a pile's rock. */
export function regionOf(id: unknown): string | null;
