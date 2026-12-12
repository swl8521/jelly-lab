/**
 * Which rocks the Moon makes people share.
 *
 * Common rocks are plain material and nobody competes for them: they stay in
 * the browser that mined them. Rare and above are one of a kind, so the room
 * has to agree on who took each one, and that means the server has to be able
 * to tell the grades apart. The roll is the same FNV hash the page uses in
 * `src/shared/rockCatalog.ts`, and `rock-grade.test.mjs` holds the two to each
 * other so neither can drift alone.
 */

/** Rolls below this are rare, hero or legendary; above it, plain material. */
export const PRIZED_BELOW = 0.0551;

const ORDINARY = /^\d+:\d+\/\d+$/;
const FROM_EVENT = /^e:(\d+)\/(\d+)$/;

function hash(text) {
  let value = 2166136261;
  for (const letter of text) value = Math.imul(value ^ letter.charCodeAt(0), 16777619) >>> 0;
  return value;
}

/** The seed of the pile an id belongs to, or null for an ordinary rock. */
export function eventSeedOf(id) {
  const match = typeof id === "string" ? FROM_EVENT.exec(id) : null;
  return match ? Number(match[1]) : null;
}

/**
 * Whether a rock id is one the room shares.
 *
 * An event pile is rare throughout, so every rock in one counts. Anything that
 * is not an id at all is not shared, which is also how a client that sends
 * nonsense is answered: with a no, not an error.
 */
export function isPrized(id) {
  if (typeof id !== "string" || id.length > 40) return false;
  if (eventSeedOf(id) !== null) return true;
  if (!ORDINARY.test(id)) return false;
  return hash(`${id}:rarity:v2`) / 4294967296 < PRIZED_BELOW;
}
