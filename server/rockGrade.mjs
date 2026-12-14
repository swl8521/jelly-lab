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
/** The page's own grade boundaries, in `src/shared/rockCatalog.ts` order. */
const LEGENDARY_BELOW = 0.0001;
const HERO_BELOW = 0.0051;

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
 * What grade a rock id stands for.
 *
 * An event pile is rare throughout, so every rock in one is rare. Anything the
 * server cannot read as an id is common, which is also how a client that sends
 * nonsense is answered: with a no, not an error.
 */
export function gradeOf(id) {
  if (typeof id !== "string" || id.length > 40) return "common";
  if (eventSeedOf(id) !== null) return "rare";
  if (!ORDINARY.test(id)) return "common";
  const roll = hash(`${id}:rarity:v2`) / 4294967296;
  if (roll < LEGENDARY_BELOW) return "legendary";
  if (roll < HERO_BELOW) return "hero";
  return roll < PRIZED_BELOW ? "rare" : "common";
}

/**
 * What one rock of each grade is worth on the ranking board.
 *
 * The same table the page shows (`SCORE_VALUE` in `src/shared/mining.ts`),
 * and not the same as what it pays the player: a legendary rock is one in
 * twelve thousand, so it is worth a hundred to its country while paying the
 * player four hundred rocks. The server works the grade out from the
 * id itself rather than believing a number a client sends, so there is
 * nothing to inflate.
 */
export const SCORE_VALUE = { common: 0, rare: 1, hero: 5, legendary: 100 };

/** What these rocks are worth to a country: the grades the room can vouch for. */
export function worthOf(ids) {
  let worth = 0;
  for (const id of Array.isArray(ids) ? ids : []) worth += SCORE_VALUE[gradeOf(id)];
  return worth;
}

/** Whether a rock id is one the room shares: rare and above. */
export function isPrized(id) {
  return gradeOf(id) !== "common";
}

/**
 * The four kinds of rock, in the page's own order.
 *
 * `src/shared/rockCatalog.ts` holds the same four, and the kind is picked by
 * index, so the order **is** the data: swapping two would rename every
 * specimen anybody has found. `rock-grade.test.mjs` holds the two lists to
 * each other.
 *
 * The server needs these because the catalog is its own now: a collected
 * sample is written down as `kind:grade`, and the grade is never taken from
 * the page.
 */
export const ROCK_KINDS = ["basalt", "anorthosite", "breccia", "glass"];

/** What kind of rock an id stands for, or null for an id we cannot read. */
export function kindOf(id) {
  if (typeof id !== "string" || id.length > 40) return null;
  const pile = FROM_EVENT.exec(id);
  // A pile's rocks are rolled from the pile, not from a cell.
  if (pile) return ROCK_KINDS[hash(`event/${pile[1]}/${pile[2]}`) % ROCK_KINDS.length];
  if (!ORDINARY.test(id)) return null;
  return ROCK_KINDS[hash(`${id}:kind`) % ROCK_KINDS.length];
}

/** The catalog row a rock belongs to: `kind:grade`, or null for a bad id. */
export function specimenOf(id) {
  const kind = kindOf(id);
  return kind ? `${kind}:${gradeOf(id)}` : null;
}

/**
 * Which region a rock came from, as the page writes it.
 *
 * Only ordinary rocks belong to one: a pile stands wherever the room dropped
 * it and earns no region its name (`src/shared/miningRegions.ts`).
 */
export function regionOf(id) {
  const match = typeof id === "string" ? /^(\d+:\d+)\/\d+$/.exec(id) : null;
  return match ? match[1] : null;
}
