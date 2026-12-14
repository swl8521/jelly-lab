/**
 * What a rock's id says about it without a key.
 *
 * Which pile it came from, which region, and which of the four kinds it is -
 * none of which says anything about what it is worth. **What it is worth is
 * not here**: that is `server/judge.mjs`, which needs the key, because a
 * grade the page can work out is a grade nobody has to wait for
 * (2026-12-14 사용자 기획, 3단계). The kind is still a plain hash of the id
 * and the page reads it the same way (`src/shared/rockCatalog.ts`), because
 * a kind is a name, not a prize.
 */

/**
 * How long one pile of rare rocks stands, and how often the next drops.
 *
 * A pile is **the clock**, not a register (2026-12-14, 5단계). It used to be
 * `server/rocks.mjs` that picked a seed at random, wrote it down and handed
 * it out; that register is gone with the claims it existed for, and the seed
 * is now the half hour itself. Every browser works out the same pile from
 * the server's clock, and the server can tell from an id alone whether the
 * pile it came from was standing - which is what keeps `e:` ids from being
 * a rare rock anybody can write out by hand.
 */
export const EVENT_INTERVAL_MS = 30 * 60_000;

/** The seed of the pile standing at this moment. */
export function eventSeedAt(now) {
  return Math.floor(now / EVENT_INTERVAL_MS);
}

/** When the pile of a seed goes, as a wall clock reading. */
export function eventEndsAt(seed) {
  return (seed + 1) * EVENT_INTERVAL_MS;
}

const ORDINARY = /^\d+:\d+\/\d+$/;
const FROM_EVENT = /^e:(\d+)\/(\d+)$/;

function hash(text) {
  let value = 2166136261;
  for (const letter of text) value = Math.imul(value ^ letter.charCodeAt(0), 16777619) >>> 0;
  return value;
}

/** Whether this is an id the Moon could have made at all. */
export function isRockId(id) {
  return typeof id === "string" && id.length <= 40 && (ORDINARY.test(id) || FROM_EVENT.test(id));
}

/** The seed of the pile an id belongs to, or null for an ordinary rock. */
export function eventSeedOf(id) {
  const match = typeof id === "string" ? FROM_EVENT.exec(id) : null;
  return match ? Number(match[1]) : null;
}

/**
 * The four kinds of rock, in the page's own order.
 *
 * `src/shared/rockCatalog.ts` holds the same four, and the kind is picked by
 * index, so the order **is** the data: swapping two would rename every
 * specimen anybody has found. `rock-grade.test.mjs` holds the two lists to
 * each other.
 */
export const ROCK_KINDS = ["basalt", "anorthosite", "breccia", "glass"];

/** What kind of rock an id stands for, or null for an id we cannot read. */
export function kindOf(id) {
  if (!isRockId(id)) return null;
  const pile = FROM_EVENT.exec(id);
  // A pile's rocks are rolled from the pile, not from a cell.
  if (pile) return ROCK_KINDS[hash(`event/${pile[1]}/${pile[2]}`) % ROCK_KINDS.length];
  return ROCK_KINDS[hash(`${id}:kind`) % ROCK_KINDS.length];
}

/**
 * Which region a rock came from, as the page writes it.
 *
 * Only ordinary rocks belong to one: a pile stands wherever the room dropped
 * it and earns no region its name (`src/shared/miningRegions.ts`).
 */
export function regionOf(id) {
  const match = typeof id === "string" ? ORDINARY.exec(id) : null;
  return match ? match[0].slice(0, match[0].lastIndexOf("/")) : null;
}
