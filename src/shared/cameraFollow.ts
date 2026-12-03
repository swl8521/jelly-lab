import { hasLeftCell } from "./aoi";

/**
 * How far the jelly may get from the middle of the view before the camera
 * goes after it.
 *
 * Inside this the camera is the player's to aim: pulling it back onto the
 * jelly four times a second would fight them for it. Past it the jelly is
 * near the edge of the screen or off it, which is not a camera somebody is
 * aiming - it is a jelly that got away (a shove is an impulse and a flung
 * jelly crosses a room long before it crosses into the next one, so waiting
 * for the room to change was waiting too long).
 */
export const FOLLOW_SLACK = 5;

/**
 * Where the view should move to so the camera keeps up with its own jelly.
 *
 * The jelly is the thing that moves: it is pulled and pushed, and it walks
 * out of one room into the next. The camera follows. Null means stay where
 * it is, which is the answer while the jelly is near enough the middle of
 * the view to be watched from where the camera already is.
 */
export function viewFollowing(
  view: { x: number; z: number },
  own: { x: number; z: number } | null,
): { x: number; z: number } | null {
  if (!own) return null;
  if (!Number.isFinite(own.x) || !Number.isFinite(own.z)) return null;

  const strayed = Math.hypot(own.x - view.x, own.z - view.z) > FOLLOW_SLACK;
  if (!strayed && !hasLeftCell(view, own)) return null;

  return { x: own.x, z: own.z };
}

/**
 * Which point to tell the room this client is at.
 *
 * The jelly's own place rather than the camera's: the room sent is then the
 * room the jelly is standing in, whatever the camera is doing in the quarter
 * second it takes to catch up. Reporting the camera instead loses a fast
 * jelly altogether - it leaves the room that is being sent, so the client
 * cannot see where it went, and the camera has nothing left to follow it by.
 *
 * The camera's own place is the answer only while this client has no jelly,
 * which is also the only time it is free to go anywhere.
 */
export function viewToReport(
  view: { x: number; z: number },
  own: { x: number; z: number } | null,
): { x: number; z: number } {
  if (!own) return view;
  if (!Number.isFinite(own.x) || !Number.isFinite(own.z)) return view;

  return own;
}
