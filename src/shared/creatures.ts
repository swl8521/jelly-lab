import { MOON_SPHERE_RADIUS, towards } from "../world/moon";

/**
 * The Moon's creatures, as the page reads them.
 *
 * One creature is one robot that has read this site: the server hatches them
 * from its own traffic (`server/creatures.mjs`) and hands over a seed, a
 * place and a few timestamps. Everything else - where it is now, how awake it
 * is, how big it has grown - is worked out here, from those and the clock.
 *
 * Which is what makes it a shared world rather than a hundred private ones.
 * The server sends no positions and no frames: two browsers that agree on the
 * time draw the same creature in the same spot, and a browser that arrives an
 * hour late draws it where the others see it, not where it started.
 */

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
  /**
   * How long this creature has spent awake, in milliseconds, up to
   * `lastSeen`. The one thing the clock cannot say on its own: how long a
   * creature slept between two visits is in neither timestamp.
   *
   * Optional, because a server from before this sends none. Then it is taken
   * as having been awake since it was born, which is what that server's
   * Moon was drawing anyway.
   */
  motion?: number;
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
}

export const HAPPENINGS = ["born", "grew", "woke"] as const;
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

/**
 * How long a creature's energy lasts after the last signal reached it.
 *
 * The energy is the signal, running out: six hours after the robot's last
 * visit there is none left and the creature is asleep. Nothing is stored and
 * nothing ticks - it is this number, that timestamp and the clock.
 */
export const ENERGY_MS = 6 * 60 * 60_000;
/** How long after the last visit each stage of the life gives way to the next. */
export const STAGES = [
  { stage: "lively", until: 10 * 60_000 },
  { stage: "calm", until: 60 * 60_000 },
  { stage: "slow", until: ENERGY_MS },
  { stage: "asleep", until: 24 * 60 * 60_000 },
  { stage: "fossil", until: 7 * 24 * 60 * 60_000 },
] as const;
export type Stage = typeof STAGES[number]["stage"] | "gone";

/** How much of its energy a creature has left, from 1 down to 0. */
export function energyOf(one: Creature, now: number): number {
  const elapsed = Math.max(0, now - one.lastSeen);
  return Math.max(0, 1 - elapsed / ENERGY_MS);
}

/** Which stage of its life a creature is in. */
export function stageOf(one: Creature, now: number): Stage {
  const elapsed = Math.max(0, now - one.lastSeen);
  for (const step of STAGES) if (elapsed < step.until) return step.stage;
  return "gone";
}

/** Whether a creature is still moving about: it is not, once it is asleep. */
export function awake(one: Creature, now: number): boolean {
  return energyOf(one, now) > 0;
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
 * How far a creature wanders from where it was born, in units.
 *
 * Bounded on purpose. The Moon is 1,091 units round and a creature's place is
 * read off a map and walked to, so one that drifted wherever the clock took
 * it would not be there when anybody arrived. Two loops of different sizes
 * and speeds, so the path reads as roaming rather than as a circle: at most
 * these two added together, about forty kilometres, from the spawn.
 */
const WANDER = [3.2, 1.1] as const;

/** A number from a seed, the same everywhere, in 0 to 1. */
function roll(seed: number, index: number): number {
  let value = (seed ^ (index * 0x9e3779b9)) >>> 0;
  value = Math.imul(value ^ (value >>> 15), 0x85ebca6b) >>> 0;
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35) >>> 0;
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

/**
 * How long this creature has been on the move, in seconds.
 *
 * The clock stops when the energy does, so a sleeping creature is still -
 * and it starts again **from where it stopped**. That is what `motion` is
 * for: the sleep between two visits is in neither timestamp, so the server
 * counts the waking and sends the total. Without it a creature that slept a
 * day would wake a day's walk away from where anybody last saw it.
 */
function travelled(one: Creature, now: number): number {
  const before = one.motion ?? Math.max(0, one.lastSeen - one.spawnedAt);
  const since = Math.min(Math.max(0, now - one.lastSeen), ENERGY_MS);
  return (before + since) / 1000;
}

/**
 * Where a creature is now, as a unit direction out from the Moon's centre.
 *
 * Worked out from the seed and the clock alone, so everybody who asks at the
 * same moment gets the same answer - no frame rate in it, and nothing to send
 * over the wire but the seed.
 */
export function creatureAt(one: Creature, now: number): { x: number; y: number; z: number } {
  const seconds = travelled(one, now);
  const centre = towards(one.spawnLat, one.spawnLon);
  const phi = (one.spawnLat * Math.PI) / 180;
  const lambda = (one.spawnLon * Math.PI) / 180;
  // North and east where it stands, the same two the map and the compass use.
  const north = { x: -Math.sin(phi) * Math.sin(lambda), y: Math.cos(phi), z: -Math.sin(phi) * Math.cos(lambda) };
  const east = { x: Math.cos(lambda), y: 0, z: -Math.sin(lambda) };

  let offNorth = 0;
  let offEast = 0;
  WANDER.forEach((reach, loop) => {
    // The bigger loop carries most of the speed, so the path has a long sweep
    // with a smaller wobble on top of it rather than two of the same.
    const share = loop === 0 ? 0.72 : 0.28;
    const turn = (one.speed * share) / reach;
    offNorth += reach * Math.sin(turn * seconds + roll(one.seed, loop) * Math.PI * 2);
    offEast += reach * Math.cos(turn * seconds + roll(one.seed, loop + 8) * Math.PI * 2);
  });

  const point = {
    x: centre.x + (north.x * offNorth + east.x * offEast) / MOON_SPHERE_RADIUS,
    y: centre.y + (north.y * offNorth + east.y * offEast) / MOON_SPHERE_RADIUS,
    z: centre.z + (north.z * offNorth + east.z * offEast) / MOON_SPHERE_RADIUS,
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
 * It bobs, and a sleeping one settles: the bobbing is the one part of this
 * that is allowed to run off the drawing clock, because nobody compares the
 * height of a creature between two browsers.
 */
export function floatOf(one: Creature, now: number, drawnAt: number): number {
  const rest = 0.35 + sizeOf(one) * 0.5;
  if (!awake(one, now)) return rest * 0.45;
  return rest + Math.sin(drawnAt / 1400 + roll(one.seed, 3) * 6.28) * 0.18;
}
