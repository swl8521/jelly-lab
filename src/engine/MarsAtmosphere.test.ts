import { Vector3 } from "three";
import { expect, it } from "vitest";
import { MARS_PLANETS, marsSkyAt } from "../world/lunarSky";
import { marsDaylight } from "./MarsAtmosphere";

it("calculates opposite daylight on opposite sides of Mars and shifts it as Mars rotates", () => {
  const time = Date.UTC(2026, 11, 18, 12);
  const first = marsSkyAt(new Date(time));
  const noon = first.sunCenter.clone().normalize();
  const midnight = noon.clone().negate();
  const laterSun = marsSkyAt(new Date(time + 12 * 3_600_000)).sunCenter.normalize();

  expect(marsDaylight(noon.dot(first.sunCenter.clone().normalize())).day).toBe(1);
  expect(marsDaylight(midnight.dot(first.sunCenter.clone().normalize())).day).toBe(0);
  expect(marsDaylight(noon.dot(laterSun)).day).toBe(0);
  expect(first.planets).toHaveLength(MARS_PLANETS.length);
  expect(first.earthCenter.length()).toBeGreaterThan(1_000_000);
});

it("makes the blue solar glow peak near the horizon and fade at noon and deep night", () => {
  expect(marsDaylight(new Vector3(0, 0, 1).dot(new Vector3(1, 0, 0))).blue).toBe(1);
  expect(marsDaylight(1).blue).toBe(0);
  expect(marsDaylight(-1).blue).toBe(0);
});
