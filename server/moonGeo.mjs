/**
 * The Moon measured in units, for the server.
 *
 * Two registers need the same arithmetic - the stones, to answer only what is
 * near, and the creatures, to say how long a leg takes - so it lives in one
 * place rather than twice. Nothing here holds state and nothing reads a file.
 *
 * The page has its own copy of the same geometry in `src/world/moon.ts`,
 * because it works in vectors and this works in degrees; the radius is the
 * one number they must agree on.
 */

/** The Moon's radius in units. 1 unit is 10km. */
export const RADIUS = 173.74;

/** How far apart two places are, along the ground, in units. */
export function apart(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const half = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * RADIUS * Math.asin(Math.min(1, Math.sqrt(half)));
}

/**
 * How far apart two places may be before the great circle between them stops
 * being one circle, in units.
 *
 * At the antipode every circle through the two points is as good as every
 * other, and the page's `slerp` divides by `sin Ω`, which is zero there. A
 * hair short of it (`π − 0.01` radians) is where the server stops aiming.
 */
export const NEAR_ANTIPODE = RADIUS * (Math.PI - 0.01);
