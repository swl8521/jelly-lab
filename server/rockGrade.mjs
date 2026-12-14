/**
 * What a rock's id says about it without a key.
 *
 * Which region it came from and which of the four kinds it is - neither of
 * which says anything about what it is worth. **What it is worth is
 * not here**: that is `server/judge.mjs`, which needs the key, because a
 * grade the page can work out is a grade nobody has to wait for
 * (2026-12-14 사용자 기획, 3단계). The kind is still a plain hash of the id
 * and the page reads it the same way (`src/shared/rockCatalog.ts`), because
 * a kind is a name, not a prize.
 */

/**
 * The one shape a rock id has.
 *
 * `e:<seed>/<index>` - a rock from a pile of rare rocks - was the other, and
 * the piles are gone (2026-12-14 사용자 지시). An id of that shape is not a
 * rock now, so the lab will not take one and the judge calls it common.
 */
const ORDINARY = /^\d+:\d+\/\d+$/;

function hash(text) {
  let value = 2166136261;
  for (const letter of text) value = Math.imul(value ^ letter.charCodeAt(0), 16777619) >>> 0;
  return value;
}

/** Whether this is an id the Moon could have made at all. */
export function isRockId(id) {
  return typeof id === "string" && id.length <= 40 && ORDINARY.test(id);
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
  return ROCK_KINDS[hash(`${id}:kind`) % ROCK_KINDS.length];
}

/** Which region a rock came from, as the page writes it. */
export function regionOf(id) {
  const match = typeof id === "string" ? ORDINARY.exec(id) : null;
  return match ? match[0].slice(0, match[0].lastIndexOf("/")) : null;
}
