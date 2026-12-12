import { ROCK_KINDS, type RockSpecimen } from "./rockCatalog";
import { MOON_SPHERE_RADIUS, towards } from "../world/moon";

/**
 * Random piles of rare rocks that appear while the Moon is being mined.
 *
 * The room drops them, not the page: the server picks the seed and says when
 * the pile goes, and every page builds the same thirty rocks from that seed,
 * in the same patch of ground. See `server/rocks.mjs` for the pacing.
 */
/** One pile: thirty rare rocks, close enough together to clear in a few presses. */
export const EVENT_SIZE = 30;
export const EVENT_SPREAD = 2.4;

export interface RockEvent {
  seed: number;
  lat: number;
  lon: number;
  /** When the pile goes, as a wall clock reading, or 0 for one built to be read. */
  endsAt: number;
  sites: { id: string; direction: { x: number; y: number; z: number }; size: number; turn: number; specimen: RockSpecimen }[];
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
      // Rare throughout for now; the other grades get events of their own later.
      specimen: { kind, rarity: "rare", id: `${kind}:rare` } as RockSpecimen,
    };
  });
  return { seed, lat, lon, endsAt, sites };
}

export function eventRockId(seed: number, index: number): string { return `e:${seed}/${index}`; }

/** The specimen behind an event rock's id, or undefined when it is an ordinary rock. */
export function eventSpecimenOf(id: string): RockSpecimen | undefined {
  const match = /^e:(\d+)\/(\d+)$/.exec(id);
  return match ? eventAt(Number(match[1])).sites[Number(match[2])]?.specimen : undefined;
}

/** What is left of a pile's time, written as 9:05. Never negative. */
export function remainingText(endsAt: number, now: number): string {
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}
