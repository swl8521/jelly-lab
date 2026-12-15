import { latLonOf, MOON_SPHERE_RADIUS, towards } from "../world/moon";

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
export const BOT_TYPES = ["googlebot", "bingbot", "gptbot", "claudebot", "other"] as const;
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
export const WOBBLE = [0.55, 0.25] as const;

/**
 * How long the sway takes to die away at each end of a leg, in milliseconds.
 *
 * It has to be nothing at both ends. At the far end because a creature eight
 * kilometres off its stone would take a stone it is not standing on; at the
 * near end because the leg before it ended there, swaying by nothing, and a
 * creature may not jump between two legs.
 */
export const TAPER_MS = 60_000;

/** A number from a seed, the same everywhere, in 0 to 1. */
function roll(seed: number, index: number): number {
  let value = (seed ^ (index * 0x9e3779b9)) >>> 0;
  value = Math.imul(value ^ (value >>> 15), 0x85ebca6b) >>> 0;
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35) >>> 0;
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

interface Spot { x: number; y: number; z: number }

/**
 * A point along the great circle from `a` to `b`, both unit directions.
 *
 * `sin Ω` is the divisor, so it breaks in two places and both are handled
 * here: the same point twice (there is no circle, and `a` is the answer) and
 * the antipode (there are infinitely many, and the straight line between them
 * is as good as any). The server aims a hair short of the antipode so the
 * second never happens in practice - but a NaN would be a creature that
 * vanishes, so it is caught anyway.
 */
export function slerp(a: Spot, b: Spot, t: number): Spot {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const dot = Math.min(1, Math.max(-1, a.x * b.x + a.y * b.y + a.z * b.z));
  const omega = Math.acos(dot);
  const sine = Math.sin(omega);
  if (!(Math.abs(sine) > 1e-6)) {
    if (dot > 0) return a;
    // Opposite points: any circle through them will do, so one is picked -
    // the one through whichever axis `a` leans on least. Mixing the two ends
    // straight would give the middle of the Moon at halfway, which is to say
    // nothing at all.
    const axis = Math.abs(a.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const along = a.x * axis.x + a.y * axis.y + a.z * axis.z;
    const side = { x: axis.x - a.x * along, y: axis.y - a.y * along, z: axis.z - a.z * along };
    const length = Math.hypot(side.x, side.y, side.z) || 1;
    const turn = Math.PI * t;
    const far = Math.sin(turn) / length;
    return {
      x: a.x * Math.cos(turn) + side.x * far,
      y: a.y * Math.cos(turn) + side.y * far,
      z: a.z * Math.cos(turn) + side.z * far,
    };
  }
  const near = Math.sin((1 - t) * omega) / sine;
  const far = Math.sin(t * omega) / sine;
  return {
    x: a.x * near + b.x * far,
    y: a.y * near + b.y * far,
    z: a.z * near + b.z * far,
  };
}

/**
 * Which leg a creature is walking at this moment.
 *
 * The server sends the one it has started and one more, because the page
 * hears about an arrival up to half a minute late: past the arrival, the leg
 * that was sent early is the one to draw.
 */
export function legAt(one: Creature, now: number): Leg | null {
  const leg = one.leg ?? null;
  const next = one.next ?? null;
  if (leg && now < leg.arriveAt) return leg;
  if (next && (!leg || next.startedAt >= leg.arriveAt)) return next;
  return leg;
}

/** How far along a leg the clock is, from 0 to 1. */
function progress(leg: Leg, now: number): number {
  const span = leg.arriveAt - leg.startedAt;
  if (!(span > 0)) return 1;
  return Math.min(1, Math.max(0, (now - leg.startedAt) / span));
}

/**
 * Where a creature is now, as a unit direction out from the Moon's centre.
 *
 * Worked out from the leg and the clock alone, so everybody who asks at the
 * same moment gets the same answer - no frame rate in it, and nothing over
 * the wire but two ends and two times.
 */
export function creatureAt(one: Creature, now: number): Spot {
  const leg = legAt(one, now);
  const base = leg
    ? slerp(towards(leg.fromLat, leg.fromLon), towards(leg.toLat, leg.toLon), progress(leg, now))
    : towards(one.spawnLat, one.spawnLon);
  // Nothing to sway at either end of a leg: the arrival has to be exactly the
  // stone, and the departure exactly where the leg before it ended.
  const fade = leg
    ? Math.max(0, Math.min(1, (now - leg.startedAt) / TAPER_MS, (leg.arriveAt - now) / TAPER_MS))
    : 1;
  if (!(fade > 0)) return base;

  const seconds = ((leg ? now - leg.startedAt : now - one.spawnedAt) || 0) / 1000;
  const place = latLonOf(base.x, base.y, base.z);
  const phi = (place.lat * Math.PI) / 180;
  const lambda = (place.lon * Math.PI) / 180;
  // North and east where it stands, the same two the map and the compass use.
  const north = { x: -Math.sin(phi) * Math.sin(lambda), y: Math.cos(phi), z: -Math.sin(phi) * Math.cos(lambda) };
  const east = { x: Math.cos(lambda), y: 0, z: -Math.sin(lambda) };

  let offNorth = 0;
  let offEast = 0;
  WOBBLE.forEach((reach, loop) => {
    // The bigger loop carries most of the speed, so the sway has a long
    // swing with a smaller wobble on top of it rather than two of the same.
    const share = loop === 0 ? 0.72 : 0.28;
    const turn = (one.speed * share) / reach;
    offNorth += reach * fade * Math.sin(turn * seconds + roll(one.seed, loop) * Math.PI * 2);
    offEast += reach * fade * Math.cos(turn * seconds + roll(one.seed, loop + 8) * Math.PI * 2);
  });

  const point = {
    x: base.x + (north.x * offNorth + east.x * offEast) / MOON_SPHERE_RADIUS,
    y: base.y + (north.y * offNorth + east.y * offEast) / MOON_SPHERE_RADIUS,
    z: base.z + (north.z * offNorth + east.z * offEast) / MOON_SPHERE_RADIUS,
  };
  const length = Math.hypot(point.x, point.y, point.z) || 1;
  return { x: point.x / length, y: point.y / length, z: point.z / length };
}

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
