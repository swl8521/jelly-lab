import { ROCK_KINDS, type RockKind } from "./rockCatalog";
import { MOON_SPHERE_RADIUS, towards } from "../world/moon";

/**
 * Piles of rare rocks that appear while the Moon is being mined.
 *
 * **The clock drops them** (2026-12-14, 5단계). A register used to pick the
 * seed at random and hand it out (`server/rocks.mjs`, gone with the claims it
 * was there for); the seed is now the half hour itself, so every page works
 * out the same pile from the server's clock, and nobody has to be told.
 * `server/rockGrade.mjs` holds the same two numbers, because the server reads
 * an id the same way to tell whether its pile was standing.
 */
/** How long one pile stands, and how often the next drops. */
export const EVENT_INTERVAL_MS = 30 * 60_000;
/** One pile: thirty rare rocks, close enough together to clear in a few presses. */
export const EVENT_SIZE = 30;
export const EVENT_SPREAD = 2.4;

export interface RockEvent {
  seed: number;
  lat: number;
  lon: number;
  /** When the pile goes, as a wall clock reading, or 0 for one built to be read. */
  endsAt: number;
  sites: { id: string; direction: { x: number; y: number; z: number }; size: number; turn: number; kind: RockKind }[];
}

function hash(text: string): number {
  let value = 2166136261;
  for (const letter of text) value = Math.imul(value ^ letter.charCodeAt(0), 16777619) >>> 0;
  return value;
}

/**
 * The pile a seed stands for, the same every time it is read: the save only
 * keeps rock ids, so what was mined has to be recognisable after a reload.
 * Latitude comes through an arcsine so the poles get no more piles than their
 * share of the surface.
 */
export function eventAt(seed: number, endsAt = 0): RockEvent {
  let state = hash(`event/${seed}`);
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const lat = (Math.asin(2 * random() - 1) * 180) / Math.PI;
  const lon = random() * 360 - 180;
  const centre = towards(lat, lon);
  const north = { x: -Math.sin(lat * Math.PI / 180) * Math.sin(lon * Math.PI / 180),
    y: Math.cos(lat * Math.PI / 180), z: -Math.sin(lat * Math.PI / 180) * Math.cos(lon * Math.PI / 180) };
  const east = { x: Math.cos(lon * Math.PI / 180), y: 0, z: -Math.sin(lon * Math.PI / 180) };
  const sites = Array.from({ length: EVENT_SIZE }, (_, index) => {
    const angle = random() * Math.PI * 2;
    const reach = EVENT_SPREAD * Math.sqrt(random()) / MOON_SPHERE_RADIUS;
    const offsetNorth = Math.cos(angle) * reach, offsetEast = Math.sin(angle) * reach;
    const point = { x: centre.x + north.x * offsetNorth + east.x * offsetEast,
      y: centre.y + north.y * offsetNorth + east.y * offsetEast,
      z: centre.z + north.z * offsetNorth + east.z * offsetEast };
    const length = Math.hypot(point.x, point.y, point.z);
    const kind = ROCK_KINDS[hash(`event/${seed}/${index}`) % ROCK_KINDS.length].id;
    return {
      id: eventRockId(seed, index),
      direction: { x: point.x / length, y: point.y / length, z: point.z / length },
      size: 0.75 + random() * 0.8, turn: random() * Math.PI * 2,
      // The kind, and not what it is worth: a pile is rare throughout and the
      // server knows it from the id, but this side is told no grade at all.
      kind,
    };
  });
  return { seed, lat, lon, endsAt, sites };
}

export function eventRockId(seed: number, index: number): string { return `e:${seed}/${index}`; }

/** The seed of the pile standing at this moment. */
export function pileSeedAt(now: number): number {
  return Math.floor(now / EVENT_INTERVAL_MS);
}

/** The pile standing at this moment, and when it goes. */
export function pileAt(now: number): RockEvent {
  const seed = pileSeedAt(now);
  return eventAt(seed, (seed + 1) * EVENT_INTERVAL_MS);
}

/** Which kind an event rock's id stands for, or undefined for an ordinary rock. */
export function eventKindOf(id: string): RockKind | undefined {
  const match = /^e:(\d+)\/(\d+)$/.exec(id);
  return match ? eventAt(Number(match[1])).sites[Number(match[2])]?.kind : undefined;
}

/** What is left of a pile's time, written as 9:05. Never negative. */
export function remainingText(endsAt: number, now: number): string {
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}
