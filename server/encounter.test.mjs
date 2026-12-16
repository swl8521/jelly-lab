import { expect, it } from "vitest";
import { pickupAt } from "./encounter.mjs";
import { apart, placeOf, RADIUS } from "./moonGeo.mjs";
import { creatureAt } from "../src/shared/creatureMotion.mjs";

const one = { seed: 123, speed: 0.03, spawnedAt: 1000 };
const leg = { fromLat: 0, fromLon: -2, toLat: 0, toLon: 2,
  startedAt: 1000, arriveAt: 41_000, stone: null };

it("distinguishes just inside and just outside the 10km ground radius", () => {
  const lon = km => -2 + (km / 10 / RADIUS) * 180 / Math.PI;
  expect(pickupAt(one, leg, { lat: 0, lon: lon(9.99), at: 0 }, 1000, 1000)).toBe(1000);
  expect(pickupAt(one, leg, { lat: 0, lon: lon(10.01), at: 0 }, 1000, 1000)).toBeNull();
});

it.each([
  [0, 179, 0, -179], [88, -90, 88, 90], [-20, -30, 40, 70],
])("finds a pass between polls on the displayed path (%s, %s)", (fromLat, fromLon, toLat, toLon) => {
  const crossing = { ...leg, fromLat, fromLon, toLat, toLon, arriveAt: 601_000 };
  const walking = { ...one, leg: crossing, next: null };
  const centre = creatureAt(walking, 301_000);
  const stone = { ...placeOf(centre.x, centre.y, centre.z), at: 1000 };
  const contact = pickupAt(one, crossing, stone, 1000, 601_000);
  expect(contact).not.toBeNull();
  expect(contact).toBeLessThan(301_000);
  const p = creatureAt(walking, contact);
  expect(apart(placeOf(p.x, p.y, p.z), stone)).toBeLessThanOrEqual(1.001);
  const before = creatureAt(walking, contact - 10);
  expect(apart(placeOf(before.x, before.y, before.z), stone)).toBeGreaterThan(1);
});

it("never reports a contact before placement or outside the scanned interval", () => {
  const stone = { lat: 0, lon: 0, at: 39_000 };
  expect(pickupAt(one, leg, stone, 1000, 41_000)).toBeNull();
  expect(pickupAt(one, leg, { ...stone, at: 0 }, 39_000, 41_000)).toBeNull();
});
