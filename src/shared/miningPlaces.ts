import * as THREE from "three";
import { basisAt } from "../objects/MoonGlobe";
import { degreesOf, placeOf, towards } from "../world/moon";
import { MOON_PLACES, type MoonPlace } from "../world/moonPlaces";
import { spherePartition } from "./partition";

// NASA NSSDC Apollo landing-site coordinates: lunar module, degrees north/east.
export const APOLLO_11 = { lat: 0.67416, lon: 23.47314 };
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
export function regionCounts(ids: readonly string[]): Map<string, number> {
  const result = new Map<string, number>();
  for (const id of new Set(ids)) {
    const match = /^(\d+:\d+)\/\d+$/.exec(id);
    if (match) result.set(match[1], (result.get(match[1]) ?? 0) + 1);
  }
  return result;
}
/** Look north from the south so east-west ground labels read horizontally. */
export function miningStartPose(radius: number) {
  const up = new THREE.Vector3(APOLLO_DIRECTION.x, APOLLO_DIRECTION.y, APOLLO_DIRECTION.z);
  const frame = basisAt(up.x, up.y, up.z);
  const target = up.clone().multiplyScalar(radius);
  const camera = target.clone().addScaledVector(up, 10)
    .addScaledVector(new THREE.Vector3(frame.north.x, frame.north.y, frame.north.z), -9);
  return { up, target, camera };
}
