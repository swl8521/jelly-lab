import { describe, expect, it } from "vitest";
import {
  SPHERE_CELL_SIZE, bandCount, columnCount, distanceToSphereCell, groundDistance,
  sphereCellCount, sphereCellKeyOf, sphereCellOf, sphereCellsWithin, wrapLongitude,
} from "./sphereCells";
import { MOON_SPHERE_RADIUS } from "../world/moon";

describe("how the ball is cut into rooms", () => {
  it("makes rooms about as wide as the flat world's, everywhere", () => {
    // The reason for bands at all. Keyed by the flat map's coordinates a room
    // is 0.14 units wide at 89.5 degrees, a seventh of a jelly.
    const bands = bandCount();

    for (let band = 0; band < bands; band++) {
      const cell = sphereCellOf(`${band}:0`);
      const wide = groundDistance(
        cell.centre.lat, cell.minLon, cell.centre.lat, cell.maxLon,
      );
      const tall = groundDistance(cell.minLat, 0, cell.maxLat, 0);

      expect(wide, `band ${band} across`).toBeGreaterThan(SPHERE_CELL_SIZE * 0.7);
      expect(wide, `band ${band} across`).toBeLessThan(SPHERE_CELL_SIZE * 1.3);
      expect(tall, `band ${band} down`).toBeCloseTo(SPHERE_CELL_SIZE, 0);
    }
  });

  it("thins out toward the poles, and never below one column", () => {
    expect(columnCount(Math.floor(bandCount() / 2))).toBe(68);
    expect(columnCount(0)).toBeLessThan(10);
    expect(columnCount(0)).toBeGreaterThanOrEqual(1);
    expect(columnCount(bandCount() - 1)).toBe(columnCount(0));
  });

  it("holds the whole Moon in about fifteen hundred rooms", () => {
    expect(sphereCellCount()).toBe(1478);
  });

  it("covers the ball once: every place is in exactly one room", () => {
    for (const [lat, lon] of [
      [0, 0], [90, 0], [-90, 0], [89.999, 179.999], [-89.999, -179.999],
      [37, 127], [-62, -14], [0, 180], [0, -180], [45.5, 90.5],
    ]) {
      const key = sphereCellKeyOf(lat, lon);
      const cell = sphereCellOf(key);

      expect(lat, `${lat},${lon} latitude`).toBeGreaterThanOrEqual(cell.minLat - 1e-9);
      expect(lat, `${lat},${lon} latitude`).toBeLessThanOrEqual(cell.maxLat + 1e-9);
      expect(distanceToSphereCell(cell, lat, lon), `${lat},${lon} inside`)
        .toBeCloseTo(0, 9);
    }
  });

  it("puts the two sides of the antimeridian in rooms that touch", () => {
    // The whole point. On the flat map these were the opposite edges of the
    // floor with the rest of the world in between.
    const east = sphereCellKeyOf(0, 179.9);
    const west = sphereCellKeyOf(0, -179.9);

    expect(east).not.toBe(west);

    // Same band, and the last column next to the first.
    const [eastBand, eastColumn] = east.split(":").map(Number);
    const [westBand, westColumn] = west.split(":").map(Number);

    expect(eastBand).toBe(westBand);
    expect(eastColumn).toBe(columnCount(eastBand) - 1);
    expect(westColumn).toBe(0);

    // And each is in the other's reach, which is what decides whether the
    // players in them can see each other.
    expect(sphereCellsWithin(0, 179.9, 24)).toContain(west);
    expect(sphereCellsWithin(0, -179.9, 24)).toContain(east);
  });

  it("refuses a key that is not a room", () => {
    for (const key of ["", "x:0", "0", "0:-1", `${bandCount()}:0`, "0:999", "1.5:0"]) {
      expect(() => sphereCellOf(key), key).toThrow();
    }
  });

  it("shows the middle of the world to a client with nowhere to be", () => {
    expect(sphereCellKeyOf(Number.NaN, Number.NaN)).toBe(sphereCellKeyOf(0, 0));
  });
});

describe("bringing a longitude back into range", () => {
  it("leaves one that is already in range", () => {
    expect(wrapLongitude(0)).toBe(0);
    expect(wrapLongitude(179.9)).toBeCloseTo(179.9, 9);
    expect(wrapLongitude(-179.9)).toBeCloseTo(-179.9, 9);
  });

  it("wraps one that has gone right round", () => {
    expect(wrapLongitude(180)).toBeCloseTo(-180, 9);
    expect(wrapLongitude(181)).toBeCloseTo(-179, 9);
    expect(wrapLongitude(-181)).toBeCloseTo(179, 9);
    expect(wrapLongitude(540)).toBeCloseTo(-180, 9);
  });
});

