import { describe, expect, it } from "vitest";
import {
  MAP_LATITUDE, MAP_LONGITUDE, MOON_EAST, MOON_NORTH, MOON_PLACES, METRES_PER_UNIT, RADIUS,
  namesIn, placeOf, radiusOf,
} from "./moon";
import { boxAround } from "./mapClip";

describe("where the Moon is", () => {
  it("puts the origin on the face that looks at Earth", () => {
    expect(placeOf(0, 0).x).toBeCloseTo(0, 9);
    expect(placeOf(0, 0).z).toBeCloseTo(0, 9);
  });

  it("puts south at +z and east at +x, as a map held the usual way up", () => {
    expect(placeOf(-10, 0).z).toBeGreaterThan(0);
    expect(placeOf(0, 10).x).toBeGreaterThan(0);
  });

  it("reaches the seam at 180 degrees and the poles, and no further", () => {
    expect(placeOf(0, MAP_LONGITUDE).x).toBeCloseTo(MOON_EAST, 6);
    expect(placeOf(-MAP_LATITUDE, 0).z).toBeCloseTo(MOON_NORTH, 6);
  });

  it("is twice as wide as it is tall, because the sphere is", () => {
    // Longitude runs twice as far as latitude. A floor clipped to a square
    // would be throwing away a quarter of the Moon.
    expect(MOON_EAST).toBeCloseTo(MOON_NORTH * 2, 6);
  });

  it("is the size the Moon is, at ten kilometres to the unit", () => {
    // Half the way round the Moon, in units, and a quarter of the way for
    // the poles.
    const half = (Math.PI * RADIUS * 1000) / METRES_PER_UNIT;

    expect(MOON_EAST).toBeCloseTo(half, 6);
    // Well inside what the coordinates allow: this is the arithmetic the
    // near-side-only map got wrong by a factor of ten. See
    // MAX_WORLD_HALF_EXTENT, which is 2,000.
    expect(MOON_EAST).toBeLessThan(600);
  });
});

describe("how wide a feature is", () => {
  it("takes its size from the diameter the gazetteer gives in kilometres", () => {
    // Copernicus is 96 km across, so 4.8 units of radius at 10 km a unit.
    expect(radiusOf({ name: "x", x: 0, z: 0, wide: 96, rank: 3, round: true }))
      .toBeCloseTo(4.8, 6);
  });
});

describe("the names in a room", () => {
  it("writes a mare before a crater, and the near before the far", () => {
    const box = boxAround({ x: 0, z: 0 });
    const names = namesIn(box, [
      { name: "far crater", x: 20, z: 20, wide: 30, rank: 1, round: true },
      { name: "near crater", x: 1, z: 1, wide: 30, rank: 1, round: true },
      { name: "a sea", x: 20, z: 20, wide: 400, rank: 4, round: true },
    ]);

    expect(names.map((one) => one.name)).toEqual(["a sea", "near crater", "far crater"]);
  });

  it("writes no more than it was asked for", () => {
    expect(namesIn(boxAround({ x: 0, z: 0 }), MOON_PLACES, 5).length).toBeLessThanOrEqual(5);
  });

  it("names the sea you are standing in, whose middle is rooms away", () => {
    const imbrium = MOON_PLACES.find((one) => one.name === "Mare Imbrium");
    expect(imbrium).toBeDefined();
    if (!imbrium) return;

    const inside = boxAround({ x: imbrium.x + radiusOf(imbrium) * 0.8, z: imbrium.z });

    expect(namesIn(inside, [imbrium]).map((one) => one.name)).toEqual(["Mare Imbrium"]);
  });

  it("leaves a lettered satellite crater until there is nothing else", () => {
    const lettered = MOON_PLACES.filter((one) => one.rank === 0);
    const named = MOON_PLACES.filter((one) => one.rank > 0);

    // There are more lettered craters than craters with names of their own,
    // so ranking them by width would crowd out the names a player steers by.
    expect(lettered.length).toBeGreaterThan(named.length);

    // A wide lettered one still loses to a narrow named one.
    const both = namesIn(boxAround({ x: 0, z: 0 }), [
      { name: "Somebody A", x: 1, z: 1, wide: 200, rank: 0, round: true },
      { name: "Somebody", x: 8, z: 8, wide: 25, rank: 1, round: true },
    ], 1);

    expect(both.map((one) => one.name)).toEqual(["Somebody"]);
  });
});

describe("the gazetteer this was built from", () => {
  it("holds the whole sphere and nothing off it", () => {
    for (const place of MOON_PLACES) {
      expect(Math.abs(place.x)).toBeLessThanOrEqual(MOON_EAST + 1e-6);
      expect(Math.abs(place.z)).toBeLessThanOrEqual(MOON_NORTH + 1e-6);
    }
  });

  it("holds the far side too", () => {
    // Named for the people whose instruments first saw this side, which is
    // the point of having it: nobody has ever looked at it from here.
    for (const name of ["Mare Moscoviense", "Tsiolkovskiy", "Apollo"]) {
      const place = MOON_PLACES.find((one) => one.name === name);

      expect(place, name).toBeDefined();
      expect(Math.abs(place?.x ?? 0)).toBeGreaterThan(MOON_NORTH);
    }
  });

  it("holds nothing too small to see", () => {
    for (const place of MOON_PLACES) expect(place.wide).toBeGreaterThanOrEqual(20);
  });

  it("knows the craters everybody knows", () => {
    for (const name of ["Copernicus", "Tycho", "Mare Imbrium", "Oceanus Procellarum"]) {
      expect(MOON_PLACES.some((one) => one.name === name)).toBe(true);
    }
  });
});
