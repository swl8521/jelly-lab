import { basisAt } from "../objects/MoonGlobe";

/**
 * Which way a view faces along the ground, for the page's compass.
 *
 * Worth having on a ball: the view does not keep a bearing as it walks. A
 * step is carried to the next spot by the shortest rotation between the two,
 * which is parallel transport, and that turns the view by the change in
 * longitude times the sine of the latitude - walking a thousand kilometres
 * east at 30 degrees north comes out about 17 degrees round - measured
 * 2026-12-14: walking east from 30 degrees north until the longitude had
 * moved 67 degrees ended 17 degrees nearer the equator with the view turned
 * 27 degrees. The roaming is wanted, and the walk stays as it is (2026-12-14
 * user decision: holding the bearing kept the walk off most of the Moon), so
 * the dial is here to say where north went, not to stop it going.
 */

/** A direction, the way the Moon's modules pass them about. */
export interface Aim {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const DEGREES = 180 / Math.PI;

/**
 * Which way a view faces along the ground: degrees clockwise from true north.
 *
 * `screenUp` is the camera's own up in world space - the way "further away"
 * points on screen. Its tangential part is the bearing, so the answer holds
 * whether the view is looking down from overhead or along the horizon; only
 * exactly at the horizon, where up is the ground's up, does it run out, and
 * the orbit's own limits stop short of that.
 */
export function headingAt(up: Aim, screenUp: Aim): number {
  const basis = basisAt(up.x, up.y, up.z);
  const high = screenUp.x * basis.up.x + screenUp.y * basis.up.y + screenUp.z * basis.up.z;
  const flat = {
    x: screenUp.x - basis.up.x * high,
    y: screenUp.y - basis.up.y * high,
    z: screenUp.z - basis.up.z * high,
  };
  const north = flat.x * basis.north.x + flat.y * basis.north.y + flat.z * basis.north.z;
  const east = flat.x * basis.east.x + flat.y * basis.east.y + flat.z * basis.east.z;
  if (north === 0 && east === 0) return 0;
  return (Math.atan2(east, north) * DEGREES + 360) % 360;
}