describe("how far apart two places are", () => {
  it("is a quarter of the way round from the equator to a pole", () => {
    const quarter = (Math.PI * MOON_SPHERE_RADIUS) / 2;

    expect(groundDistance(0, 0, 90, 0)).toBeCloseTo(quarter, 6);
    expect(groundDistance(0, 0, 0, 90)).toBeCloseTo(quarter, 6);
  });

  it("is half way round to the far side", () => {
    expect(groundDistance(0, 0, 0, 180))
      .toBeCloseTo(Math.PI * MOON_SPHERE_RADIUS, 6);
  });

  it("is nothing from a place to itself", () => {
    expect(groundDistance(37, 127, 37, 127)).toBeCloseTo(0, 9);
  });

  it("does not care which way round the antimeridian it is measured", () => {
    // Two steps apart, not most of the way round the Moon.
    expect(groundDistance(0, 179.5, 0, -179.5)).toBeCloseTo(
      groundDistance(0, -0.5, 0, 0.5), 6,
    );
  });

  it("keeps its accuracy over a jelly's width", () => {
    // A thousandth of a degree is about 0.03 units. The plain cosine formula
    // loses most of its digits at this size, which is why this is a haversine.
    const small = groundDistance(0, 0, 0, 0.001);

    expect(small).toBeGreaterThan(0);
    expect(small).toBeCloseTo((0.001 * Math.PI * MOON_SPHERE_RADIUS) / 180, 9);
  });
});

describe("how far a place is from a room", () => {
  it("is nothing for a place inside it", () => {
    const cell = sphereCellOf(sphereCellKeyOf(12, 34));

    expect(distanceToSphereCell(cell, 12, 34)).toBe(0);
  });

  it("grows with how far outside the place is", () => {
    const cell = sphereCellOf("17:34");
    const near = distanceToSphereCell(cell, cell.centre.lat, cell.maxLon + 1);
    const far = distanceToSphereCell(cell, cell.centre.lat, cell.maxLon + 10);

    expect(near).toBeGreaterThan(0);
    expect(far).toBeGreaterThan(near);
  });

  it("measures the short way round the antimeridian", () => {
    // A room at the eastern end of its band, and a place just west of -180.
    const band = Math.floor(bandCount() / 2);
    const last = sphereCellOf(`${band}:${columnCount(band) - 1}`);
    const apart = distanceToSphereCell(last, last.centre.lat, -179.9);

    // One step over the line, not all the way round the Moon.
    expect(apart).toBeLessThan(SPHERE_CELL_SIZE);
  });

  it("never reports a place as further than it is", () => {
    // A distance that came out too large would drop a room out of someone's
    // interest, which is a player who cannot see the player beside them. The
    // edges are walked rather than the corners clamped for this reason.
    const cell = sphereCellOf("8:5");

    for (const [lat, lon] of [
      [cell.maxLat + 3, cell.centre.lon], [cell.minLat - 3, cell.centre.lon],
      [cell.centre.lat, cell.minLon - 3], [cell.centre.lat, cell.maxLon + 3],
      [cell.maxLat + 2, cell.maxLon + 2], [cell.minLat - 2, cell.minLon - 2],
    ]) {
      const reported = distanceToSphereCell(cell, lat, lon);
      // Against the distance to every corner and to the middle of each edge,
      // none of which can be nearer than the nearest point of the room.
      const checks = [
        [cell.minLat, cell.minLon], [cell.minLat, cell.maxLon],
        [cell.maxLat, cell.minLon], [cell.maxLat, cell.maxLon],
        [cell.centre.lat, cell.minLon], [cell.centre.lat, cell.maxLon],
        [cell.minLat, cell.centre.lon], [cell.maxLat, cell.centre.lon],
      ];

      for (const [atLat, atLon] of checks) {
        expect(reported, `${lat},${lon} against ${atLat},${atLon}`)
          .toBeLessThanOrEqual(groundDistance(lat, lon, atLat, atLon) + 1e-9);
      }
    }
  });

  it("gives up on a place that is not a place", () => {
    expect(distanceToSphereCell(sphereCellOf("0:0"), Number.NaN, 0)).toBe(Infinity);
  });
});

describe("which rooms a place can see into", () => {
  it("always holds the room the place is in", () => {
    for (const [lat, lon] of [[0, 0], [90, 0], [-90, 0], [37, 127], [0, -180]]) {
      expect(sphereCellsWithin(lat, lon, 24), `${lat},${lon}`)
        .toContain(sphereCellKeyOf(lat, lon));
    }
  });

  it("holds every room within reach and no room outside it", () => {
    const reach = 30;
    const found = new Set(sphereCellsWithin(20, 50, reach));

    for (let band = 0; band < bandCount(); band++) {
      for (let column = 0; column < columnCount(band); column++) {
        const key = `${band}:${column}`;
        const near = distanceToSphereCell(sphereCellOf(key), 20, 50) <= reach;

        expect(found.has(key), `${key} ${near ? "missing" : "extra"}`).toBe(near);
      }
    }
  });

  it("reaches round the pole rather than stopping at it", () => {
    // Walking over a pole is walking on: the rooms on the far side of it are
    // next door. A grid keyed by latitude would have run out of world here.
    const over = sphereCellsWithin(89, 0, 40);
    const across = sphereCellKeyOf(89, 180);

    expect(over).toContain(across);
  });

  it("grows with the reach it is given", () => {
    const near = sphereCellsWithin(0, 0, 10).length;
    const far = sphereCellsWithin(0, 0, 60).length;

    expect(near).toBeGreaterThan(0);
    expect(far).toBeGreaterThan(near);
  });

  it("holds the whole ball when the reach is the whole ball", () => {
    expect(new Set(sphereCellsWithin(0, 0, Math.PI * MOON_SPHERE_RADIUS)).size)
      .toBe(sphereCellCount());
  });
});
