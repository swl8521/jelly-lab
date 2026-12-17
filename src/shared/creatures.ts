import { roll } from "./creatureMotion.mjs";

/**
 * The Moon's creatures, as the page reads them.
 *
 * One creature is one robot that has read this site: the server hatches them
 * from its own traffic (`server/creatures.mjs`) and hands over a seed, a
 * **leg** - where it is walking from, where to, and between which two times -
 * and a few timestamps. Everything else, where it is now and how big it has
 * grown, is worked out here from those and the clock.
 *
 * Which is what makes it a shared world rather than a hundred private ones.
 * The server sends no positions and no frames: two browsers that agree on the
 * time draw the same creature in the same spot, and a browser that arrives an
 * hour late draws it where the others see it, not where it started.
 */

/**
 * One leg of a creature's walk: the whole of its movement.
 *
 * Two ends and two times. Where it is now is the ratio between them, run
 * along the great circle from one end to the other, so there is nothing to
 * send over the wire as it walks and nothing to agree about afterwards.
 */
export interface Leg {
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  startedAt: number;
  arriveAt: number;
  /** The stone waiting at the far end, if the far end is a stone. */
  stone: number | null;
}

/** One creature, exactly as `/api/shared/creatures` sends it. */
export interface Creature {
  id: string;
  botType: string;
  verified: boolean;
  claimed: boolean;
  level: number;
  seed: number;
  speed: number;
  spawnLat: number;
  spawnLon: number;
  spawnedAt: number;
  firstSeen: number;
  lastSeen: number;
  totalRequests: number;
  effectiveVisits: number;
  /** From before sleep was taken away, and never read. */
  motion?: number;
  /**
   * How many stones it has picked up, and the last few by number.
   *
   * Optional, because a server from before the stones sends neither. Then it
   * has taken none, which for that server was true.
   */
  stones?: number;
  recent?: readonly number[];
  /**
   * The leg it is walking now.
   *
   * Optional, because a server from before the legs sends none. Then it
   * stands where it was born and only wobbles, which is the one honest thing
   * to draw when nobody has said where it is going.
   */
  leg?: Leg | null;
  /** The leg after this one, sent early so the arrival is not a gap. */
  next?: Leg | null;
  revision: number;
}

/**
 * One thing that happened on the Moon, as the server wrote it down.
 *
 * Three things cannot be read off a creature's timestamps afterwards: that
 * it was born (the time is in `spawnedAt`, but not the fact that the page
 * missed it), that a visit took it up a level, and that a visit woke it.
 * The server notes those three as they happen and the board reads them.
 */
/**
 * The number a creature is known by: the order it was born in.
 *
 * The server hands out `c1`, `c2`, `c3` as they stand up, so the number is
 * already unique and already in birth order - there is nothing to invent.
 * Four robots that would not say who they are are all called `정체불명의
 * 생명체`, and a list of four lines with one name on them tells a person
 * nothing (2026-12-15 사용자 지적). Null for an id that holds no number,
 * which is only ever a server older than this one.
 */
export function numberOf(id: string): number | null {
  const digits = /(\d+)$/.exec(id);
  return digits ? Number(digits[1]) : null;
}

export interface CreatureEvent {
  id: string;
  botType: string;
  what: Happening;
  /** The level it stood at when this happened. */
  level: number;
  /** The server's clock when it happened. */
  at: number;
  /** The revision it took, so a page asks only for what it has not seen. */
  clock: number;
  /** Which stone, when what happened was taking one. */
  stone?: number;
}

export const HAPPENINGS = ["born", "grew", "woke", "took"] as const;
export type Happening = typeof HAPPENINGS[number];

/**
 * How many events a page keeps.
 *
 * The same number the server remembers (`MOST_EVENTS` in
 * `server/creatures.mjs`): a page that has been open for days should hold
 * what the server would hand a page that has just arrived, and no more.
 */
export const KEPT_EVENTS = 60;

/** A kind's totals, the creatures that have already left included. */
export interface CreatureTotals {
  botType: string;
  creatures: number;
  requests: number;
}

/** The kinds the Moon has a name and a colour for. */
export const BOT_TYPES = ["googlebot", "bingbot", "gptbot", "claudebot", "facebookpreview", "yeti", "daumbot", "other"] as const;
export type BotType = typeof BOT_TYPES[number];

export function botTypeOf(value: string): BotType {
  return (BOT_TYPES as readonly string[]).includes(value) ? value as BotType : "other";
}

/**
 * The colour of a creature's core, by the robot it came from.
 *
 * A game's colours, and nothing more: they say nothing about what the real
 * crawler is or does.
 */
export const CORE_COLOURS: Record<BotType, number> = {
  googlebot: 0x5b9dff,
  bingbot: 0x4fcf8a,
  gptbot: 0xa983ff,
  claudebot: 0xff9a52,
  facebookpreview: 0x638aff,
  yeti: 0xacdc53,
  daumbot: 0xd88bff,
  other: 0xc9b8c6,
};

/** A colour as one number, from a hue in degrees and a plain 0-to-1 pair. */
function colourOfHsl(hue: number, saturation: number, lightness: number): number {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const sixth = ((hue % 360) + 360) % 360 / 60;
  const second = chroma * (1 - Math.abs(sixth % 2 - 1));
  const base = lightness - chroma / 2;
  const [red, green, blue] = sixth < 1 ? [chroma, second, 0]
    : sixth < 2 ? [second, chroma, 0]
      : sixth < 3 ? [0, chroma, second]
        : sixth < 4 ? [0, second, chroma]
          : sixth < 5 ? [second, 0, chroma]
            : [chroma, 0, second];
  const byte = (value: number) => Math.round(Math.min(1, Math.max(0, value + base)) * 255);
  return (byte(red) << 16) | (byte(green) << 8) | byte(blue);
}

