import { towards, placeOf as latLonOf, RADIUS as MOON_SPHERE_RADIUS } from "../../server/moonGeo.mjs";

export const WOBBLE = [0.55, 0.25];
export const TAPER_MS = 60_000;

/** A number from a seed, the same everywhere, in 0 to 1. */
export function roll(seed, index) {
  let value = (seed ^ (index * 0x9e3779b9)) >>> 0;
  value = Math.imul(value ^ (value >>> 15), 0x85ebca6b) >>> 0;
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35) >>> 0;
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}



/**
 * A point along the great circle from `a` to `b`, both unit directions.
 *
 * `sin Ω` is the divisor, so it breaks in two places and both are handled
 * here: the same point twice (there is no circle, and `a` is the answer) and
 * the antipode (there are infinitely many, and the straight line between them
 * is as good as any). The server aims a hair short of the antipode so the
 * second never happens in practice - but a NaN would be a creature that
 * vanishes, so it is caught anyway.
 */
export function slerp(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const dot = Math.min(1, Math.max(-1, a.x * b.x + a.y * b.y + a.z * b.z));
  const omega = Math.acos(dot);
  const sine = Math.sin(omega);
  if (!(Math.abs(sine) > 1e-6)) {
    if (dot > 0) return a;
    // Opposite points: any circle through them will do, so one is picked -
    // the one through whichever axis `a` leans on least. Mixing the two ends
    // straight would give the middle of the Moon at halfway, which is to say
    // nothing at all.
    const axis = Math.abs(a.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const along = a.x * axis.x + a.y * axis.y + a.z * axis.z;
    const side = { x: axis.x - a.x * along, y: axis.y - a.y * along, z: axis.z - a.z * along };
    const length = Math.hypot(side.x, side.y, side.z) || 1;
    const turn = Math.PI * t;
    const far = Math.sin(turn) / length;
    return {
      x: a.x * Math.cos(turn) + side.x * far,
      y: a.y * Math.cos(turn) + side.y * far,
      z: a.z * Math.cos(turn) + side.z * far,
    };
  }
  const near = Math.sin((1 - t) * omega) / sine;
  const far = Math.sin(t * omega) / sine;
  return {
    x: a.x * near + b.x * far,
    y: a.y * near + b.y * far,
    z: a.z * near + b.z * far,
  };
}

/**
 * Which leg a creature is walking at this moment.
 *
 * The server sends the one it has started and one more, because the page
 * hears about an arrival up to half a minute late: past the arrival, the leg
 * that was sent early is the one to draw.
 */
export function legAt(one, now) {
  const leg = one.leg ?? null;
  const next = one.next ?? null;
  if (leg && now < leg.arriveAt) return leg;
  if (next && (!leg || next.startedAt >= leg.arriveAt)) return next;
  return leg;
}

/** How far along a leg the clock is, from 0 to 1. */
function progress(leg, now) {
  const span = leg.arriveAt - leg.startedAt;
  if (!(span > 0)) return 1;
  return Math.min(1, Math.max(0, (now - leg.startedAt) / span));
}

/**
 * Where a creature is now, as a unit direction out from the Moon's centre.
 *
 * Worked out from the leg and the clock alone, so everybody who asks at the
 * same moment gets the same answer - no frame rate in it, and nothing over
 * the wire but two ends and two times.
 */
export function creatureAt(one, now) {
  const leg = legAt(one, now);
  const base = leg
    ? slerp(towards(leg.fromLat, leg.fromLon), towards(leg.toLat, leg.toLon), progress(leg, now))
    : towards(one.spawnLat, one.spawnLon);
  // Adjacent free legs meet exactly; stones never influence this taper.
  const fade = leg
    ? Math.max(0, Math.min(1, (now - leg.startedAt) / TAPER_MS, (leg.arriveAt - now) / TAPER_MS))
    : 1;
  if (!(fade > 0)) return base;

  const seconds = ((leg ? now - leg.startedAt : now - one.spawnedAt) || 0) / 1000;
  const place = latLonOf(base.x, base.y, base.z);
  const phi = (place.lat * Math.PI) / 180;
  const lambda = (place.lon * Math.PI) / 180;
  // North and east where it stands, the same two the map and the compass use.
  const north = { x: -Math.sin(phi) * Math.sin(lambda), y: Math.cos(phi), z: -Math.sin(phi) * Math.cos(lambda) };
  const east = { x: Math.cos(lambda), y: 0, z: -Math.sin(lambda) };

  let offNorth = 0;
  let offEast = 0;
  WOBBLE.forEach((reach, loop) => {
    // The bigger loop carries most of the speed, so the sway has a long
    // swing with a smaller wobble on top of it rather than two of the same.
    const share = loop === 0 ? 0.72 : 0.28;
    const turn = (one.speed * share) / reach;
    offNorth += reach * fade * Math.sin(turn * seconds + roll(one.seed, loop) * Math.PI * 2);
    offEast += reach * fade * Math.cos(turn * seconds + roll(one.seed, loop + 8) * Math.PI * 2);
  });

  const point = {
    x: base.x + (north.x * offNorth + east.x * offEast) / MOON_SPHERE_RADIUS,
    y: base.y + (north.y * offNorth + east.y * offEast) / MOON_SPHERE_RADIUS,
    z: base.z + (north.z * offNorth + east.z * offEast) / MOON_SPHERE_RADIUS,
  };
  const length = Math.hypot(point.x, point.y, point.z) || 1;
  return { x: point.x / length, y: point.y / length, z: point.z / length };
}
