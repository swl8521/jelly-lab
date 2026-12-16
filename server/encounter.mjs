import { creatureAt, WOBBLE } from "../src/shared/creatureMotion.mjs";
import { RADIUS, towards } from "./moonGeo.mjs";

/** Centre-to-centre ground distance: 1 unit = 10km. */
export const PICKUP_RADIUS = 1;
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const clamp = value => Math.max(-1, Math.min(1, value));

/** First contact on the rendered path, including sway, to millisecond precision. */
export function pickupAt(one, leg, stone, from, to) {
  const span = leg.arriveAt - leg.startedAt;
  let lo = Math.max(from, leg.startedAt, stone.at ?? 0);
  let hi = Math.min(to, leg.arriveAt);
  if (lo > hi || span <= 0) return null;
  const a = towards(leg.fromLat, leg.fromLon);
  const b = towards(leg.toLat, leg.toLon);
  const target = towards(stone.lat, stone.lon);
  const omega = Math.acos(clamp(dot(a, b)));
  // Only the narrow window around the great-circle crossing can touch.
  // The displayed sway never exceeds the sum of its two amplitudes.
  if (omega > 1e-6 && omega < Math.PI - 1e-6) {
    const sine = Math.sin(omega);
    const u = { x: (b.x - a.x * Math.cos(omega)) / sine,
      y: (b.y - a.y * Math.cos(omega)) / sine, z: (b.z - a.z * Math.cos(omega)) / sine };
    const x = dot(target, a), y = dot(target, u);
    const reach = Math.cos((PICKUP_RADIUS + WOBBLE[0] + WOBBLE[1]) / RADIUS);
    const amplitude = Math.hypot(x, y);
    if (amplitude < reach) return null;
    const centre = Math.atan2(y, x);
    const half = Math.acos(clamp(reach / amplitude));
    lo = Math.max(lo, leg.startedAt + ((centre - half) / omega) * span);
    hi = Math.min(hi, leg.startedAt + ((centre + half) / omega) * span);
    if (lo > hi) return null;
  }
  const walking = { ...one, leg, next: null };
  const distance = at => {
    const p = creatureAt(walking, at);
    // Chord distance avoids precision loss from acos near zero.
    return Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z);
  };
  const threshold = 2 * Math.sin(PICKUP_RADIUS / (2 * RADIUS));
  if (distance(lo) <= threshold) return Math.ceil(lo);
  // Search each one-second piece for its minimum as well as its endpoints:
  // a short pass between polls (or a grazing contact) must not be skipped.
  for (let start = lo; start < hi; start += 1000) {
    const end = Math.min(hi, start + 1000);
    let left = start, right = end;
    for (let i = 0; i < 24; i++) {
      const m1 = left + (right - left) / 3, m2 = right - (right - left) / 3;
      if (distance(m1) < distance(m2)) right = m2; else left = m1;
    }
    let contact = (left + right) / 2;
    if (distance(end) < distance(contact)) contact = end;
    if (distance(contact) > threshold) continue;
    left = start; right = contact;
    while (right - left > 0.1) {
      const middle = (left + right) / 2;
      if (distance(middle) <= threshold) right = middle; else left = middle;
    }
    return Math.ceil(right);
  }
  return null;
}
