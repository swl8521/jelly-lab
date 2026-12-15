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

/** A place as a unit direction out from the Moon's middle. */
export function towards(lat, lon) {
  const phi = (lat * Math.PI) / 180;
  const lambda = (lon * Math.PI) / 180;
  const flat = Math.cos(phi);
  return { x: flat * Math.sin(lambda), y: Math.sin(phi), z: flat * Math.cos(lambda) };
}

/** A unit direction read back as a place. */
export function placeOf(x, y, z) {
  const length = Math.hypot(x, y, z) || 1;
  return {
    lat: (Math.asin(Math.min(1, Math.max(-1, y / length))) * 180) / Math.PI,
    lon: (Math.atan2(x / length, z / length) * 180) / Math.PI,
  };
}

/**
 * A place along the great circle between two places, `t` of the way along.
 *
 * The same arithmetic the page draws with (`slerp` in
 * `src/shared/creatures.ts`), minus the sway: the server needs this only to
 * say whether a creature is inside somebody's circle, and eight kilometres
 * of sway does not decide that. Both ends are given back exactly.
 */
export function between(a, b, t) {
  if (!(t > 0)) return { lat: a.lat, lon: a.lon };
  if (t >= 1) return { lat: b.lat, lon: b.lon };
  const one = towards(a.lat, a.lon);
  const two = towards(b.lat, b.lon);
  const dot = Math.min(1, Math.max(-1, one.x * two.x + one.y * two.y + one.z * two.z));
  const omega = Math.acos(dot);
  const sine = Math.sin(omega);
  // The same point, or opposite points: there is no one circle to walk.
  if (!(Math.abs(sine) > 1e-6)) return { lat: a.lat, lon: a.lon };
  const near = Math.sin((1 - t) * omega) / sine;
  const far = Math.sin(t * omega) / sine;
  return placeOf(
    one.x * near + two.x * far,
    one.y * near + two.y * far,
    one.z * near + two.z * far,
  );
}
