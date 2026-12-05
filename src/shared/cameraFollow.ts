/**
 * Which point this client tells the room it is at.
 *
 * The camera itself is no longer decided here: the scene holds it on this
 * client's own jelly every frame (`setViewLockedToOwnJelly`), because being
 * in the middle of the screen is something a player sees and a correction
 * four times a second reads as a stutter. What is left is the one thing
 * only this module ever decided - which point the room is told about.
 */
/**
 * The jelly's own place rather than the camera's: the room sent is then the
 * room the jelly is standing in, whatever the camera is doing in the quarter
 * second it takes to catch up. Reporting the camera instead loses a fast
 * jelly altogether - it leaves the room that is being sent, so the client
 * cannot see where it went, and the camera has nothing left to follow it by.
 *
 * The camera's own place is the answer only while this client has no jelly,
 * which is also the only time it is free to go anywhere.
 */
/**
 * Three numbers rather than two, because the floor is a ball. On a plane a
 * place is where it is on the floor; on a ball, which room a point is in is
 * a direction from the middle of the Moon, and two of the three coordinates
 * do not give one.
 */
export function viewToReport(
  view: { x: number; y: number; z: number },
  own: { x: number; y: number; z: number } | null,
): { x: number; y: number; z: number } {
  if (!own) return view;
  if (![own.x, own.y, own.z].every(Number.isFinite)) return view;

  return own;
}
