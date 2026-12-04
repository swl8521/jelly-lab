import { AOI_CELL_SIZE, cellKeyOf, cellOf, cellsWithinInterest, distanceToCell } from "./aoi";
import { MOON_SPHERE_RADIUS, latLonOf, towards } from "../world/moon";
import {
  SPHERE_CELL_SIZE, distanceToSphereCell, sphereCellKeyOf, sphereCellOf, sphereCellsWithin,
} from "./sphereCells";

/**
 * How the world is cut into rooms, as one thing the room can be handed.
 *
 * The shared room has been a plane since it began, and a plane's rooms are
 * squares of it: `cellKeyOf(x, z)` and a box with four edges. The Moon as a
 * ball has rooms too - bands of latitude, see `sphereCells.ts` - but it has
 * no plane to cut them out of, and the two share almost nothing beyond the
 * fact that a place is in exactly one room and a room has neighbours.
 *
 * That "almost nothing" is this interface. Everything in `SharedWorld` that
 * asks which room a jelly is in, which rooms a watcher can see, and how far
 * outside a room something lies goes through it, so the flat world and the
 * ball are two implementations rather than two copies of the room code.
 *
 * Keys are strings and stay opaque: a flat key is `column:row`, a sphere key
 * is `band:column`, and no caller is allowed to know which. Room codes, the
 * visited list and the morsel stock are all held by key, so a key that meant
 * one room under one partition and another under the next would be a room
 * swapping its contents - which is why a world keeps one partition for life.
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

/** A place in the world. `y` is optional for the plane, which ignores it. */
export interface Place {
  readonly x: number;
  readonly y?: number;
  readonly z: number;
}

/**
 * Whether a place is close enough to a room that everyone in the room should
 * be told about it. Measured from the room rather than from one person, so
 * the answer is the same for everyone sharing the payload.
 */
export function isWithinRoom(
  partition: RoomPartition,
  key: string,
  point: Place,
  reach: number,
): boolean {
  return partition.distanceTo(key, point) <= reach;
}

/**
 * The plane the shared room has always been.
 *
 * Parsed cells are kept rather than re-read, because `distanceTo` is asked
 * once per jelly per tick and splitting a string to get there would be the
 * same work over and over. Bounded by the rooms that have been asked about.
 */
export function flatPartition(size: number = AOI_CELL_SIZE): RoomPartition {
  const boxes = new Map<string, ReturnType<typeof cellOf>>();
  const box = (key: string) => {
    const held = boxes.get(key);
    if (held) return held;

    const made = cellOf(key, size);
    boxes.set(key, made);
    return made;
  };

  return {
    size,
    keyOf: (point) => cellKeyOf(point.x, point.z, size),
    within: (key, reach) => cellsWithinInterest(key, reach, size),
    distanceTo: (key, point) => {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return Infinity;

      return distanceToCell(box(key), point.x, point.z);
    },
    centreOf: (key) => {
      const cell = box(key);

      return { x: (cell.minX + cell.maxX) / 2, y: 0, z: (cell.minZ + cell.maxZ) / 2 };
    },
  };
}

/**
 * The Moon as a ball, cut into bands of latitude.
 *
 * A place arrives as a point in space rather than a latitude and longitude,
 * because that is what a jelly's particles give: the direction from the
 * Moon's centre is what says where on the ball it stands, and its distance
 * from the centre - how high it is - says nothing about which room it is in.
 * A jelly in the air over a room is in that room.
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
