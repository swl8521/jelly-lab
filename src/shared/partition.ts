import { MOON_SPHERE_RADIUS, latLonOf, towards } from "../world/moon";
import {
  SPHERE_CELL_SIZE, distanceToSphereCell, sphereCellKeyOf, sphereCellOf, sphereCellsWithin,
} from "./sphereCells";

/**
 * How the Moon is cut into rooms, as one thing the page can be handed.
 *
 * Everything that asks which room a place is in, which rooms a watcher can
 * see, and how far outside a room something lies goes through this, so the
 * room code is written once rather than copied wherever a room is needed.
 *
 * Keys are strings and stay opaque - a sphere key is `band:column` - and no
 * caller is allowed to know the shape. Room codes and what has been dug out
 * of a room are held by key, so a key that meant one room under one
 * partition and another under the next would be a room swapping its
 * contents: which is why the Moon keeps one partition for life.
 */
export interface RoomPartition {
  /** How wide a room is meant to be, along the ground, in units. */
  readonly size: number;

  /** The room this place is in. A place that is not a number means the middle. */
  keyOf(point: Place): string;

  /** The rooms a watcher in this one can see, itself included. */
  within(key: string, reach: number): string[];

  /**
   * How far a place lies outside a room, along the ground. Zero inside.
   *
   * Infinity for a place that is not a number, so nothing is ever considered
   * to be near a jelly whose position has gone bad.
   */
  distanceTo(key: string, point: Place): number;

  /** The middle of a room: where it is drawn and named around. */
  centreOf(key: string): Place;
}

/** A place in the world. */
export interface Place {
  readonly x: number;
  readonly y?: number;
  readonly z: number;
}

/**
 * The Moon as a ball, cut into bands of latitude.
 *
 * A place arrives as a point in space rather than a latitude and longitude,
 * because that is what the page has to hand: the direction from the Moon's
 * centre is what says where on the ball it stands, and its distance from the
 * centre - how high it is - says nothing about which room it is in. A place
 * in the air over a room is in that room.
 */
export function spherePartition(
  size: number = SPHERE_CELL_SIZE,
  radius: number = MOON_SPHERE_RADIUS,
): RoomPartition {
  const cells = new Map<string, ReturnType<typeof sphereCellOf>>();
  const cell = (key: string) => {
    const held = cells.get(key);
    if (held) return held;

    const made = sphereCellOf(key, size, radius);
    cells.set(key, made);
    return made;
  };

  return {
    size,
    keyOf: (point) => {
      const where = latLonOf(point.x, point.y ?? 0, point.z);
      return sphereCellKeyOf(where.lat, where.lon, size, radius);
    },
    within: (key, reach) => {
      const here = cell(key).centre;
      return sphereCellsWithin(here.lat, here.lon, reach, size, radius);
    },
    distanceTo: (key, point) => {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return Infinity;
      if (point.y !== undefined && !Number.isFinite(point.y)) return Infinity;

      const where = latLonOf(point.x, point.y ?? 0, point.z);
      return distanceToSphereCell(cell(key), where.lat, where.lon, radius);
    },
    centreOf: (key) => {
      const here = cell(key).centre;
      const out = towards(here.lat, here.lon);

      return { x: out.x * radius, y: out.y * radius, z: out.z * radius };
    },
  };
}

/**
 * Whether this client has walked into a different room since it last said.
 *
 * The client tells the room where it is four times a second, and the room
 * only cares which of its rooms that is: a message that would not change
 * the answer is a message not worth sending. The flat world asked `aoi`
 * this, which compared grid keys; a ball's rooms are not a grid, so the
 * partition is asked instead and the test is the same test.
 *
 * Nothing reported yet means yes, so the first report always goes.
 */
export function hasLeftRoom(
  reported: Place | null,
  now: Place,
  partition: RoomPartition = spherePartition(),
): boolean {
  if (!Number.isFinite(now.x) || !Number.isFinite(now.z)) return false;
  if (!reported) return true;

  return partition.keyOf(reported) !== partition.keyOf(now);
}
