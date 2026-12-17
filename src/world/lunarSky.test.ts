import { GeoVector } from "astronomy-engine";
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { LUNAR_PLANETS, SUN_RADIUS_UNITS, lunarSkyAt } from "./lunarSky";
import { MOON_SPHERE_RADIUS, towards } from "./moon";

const newMoon = new Date("2024-04-08T18:21:00Z");
const fullMoon = new Date("2024-03-25T07:00:00Z");

describe("lunar sky", () => {
  it("keeps Earth above the near side and below the far side", () => {
    const { earthCenter } = lunarSkyAt(newMoon);
    expect(earthCenter.length()).toBeGreaterThan(35_000);
    for (const [longitude, visible] of [[0, true], [180, false]] as const) {
      const { x, y, z } = towards(0, longitude);
      const zenith = new Vector3(x, y, z);
      const observer = zenith.clone().multiplyScalar(MOON_SPHERE_RADIUS);
      expect(earthCenter.clone().sub(observer).dot(zenith) > 0).toBe(visible);
    }
  });

  it("shows nearly full Earth at new Moon and dark Earth at full Moon", () => {
    const illumination = (time: Date) => {
      const { earthCenter, sunFromEarth } = lunarSkyAt(time);
      return (1 + earthCenter.normalize().negate().dot(sunFromEarth)) / 2;
    };
    expect(illumination(newMoon)).toBeGreaterThan(0.99);
    expect(illumination(fullMoon)).toBeLessThan(0.01);
  });

  it("rotates the star field and changes the sub-Earth direction over time", () => {
    const later = lunarSkyAt(new Date(newMoon.getTime() + 86_400_000));
    const initial = lunarSkyAt(newMoon);
    expect(initial.stars.angleTo(later.stars)).toBeGreaterThan(0.2);
    expect(initial.earthCenter.angleTo(later.earthCenter)).toBeGreaterThan(0.001);
    expect(initial.earthOrientation.angleTo(later.earthOrientation)).toBeGreaterThan(0.2);
  });

  it("places the Sun opposite Earth in the lunar sky at a terrestrial solar eclipse", () => {
    const { earthCenter, sunCenter } = lunarSkyAt(newMoon);
    const diameter = 2 * Math.asin(SUN_RADIUS_UNITS / sunCenter.length()) * 180 / Math.PI;
    expect(diameter).toBeCloseTo(0.53, 2);
    expect(earthCenter.angleTo(sunCenter)).toBeGreaterThan(3.12);
  });

  it("switches the prime meridian and antimeridian between day and night over a half lunation", () => {
    const zenith = new Vector3(0, 0, 1);
    const nearSideNewMoon = lunarSkyAt(newMoon).sunCenter.normalize().dot(zenith);
    const nearSideFullMoon = lunarSkyAt(fullMoon).sunCenter.normalize().dot(zenith);
    expect(nearSideNewMoon).toBeLessThan(-0.95);
    expect(nearSideFullMoon).toBeGreaterThan(0.95);
  });

  it("places planets near their geocentric directions while accounting for the Moon's position", () => {
    const { planets, stars } = lunarSkyAt(newMoon);
    const toJ2000 = stars.clone().invert();
    for (const [index, body] of LUNAR_PLANETS.entries()) {
      const geocentric = GeoVector(body, newMoon, false);
      const fromEarth = new Vector3(geocentric.x, geocentric.y, geocentric.z);
      const fromMoon = planets[index].clone().applyQuaternion(toJ2000);
      const correction = fromMoon.angleTo(fromEarth);
      expect(correction).toBeGreaterThan(0.00001);
      expect(correction).toBeLessThan(0.005);
    }
  });
});