/**
 * The colour this one creature wears.
 *
 * A robot that says who it is wears its kind's colour, and four of them do.
 * The ones that will not say are all `other`, and all one pale mauve: on the
 * ground and on the map they were four dots nobody could tell apart
 * (2026-12-15 사용자 요청). So an unnamed one takes a hue of its own, from
 * the number it was born with, spread by the golden angle so that two in a
 * row are never near each other. Pale and barely coloured, all of them, so
 * that the family still reads as "not saying" beside the four bright kinds.
 *
 * Worked out from the id rather than stored, so every page that has the same
 * creature draws it the same colour, today and in a year.
 */
export function coreColourOf(botType: string, id: string): number {
  const kind = botTypeOf(botType);
  if (kind !== "other") return CORE_COLOURS[kind];
  const number = numberOf(id);
  if (number === null) return CORE_COLOURS.other;
  return colourOfHsl(number * 137.508, 0.34, 0.74);
}

/**
 * How wide a creature is, in units, at the level it has reached.
 *
 * On a log scale with a ceiling, as the ladder itself is: a robot that has
 * called ten thousand times is not to be a thousand times the size of one
 * that called once.
 */
export function sizeOf(one: Creature): number {
  return 0.7 + Math.log1p(Math.max(0, one.level)) * 0.55;
}

/**
 * How many stones a creature's core shines for, at the top.
 *
 * A ceiling on purpose: the number of stones is something a person can make
 * (every visit places one), so it is not left open at the top the way the
 * crawler's own visits are (로드맵 A절 4).
 */
export const STONES_FOR_FULL_LIGHT = 300;

/**
 * How brightly a creature's core burns, from 0.85 to 1.30.
 *
 * The crawler's visits make it **big** and the stones it has fetched make it
 * **bright**: two axes, never added together. The handle itself is the one
 * the energy used to turn, which fell empty when sleep was taken away.
 */
export function coreLightOf(one: Creature): number {
  const stones = Math.max(0, one.stones ?? 0);
  return 0.85 + Math.min(1, stones / STONES_FOR_FULL_LIGHT) * 0.45;
}

/**
 * How far a creature sways off the straight line, in units.
 *
 * The leg does the travelling - thousands of kilometres of it - so these are
 * only enough to keep the walk from reading as a ruled line: two loops of
 * different sizes, eight kilometres between them (2026-12-15 사용자 결정,
 * 로드맵 A절 3-라).
 */
export { WOBBLE } from "./creatureMotion.mjs";

/**
 * How long the sway takes to die away at each end of a leg, in milliseconds.
 *
 * The sway fades at waypoints so adjacent legs meet without a jump.
 * This is independent of stones: collecting never steers a creature.
 */
export { TAPER_MS } from "./creatureMotion.mjs";

export { slerp, legAt, creatureAt } from "./creatureMotion.mjs";

/**
 * How long a creature takes to rise out of the ground when it is born.
 *
 * Short, because the thing worth watching is that it happened at all, and
 * because nobody is told in advance to look. Long enough that somebody
 * standing nearby sees a rising rather than an appearing.
 */
export const BIRTH_MS = 2_600;

/**
 * How young a creature has to be for its birth to be worth drawing.
 *
 * **This one cannot be read off the clock, and here is why.** Everything
 * else about a creature is a function of the time, so two browsers agree
 * without being told anything. A birth cannot be: the page hears about a new
 * creature when it next polls, which is up to {@link CREATURE_POLL_MS} away,
 * and a two-second rising anchored to the moment of birth would be over
 * before anybody was told it had begun. Nobody would ever see one.
 *
 * So the rising runs from **when the page first learns of the creature**,
 * and this is the guard on it: only a creature born in the last few minutes
 * rises. One walked up to an hour later is already standing, which is the
 * part that would actually be wrong to get wrong - a birth replayed for
 * every passer-by would be a lie about when it happened.
 *
 * The cost is that two browsers can watch the same birth up to half a minute
 * apart. They still draw it in the same place; only the flourish is local.
 */
export const BIRTH_FRESH_MS = 3 * 60_000;

/** Whether this creature is new enough that its birth is still news. */
export function justBorn(one: Creature, now: number): boolean {
  const since = now - one.spawnedAt;
  return since >= 0 && since < BIRTH_FRESH_MS;
}

/**
 * How far a creature has risen out of the ground: 0 as it starts, 1 once it
 * stands. `since` is the time from the start of the rising, in milliseconds.
 *
 * A signal from the Earth reached the surface and what was lying there stood
 * up: that is what this draws.
 */
export function risenBy(since: number): number {
  if (!(since > 0)) return 0;
  if (since >= BIRTH_MS) return 1;
  // Fast out of the ground and slow into place, which is how something
  // heavy settles.
  return 1 - (1 - since / BIRTH_MS) ** 3;
}

/**
 * How high above the ground a creature floats, in units.
 *
 * It bobs, and the bobbing is the one part of this that is allowed to run off
 * the drawing clock, because nobody compares the height of a creature between
 * two browsers.
 */
export function floatOf(one: Creature, drawnAt: number): number {
  const rest = 0.35 + sizeOf(one) * 0.5;
  return rest + Math.sin(drawnAt / 1400 + roll(one.seed, 3) * 6.28) * 0.18;
}
