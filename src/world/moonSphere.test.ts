import { describe, expect, it } from "vitest";
import {
  MAP_LONGITUDE, MOON_EAST, MOON_NORTH, MOON_SPHERE_RADIUS, RADIUS,
  METRES_PER_UNIT, MOON_PLACES, degreesOf, eastWest, latLonOf, northSouth,
  placeOf, towards,
} from "./moon";
import {
  HEIGHT_LIFT, type HeightGrid, heightAt, radiusAt, roundGroundFrom,
} from "./moonHeight";

/**
 * A small grid standing in for the real one, so the numbers are checkable.
 *
 * Four columns by two rows, which is the real grid's 2184 x 1092 shrunk: one
 * `step` has to cover twice as much longitude as latitude, so the counts must
 * be in that ratio too. Samples sit at cell centres, half a step in from the
 * edges, which is where `heightAt` looks for them.
 */
const GRID: HeightGrid = {
  minX: -MOON_EAST, minZ: -MOON_NORTH, step: (MOON_EAST * 2) / 4,
  width: 4, height: 2,
};

/** Metres of height at each sample of GRID, west to east then north to south. */
function gridOf(values: readonly number[]): Int16Array {
  expect(values.length).toBe(GRID.width * GRID.height);
  return Int16Array.from(values);
}

describe("the Moon as a ball", () => {
  it("is the flat map's eastern edge divided by pi", () => {
    // Same Moon, same scale, laid out differently: the flat map's east edge
    // was half way round the equator.
    expect(MOON_SPHERE_RADIUS).toBeCloseTo(MOON_EAST / Math.PI, 9);
    expect(MOON_SPHERE_RADIUS).toBeCloseTo((RADIUS * 1000) / METRES_PER_UNIT, 9);
    expect(MOON_SPHERE_RADIUS).toBeCloseTo(173.74, 6);
  });

  it("puts the origin where the flat map put it, and north up", () => {
    const origin = towards(0, 0);

    expect(origin.x).toBeCloseTo(0, 12);
    expect(origin.y).toBeCloseTo(0, 12);
    expect(origin.z).toBeCloseTo(1, 12);

    expect(towards(90, 0).y).toBeCloseTo(1, 12);
    expect(towards(-90, 0).y).toBeCloseTo(-1, 12);
    // East is +x, as on the flat map.
    expect(towards(0, 90).x).toBeCloseTo(1, 12);
  });

  it("reads back the latitude and longitude it was given", () => {
    for (const [lat, lon] of [
      [0, 0], [37, 127], [-20, 95], [89, -179], [-45, 180], [0, -90],
    ]) {
      const d = towards(lat, lon);
      const back = latLonOf(d.x, d.y, d.z);

      expect(back.lat, `${lat},${lon}`).toBeCloseTo(lat, 9);
      // 180 and -180 are the same meridian, which is the whole point.
      expect(Math.cos((back.lon * Math.PI) / 180))
        .toBeCloseTo(Math.cos((lon * Math.PI) / 180), 9);
      expect(Math.sin((back.lon * Math.PI) / 180))
        .toBeCloseTo(Math.sin((lon * Math.PI) / 180), 9);
    }
  });

  it("does not mind the length of the direction it is given", () => {
    const near = latLonOf(0.001, 0, 0.001);
    const far = latLonOf(5000, 0, 5000);

    expect(near.lat).toBeCloseTo(far.lat, 12);
    expect(near.lon).toBeCloseTo(far.lon, 12);
  });

  it("has no direction to give at the centre", () => {
    expect(latLonOf(0, 0, 0)).toEqual({ lat: 0, lon: 0 });
  });
});

describe("the ground as a radius", () => {
  it("is the sphere's radius plus the height the flat floor would give", () => {
    const heights = gridOf([
      0, 100, 200, 300,
      -100, 0, 50, 400,
    ]);

    for (const [lat, lon] of [[0, 0], [10, -40], [-30, 100]]) {
      const d = towards(lat, lon);
      const flat = placeOf(lat, lon);

      expect(radiusAt(heights, d.x, d.y, d.z, GRID), `${lat},${lon}`)
        .toBeCloseTo(
          MOON_SPHERE_RADIUS + heightAt(heights, flat.x, flat.z, GRID),
          9,
        );
    }
  });

  it("lifts the relief by the same three times the flat floor does", () => {
    // 100 m at ten kilometres to the unit is a hundredth of a unit, times the
    // lift. One place to read the lift from, as before.
    // Flat at 100 m everywhere, so no interpolation can muddy the reading.
    const heights = gridOf([
      100, 100, 100, 100,
      100, 100, 100, 100,
    ]);
    const d = towards(0, 0);

    expect(radiusAt(heights, d.x, d.y, d.z, GRID) - MOON_SPHERE_RADIUS)
      .toBeCloseTo((100 / METRES_PER_UNIT) * HEIGHT_LIFT, 9);
  });

  it("has no seam at the antimeridian", () => {
    // What the flat map could not do. Going west past 180 degrees used to walk
    // off the edge of the floor; here it is the next step along the same
    // ground, and the height either side of it must agree.
    // A trench down the antimeridian: the westmost and eastmost samples are
    // the same place, so they hold the same height.
    const heights = gridOf([
      -400, 0, 0, -400,
      -400, 0, 0, -400,
    ]);

    const east = towards(0, MAP_LONGITUDE - 1e-7);
    const west = towards(0, -MAP_LONGITUDE + 1e-7);

    expect(radiusAt(heights, east.x, east.y, east.z, GRID))
      .toBeCloseTo(radiusAt(heights, west.x, west.y, west.z, GRID), 6);
  });

  it("gives a radius at both poles", () => {
    const heights = gridOf([
      500, 500, 500, 500,
      -500, -500, -500, -500,
    ]);

    const north = towards(90, 0);
    const south = towards(-90, 0);

    // North is the top row of the grid, which is 500 m up; south the bottom.
    expect(radiusAt(heights, north.x, north.y, north.z, GRID))
      .toBeCloseTo(MOON_SPHERE_RADIUS + (500 / METRES_PER_UNIT) * HEIGHT_LIFT, 6);
    expect(radiusAt(heights, south.x, south.y, south.z, GRID))
      .toBeCloseTo(MOON_SPHERE_RADIUS - (500 / METRES_PER_UNIT) * HEIGHT_LIFT, 6);
  });

  it("never returns a radius a jelly could fall through", () => {
    // The deepest the real band goes is about -8.7 km, which is 2.6 units of
    // lifted relief: nowhere near enough to reach the centre. A radius that
    // came out at or below zero would turn the round world inside out.
    const heights = gridOf([
      -32768, -32768, -32768, -32768,
      -32768, -32768, -32768, -32768,
    ]);
    const d = towards(12, 34);

    expect(radiusAt(heights, d.x, d.y, d.z, GRID)).toBeGreaterThan(0);
  });
});

