import * as THREE from "three";
import { basisAt } from "../objects/MoonGlobe";
import { degreesOf, placeOf, towards } from "../world/moon";
import { MOON_PLACES, type MoonPlace } from "../world/moonPlaces";
import { spherePartition } from "./partition";

// NASA NSSDC Apollo landing-site coordinates: lunar module, degrees north/east.
export const APOLLO_11 = { lat: 0.67416, lon: 23.47314 };
/**
 * How long standing in a region takes to open its name.
 *
 * Five seconds (2026-12-15 사용자 지시). A name is for having gone there,
 * so going there is the whole of what it asks.
 */
export const REGION_NAME_MS = 5_000;
/**
 * What a name used to cost: fifty rocks out of that region's ground.
 *
 * Only `readMiningSave` reads it now, to keep the names a save had already
 * earned the old way.
 */
export const REGION_NAME_COST = 50;
export const APOLLO_PLACE: MoonPlace = { name: "Apollo 11 · Tranquility Base", ...placeOf(APOLLO_11.lat, APOLLO_11.lon), wide: 20, rank: 1, round: false };
export const APOLLO_DIRECTION = towards(APOLLO_11.lat, APOLLO_11.lon);
const APOLLO_KEY = spherePartition().keyOf(APOLLO_DIRECTION);
const named = MOON_PLACES.map(place => ({ place, direction: towards(degreesOf(place.x, place.z).lat, degreesOf(place.x, place.z).lon) }));
const names = new Map<string, string>();
export function regionName(key: string): string {
  if (key === APOLLO_KEY) return APOLLO_PLACE.name;
  const held = names.get(key);
  if (held) return held;
  const point = spherePartition().centreOf(key);
  const centre = new THREE.Vector3(point.x, point.y ?? 0, point.z).normalize();
  let nearest = named[0]; let distance = Infinity;
  for (const one of named) {
    const apart = centre.distanceToSquared(new THREE.Vector3(one.direction.x, one.direction.y, one.direction.z));
    if (apart < distance) { nearest = one; distance = apart; }
  }
  names.set(key, nearest.place.name);
  return nearest.place.name;
}
/**
 * Look north from the south so east-west ground labels read horizontally.
 *
 * `where` is the spot to stand on, the Apollo 11 site unless a save says the
 * page was somewhere else when it was last closed.
 */
export function miningStartPose(radius: number, where: { x: number; y: number; z: number } = APOLLO_DIRECTION) {
  const up = new THREE.Vector3(where.x, where.y, where.z).normalize();
  const frame = basisAt(up.x, up.y, up.z);
  const target = up.clone().multiplyScalar(radius);
  const camera = target.clone().addScaledVector(up, 10)
    .addScaledVector(new THREE.Vector3(frame.north.x, frame.north.y, frame.north.z), -9);
  return { up, target, camera };
}
