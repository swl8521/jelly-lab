import { MOON_SPHERE_RADIUS, towards } from "../world/moon";
import { spherePartition } from "./partition";
import type { SharedWorld } from "./SharedWorld";

/**
 * Helpers for testing a room that stands on a ball. Not used by the page.
 *
 * The shared room's coordinates used to be easy to write by hand: the floor
 * was the plane `y = 0`, so `{ x: 3, y: 1, z: 0 }` was a point a jelly could
 * be at. On a ball the same triple is deep inside the Moon, and every test
 * that pins a place has to say where on the surface it means.
 */

/**
 * The room a newcomer with no view of its own is put in, and its middle.
 *
 * Kept in step with `SharedWorld`'s own `MIDDLE` by being worked out the
 * same way rather than written down: the middle of the room that holds the
 * crossing of the equator and the prime meridian.
 */
export const HOME_ROOM = spherePartition().keyOf({ x: 0, y: 0, z: MOON_SPHERE_RADIUS });
export const HOME: { x: number; y?: number; z: number } =
  spherePartition().centreOf(HOME_ROOM);

/** A point on the Moon's surface, at a latitude and longitude in degrees. */
export function onGround(
  lat: number,
  lon: number,
  radius: number = MOON_SPHERE_RADIUS,
): { x: number; y: number; z: number } {
  const out = towards(lat, lon);

  return { x: out.x * radius, y: out.y * radius, z: out.z * radius };
}

/** The same point, this many units off the ground. */
export function above(
  lat: number,
  lon: number,
  height: number,
  radius: number = MOON_SPHERE_RADIUS,
): { x: number; y: number; z: number } {
  return onGround(lat, lon, radius + height);
}

/** How far a point is from the Moon's centre. */
export function far(point: { x: number; y: number; z: number }): number {
  return Math.hypot(point.x, point.y, point.z);
}

/** How far above the nominal surface a point is. */
export function height(point: { x: number; y: number; z: number }): number {
  return far(point) - MOON_SPHERE_RADIUS;
}

/** Runs the world for this many seconds of its own time. */
export function settle(world: SharedWorld, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) world.advance(1 / 60);
}

/** The middle of a body in the latest snapshot, by index. */
export function bodyCentre(
  world: SharedWorld,
  index = 0,
): { x: number; y: number; z: number } {
  const body = world.snapshot().bodies[index];
  if (!body) throw new Error(`No body at ${index}`);

  const at = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < body.positions.length; i += 3) {
    at.x += body.positions[i];
    at.y += body.positions[i + 1];
    at.z += body.positions[i + 2];
  }

  const count = body.positions.length / 3;
  return { x: at.x / count, y: at.y / count, z: at.z / count };
}

/**
 * Walks this client's jelly onto a morsel and waits for it to eat.
 *
 * Tests used to put the morsel on the jelly instead, by feeding the world a
 * stub source of chance whose draws came out as the coordinates they wanted.
 * That read a flat box - a fraction across and a fraction along - and a
 * region of a ball is no box. Dragging the jelly to the food instead says
 * what the test means without knowing how a region picks a place, and it is
 * the same thing a player does.
 *
 * Returns the morsel it went for, or null if there was none to go for.
 */
export function eatSomething(
  world: SharedWorld,
  token: string,
  seconds = 8,
): { id: number; x: number; y: number; z: number } | null {
  const pieces = world.snapshot().pieces;
  if (pieces.length === 0) return null;

  const from = bodyCentre(world);
  // The nearest, so the drag is short and the jelly is not hauled across a
  // room past three others.
  const target = [...pieces].sort((a, b) =>
    Math.hypot(a.x - from.x, a.y - from.y, a.z - from.z)
    - Math.hypot(b.x - from.x, b.y - from.y, b.z - from.z))[0];

  world.beginGrab(token, from);
  for (let step = 0; step < Math.round(seconds * 60); step++) {
    world.moveGrab(token, target);
    world.advance(1 / 60);
    if (world.snapshot().pieces.every((piece) => piece.id !== target.id)) break;
  }
  world.endGrab(token);

  return target;
}

/** Runs the world until this client has coins, or for this long. */
export function earn(world: SharedWorld, token: string, seconds = 12): number {
  const until = Math.round(seconds * 60);

  for (let step = 0; step < until; step += 1) {
    if (world.wallet(token).coins > 0) break;
    if (step % 60 === 0) eatSomething(world, token, 1);
    world.advance(1 / 60);
  }

  return world.wallet(token).coins;
}
