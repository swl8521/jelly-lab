import { describe, expect, it } from "vitest";
import { namesForView } from "./RoundGround";
import { basisAt } from "../objects/MoonGlobe";
import { NAME_SIZE, nameWidth } from "../objects/floorNames";
import { MOON_SPHERE_RADIUS, degreesOf, towards } from "../world/moon";
import { MOON_PLACES, type MoonPlace } from "../world/moonPlaces";

/** Where a name is drawn, and the ground it covers there. */
function drawn(one: MoonPlace) {
  const degrees = degreesOf(one.x, one.z);
  const to = towards(degrees.lat, degrees.lon);
  const at = {
    x: to.x * MOON_SPHERE_RADIUS,
    y: to.y * MOON_SPHERE_RADIUS,
    z: to.z * MOON_SPHERE_RADIUS,
  };

  return { name: one.name, at, basis: basisAt(at.x, at.y, at.z), wide: nameWidth(one.name) };
}

/** The pairs of names drawn across one another, as seen from a point. */
function crossing(lat: number, lon: number): string[] {
  const spots = namesForView(lat, lon).map(drawn);
  const crossed: string[] = [];

  for (let i = 0; i < spots.length; i++) {
    for (let j = i + 1; j < spots.length; j++) {
      const one = spots[i];
      const other = spots[j];
      const away = {
        x: other.at.x - one.at.x, y: other.at.y - one.at.y, z: other.at.z - one.at.z,
      };
      // Along the ground, in the frame the letters are laid out in: a label
      // covers its own width east and `NAME_SIZE` north of where it sits.
      const east = Math.abs(
        away.x * one.basis.east.x + away.y * one.basis.east.y + away.z * one.basis.east.z,
      );
      const north = Math.abs(
        away.x * one.basis.north.x + away.y * one.basis.north.y + away.z * one.basis.north.z,
      );

      if (east < (one.wide + other.wide) / 2 && north < NAME_SIZE) {
        crossed.push(`${lat},${lon}: ${one.name} across ${other.name}`
          + ` (east ${east.toFixed(2)} of ${((one.wide + other.wide) / 2).toFixed(2)})`);
      }
    }
  }

  return crossed;
}

describe("place names drawn on the ball", () => {
  it("keeps unlocked Torricelli R visible instead of spending its slot on locked names", () => {
    const place = MOON_PLACES.find(place => place.name === "Torricelli R")!;
    const coords = degreesOf(place.x, place.z);
    expect(namesForView(coords.lat, coords.lon, place => place.name === "Torricelli R", "Torricelli R")
      .map(place => place.name)).toEqual(["Torricelli R"]);
    expect(namesForView(coords.lat, coords.lon, () => true, "Torricelli R")[0].name).toBe("Torricelli R");
    expect(namesForView(coords.lat, coords.lon, () => false)).toEqual([]);
  });
  it("does not draw one name across another at the spot that showed it", () => {
    // Longomontanus and Longomontanus Z, eleven units apart on the flat map
    // and seven on the ground: the pair in the picture the bug came with.
    expect(crossing(-49.6, -21.9)).toEqual([]);
  });

  it("does not draw one across another anywhere on the Moon", () => {
    const crossed: string[] = [];

    for (let lat = -85; lat <= 85; lat += 5) {
      for (let lon = -170; lon <= 170; lon += 10) crossed.push(...crossing(lat, lon));
    }

    expect(crossed).toEqual([]);
  });
});
