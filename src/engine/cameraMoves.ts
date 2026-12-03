/**
 * The arithmetic of moving a camera by a button rather than by a drag.
 *
 * A mouse has a wheel, a middle button and a modifier key; a finger has
 * none of those. On a touch screen the view has to be movable by tapping,
 * and the sums that do it live here rather than in the scene so they can be
 * checked without a canvas.
 */

/** How much one tap of zoom changes the distance. */
export const ZOOM_STEP = 1.25;

/** How far one tap turns the camera, in radians. */
export const TURN_STEP = Math.PI / 12;

/** How far one tap slides the view across the floor. */
export const PAN_STEP = 1.5;

/**
 * How far the camera stands from what it watches after a zoom.
 *
 * Multiplied rather than added: a step that feels right up close is nothing
 * at a distance. Held inside the limits the scene allows, so a button
 * cannot put the camera inside a jelly or out past the walls.
 */
export function zoomedDistance(
  distance: number,
  factor: number,
  limits: { least: number; most: number },
): number {
  if (!Number.isFinite(distance) || distance <= 0) return distance;
  if (!Number.isFinite(factor) || factor <= 0) return distance;

  const least = Math.min(limits.least, limits.most);
  const most = Math.max(limits.least, limits.most);

  return Math.min(most, Math.max(least, distance * factor));
}

/**
 * Where the camera stands after turning this far around what it watches.
 *
 * Around the upright axis only: height is what a tilt changes, and turning
 * is for looking at the other side of a jelly, not for leaving the floor.
 */
export function turnedPlace(
  camera: { x: number; z: number },
  target: { x: number; z: number },
  radians: number,
): { x: number; z: number } {
  if (!Number.isFinite(radians)) return { x: camera.x, z: camera.z };

  const x = camera.x - target.x;
  const z = camera.z - target.z;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);

  return {
    x: target.x + x * cos - z * sin,
    z: target.z + x * sin + z * cos,
  };
}

/**
 * Where the view lands after a step across the screen.
 *
 * In the camera's own directions rather than the world's: "left" has to be
 * left on the screen, whichever way the camera happens to be facing, or the
 * arrows mean something different after every turn.
 */
export function pannedTarget(
  target: { x: number; z: number },
  forward: { x: number; z: number },
  step: { right: number; ahead: number },
): { x: number; z: number } {
  const length = Math.hypot(forward.x, forward.z);
  if (length < 1e-6) return { x: target.x, z: target.z };
  if (!Number.isFinite(step.right) || !Number.isFinite(step.ahead)) {
    return { x: target.x, z: target.z };
  }

  const ahead = { x: forward.x / length, z: forward.z / length };
  // The floor's right-hand side when facing that way.
  const right = { x: -ahead.z, z: ahead.x };

  return {
    x: target.x + right.x * step.right + ahead.x * step.ahead,
    z: target.z + right.z * step.right + ahead.z * step.ahead,
  };
}
