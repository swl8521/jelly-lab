import {
  AstroTime, Body, CorrectLightTravel, GeoMoon, HelioVector, KM_PER_AU, RotateVector,
  RotationAxis, Rotation_EQD_EQJ, SiderealTime, Vector, type AxisInfo,
} from "astronomy-engine";
import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { METRES_PER_UNIT } from "./moon";

export const EARTH_RADIUS_UNITS = 6371 * 1000 / METRES_PER_UNIT;
export const SUN_RADIUS_UNITS = 695700 * 1000 / METRES_PER_UNIT;
export const LUNAR_PLANETS = [
  Body.Mercury, Body.Venus, Body.Mars, Body.Jupiter, Body.Saturn, Body.Uranus,
] as const;
const AU_IN_WORLD_UNITS = KM_PER_AU * 1000 / METRES_PER_UNIT;

function bodyAxes(axis: AxisInfo) {
  const north = new Vector3(axis.north.x, axis.north.y, axis.north.z);
  const ra = MathUtils.degToRad(15 * axis.ra);
  const spin = MathUtils.degToRad(axis.spin % 360);
  const node = new Vector3(-Math.sin(ra), Math.cos(ra), 0);
  const prime = node.applyAxisAngle(north, spin);
  const east = new Vector3().crossVectors(north, prime);
  return { east, north, prime };
}

export function lunarSkyAt(date: Date) {
  const time = new AstroTime(date);
  const { east, north, prime } = bodyAxes(RotationAxis(Body.Moon, time));
  // Moon coordinates are +X east, +Y north, +Z at the prime meridian.
  const toMoon = new Matrix4().makeBasis(east, north, prime).transpose();
  const moon = GeoMoon(time);
  const earth = HelioVector(Body.Earth, time);
  const siderealAngle = MathUtils.degToRad(15 * SiderealTime(time));
  const equatorToJ2000 = Rotation_EQD_EQJ(time);
  const greenwich = RotateVector(equatorToJ2000,
    new Vector(Math.cos(siderealAngle), Math.sin(siderealAngle), 0, time));
  const earthPrime = new Vector3(greenwich.x, greenwich.y, greenwich.z);
  const pole = RotateVector(equatorToJ2000, new Vector(0, 0, 1, time));
  const earthNorth = new Vector3(pole.x, pole.y, pole.z);
  // SphereGeometry's texture starts at the antimeridian. U increases east.
  const earthOrientation = new Matrix4()
    .makeBasis(earthPrime, earthNorth, new Vector3().crossVectors(earthPrime, earthNorth))
    .premultiply(toMoon);
  const observerX = earth.x + moon.x;
  const observerY = earth.y + moon.y;
  const observerZ = earth.z + moon.z;
  const planets = LUNAR_PLANETS.map((body) => {
    // Keep the lunar observer at reception time while backdating the planet.
    const apparent = CorrectLightTravel((emission) => {
      const planet = HelioVector(body, emission);
      return new Vector(planet.x - observerX, planet.y - observerY, planet.z - observerZ, emission);
    }, time);
    return new Vector3(apparent.x, apparent.y, apparent.z)
      .multiplyScalar(AU_IN_WORLD_UNITS)
      .applyMatrix4(toMoon);
  });
  return {
    stars: new Quaternion().setFromRotationMatrix(toMoon),
    earthOrientation: new Quaternion().setFromRotationMatrix(earthOrientation),
    earthCenter: new Vector3(-moon.x, -moon.y, -moon.z)
      .multiplyScalar(AU_IN_WORLD_UNITS)
      .applyMatrix4(toMoon),
    sunFromEarth: new Vector3(-earth.x, -earth.y, -earth.z).applyMatrix4(toMoon).normalize(),
    sunCenter: new Vector3(-observerX, -observerY, -observerZ)
      .multiplyScalar(AU_IN_WORLD_UNITS)
      .applyMatrix4(toMoon),
    planets,
  };
}
