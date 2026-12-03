import { hasLeftCell } from "./aoi";

/**
 * Where the view should move to so the camera keeps up with its own jelly.
 *
 * The jelly is the thing that moves: it is pulled and pushed, and it walks
 * out of one room into the next. The camera follows. Null means stay where
 * it is, which is the answer for everything except a jelly that has crossed
 * into another room - inside one room the camera is the player's to aim, and
 * pulling it back onto the jelly four times a second would fight them for
 * it.
 */
export function viewFollowing(
  view: { x: number; z: number },
  own: { x: number; z: number } | null,
): { x: number; z: number } | null {
  if (!own) return null;
  if (!Number.isFinite(own.x) || !Number.isFinite(own.z)) return null;
  if (!hasLeftCell(view, own)) return null;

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
