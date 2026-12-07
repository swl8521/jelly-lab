import { basisAt } from "./RoundGround";

/** A point, or a direction, in the room's own coordinates. */
export interface Spot {
  x: number;
  y: number;
  z: number;
}

/**
 * How close to the spot being pointed at counts as being there.
 *
 * A jelly is about one unit across, so half of one is "under your finger".
 * Without it the jelly would be shoved back and forth across the point it
 * is standing on for as long as the finger stayed down.
 */
export const ARRIVED = 0.5;

/**
 * Where a ray from the camera meets the ground, or null if it misses.
 *
 * The ground is a ball with a height field on it, not a plane, so this is
 * solved rather than intersected against the drawn mesh: the mesh is only a
 * patch around the view, and a finger near the horizon would miss it. One
 * pass finds where the ray crosses a sphere, and the next passes move that
 * sphere to the height the ground actually has in the direction found.
 *
 * `radiusAt` is the ground's own height, as `RoundGround.radiusAt` gives it.
 */
export function groundHit(
  origin: Spot,
  along: Spot,
  radiusAt: (x: number, y: number, z: number) => number,
  passes: number = 3,
): Spot | null {
  const length = Math.hypot(along.x, along.y, along.z);
  if (!(length > 0)) return null;

  const dir = { x: along.x / length, y: along.y / length, z: along.z / length };
  // Where the ray passes closest to the middle of the ball, and how near it
  // gets: the same two numbers every ray-sphere test is written from.
  const near = -(origin.x * dir.x + origin.y * dir.y + origin.z * dir.z);
  const middle = origin.x * origin.x + origin.y * origin.y + origin.z * origin.z;
  const closest = middle - near * near;

  let radius = radiusAt(origin.x, origin.y, origin.z);
  let hit: Spot | null = null;

  for (let pass = 0; pass < passes; pass++) {
    const under = radius * radius - closest;
    // The ray goes over the ground and off into the sky.
    if (under < 0) return null;

    const reach = Math.sqrt(under);
    // The near side of the ball. Behind the camera means the camera is
    // underground, and there is nothing to walk to there.
    const away = near - reach;
    if (away <= 0) return null;

    hit = {
      x: origin.x + dir.x * away,
      y: origin.y + dir.y * away,
      z: origin.z + dir.z * away,
    };
    radius = radiusAt(hit.x, hit.y, hit.z);
  }

  return hit;
}

/**
 * Which way to push to get from one spot to another, in the pair the room
 * reads: `x` east and `z` south in the tangent plane where the walker
 * stands. Null once it is there.
 *
 * The same turn `SceneManager.roomViewForward` does for the camera's
 * heading, with the way to the spot in its place. Only the part along the
 * ground counts: a point up a slope is still north of here, and the climb is
 * the solver's business rather than the push's.
 */
export function walkPush(from: Spot, to: Spot): { x: number; z: number } | null {
  const frame = basisAt(from.x, from.y, from.z);
  const away = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const climb = away.x * frame.up.x + away.y * frame.up.y + away.z * frame.up.z;
  const flat = {
    x: away.x - frame.up.x * climb,
    y: away.y - frame.up.y * climb,
    z: away.z - frame.up.z * climb,
  };

  if (Math.hypot(flat.x, flat.y, flat.z) < ARRIVED) return null;

  const east = flat.x * frame.east.x + flat.y * frame.east.y + flat.z * frame.east.z;
  // South, because the map's rows run south and `z` has always meant a row.
  const south = -(flat.x * frame.north.x + flat.y * frame.north.y + flat.z * frame.north.z);
  const length = Math.hypot(east, south);
  if (length < 1e-9) return null;

  return { x: east / length, z: south / length };
}