describe("the round ground from bytes", () => {
  it("refuses bytes that are not the grid", () => {
    expect(roundGroundFrom(new ArrayBuffer(10))).toBeNull();
  });
});

describe("writing a place the way a map writes it", () => {
  it("puts east and west on a longitude", () => {
    expect(eastWest(45.671)).toBe("45.67°E");
    expect(eastWest(-120.5)).toBe("120.50°W");
  });

  it("puts north and south on a latitude", () => {
    expect(northSouth(12.344)).toBe("12.34°N");
    expect(northSouth(-62)).toBe("62.00°S");
  });

  it("leaves the prime meridian and the equator without a letter", () => {
    // Zero is not east of anything.
    expect(eastWest(0)).toBe("0.00°");
    expect(northSouth(0)).toBe("0.00°");
  });

  it("leaves the antimeridian without a letter, from either side", () => {
    // 180 east and 180 west are the same meridian: this is the line the
    // number has to break at even though the ground does not.
    expect(eastWest(MAP_LONGITUDE)).toBe("180.00°");
    expect(eastWest(-MAP_LONGITUDE)).toBe("180.00°");
  });

  it("reads as east turning into west across that line", () => {
    // What the readout does as a player walks east over the antimeridian. The
    // bare number jumped from 180 to -180 and looked like a fault.
    expect(eastWest(179.99)).toBe("179.99°E");
    expect(eastWest(-179.99)).toBe("179.99°W");
  });

  it("does not write a signed zero as south or west", () => {
    // -0.001 rounds to zero, and "0.00 degrees south" is not a place.
    expect(northSouth(-0.001)).toBe("0.00°");
    expect(eastWest(-0.004)).toBe("0.00°");
  });

  it("writes a pole as north or south of the equator", () => {
    expect(northSouth(90)).toBe("90.00°N");
    expect(northSouth(-90)).toBe("90.00°S");
  });

  it("gives a dash rather than nonsense for a number that is not one", () => {
    expect(eastWest(Number.NaN)).toBe("-");
    expect(northSouth(Number.POSITIVE_INFINITY)).toBe("-");
  });

  it("takes however many digits it is asked for", () => {
    expect(eastWest(45.6789, 0)).toBe("46°E");
    expect(northSouth(-1.23456, 4)).toBe("1.2346°S");
  });
});

describe("going back from the flat map to the ball", () => {
  it("undoes placeOf", () => {
    // The gazetteer holds floor coordinates, so putting a named crater on the
    // ball means reading its latitude and longitude back out of them.
    for (const [lat, lon] of [
      [0, 0], [37, 127], [-62, -14], [90, 0], [-90, 180], [12.5, -179.9],
    ]) {
      const at = placeOf(lat, lon);
      const back = degreesOf(at.x, at.z);

      expect(back.lat, `${lat},${lon}`).toBeCloseTo(lat, 9);
      expect(back.lon, `${lat},${lon}`).toBeCloseTo(lon, 9);
    }
  });

  it("reaches the edges of the flat map at the edges of the ball", () => {
    expect(degreesOf(MOON_EAST, 0).lon).toBeCloseTo(180, 6);
    expect(degreesOf(0, -MOON_NORTH).lat).toBeCloseTo(90, 6);
    expect(degreesOf(0, MOON_NORTH).lat).toBeCloseTo(-90, 6);
  });

  it("agrees with the direction the ball uses, for a real crater", () => {
    const copernicus = MOON_PLACES.find((one) => one.name === "Copernicus");

    expect(copernicus).toBeDefined();
    if (!copernicus) return;

    const degrees = degreesOf(copernicus.x, copernicus.z);
    const direction = towards(degrees.lat, degrees.lon);

    // Copernicus is at about 10 degrees north, 20 west: on the near side, so
    // the direction still points mostly at the Earth, which is +z.
    expect(degrees.lat).toBeGreaterThan(5);
    expect(degrees.lat).toBeLessThan(15);
    expect(degrees.lon).toBeLessThan(0);
    expect(direction.z).toBeGreaterThan(0.9);

    // And it reads back as the same place.
    const back = latLonOf(direction.x, direction.y, direction.z);

    expect(back.lat).toBeCloseTo(degrees.lat, 9);
    expect(back.lon).toBeCloseTo(degrees.lon, 9);
  });
});
