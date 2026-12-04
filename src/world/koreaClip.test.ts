import { describe, expect, it } from "vitest";
import {
  MOST_NAMES, boxAround, boxHolds, clipCoast, clipRing, coastIn, landIn,
  placesIn, roadsIn,
} from "./koreaClip";
import { KOREA_PLACES } from "./koreaPlaces";
import { KOREA_ROADS } from "./koreaRoads";
import { isOnLand, placeOf } from "./korea";
import { AOI_CELL_SIZE } from "../shared/aoi";

/** A square of land from (-10,-10) to (10,10), closed. */
const SQUARE = [-10, -10, 10, -10, 10, 10, -10, 10, -10, -10];
const SMALL = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };

describe("the square of floor to draw", () => {
  it("is one room when nothing is spread", () => {
    const box = boxAround({ x: 1, z: 1 }, 0);

    expect(box.maxX - box.minX).toBe(AOI_CELL_SIZE);
    expect(box.maxZ - box.minZ).toBe(AOI_CELL_SIZE);
    expect(boxHolds(box, 1, 1)).toBe(true);
  });

  it("is nine rooms when it is spread by one", () => {
    const box = boxAround({ x: 1, z: 1 }, 1);

    expect(box.maxX - box.minX).toBe(AOI_CELL_SIZE * 3);
    expect(box.maxZ - box.minZ).toBe(AOI_CELL_SIZE * 3);
  });

  it("does not move while the viewer stays in one room", () => {
    const here = boxAround({ x: 1, z: 1 });
    const still = boxAround({ x: AOI_CELL_SIZE / 2 - 0.5, z: 1 });

    expect(still).toEqual(here);
  });

  it("does move when the viewer walks into the next room", () => {
    const here = boxAround({ x: 1, z: 1 });
    const next = boxAround({ x: AOI_CELL_SIZE / 2 + 0.5, z: 1 });

    expect(next.minX).toBe(here.minX + AOI_CELL_SIZE);
  });
});

describe("cutting the land down", () => {
  it("cuts a square to the box it is in", () => {
    const kept = clipRing(SQUARE, SMALL);
    const xs = kept.filter((_, i) => i % 2 === 0);

    expect(Math.min(...xs)).toBe(-5);
    expect(Math.max(...xs)).toBe(5);
  });

  it("keeps a ring that is wholly inside", () => {
    const kept = clipRing(SQUARE, { minX: -99, maxX: 99, minZ: -99, maxZ: 99 });

    expect(kept.length).toBe(SQUARE.length - 2);
  });

  it("drops a ring that is wholly outside", () => {
    expect(clipRing(SQUARE, { minX: 50, maxX: 60, minZ: 50, maxZ: 60 })).toEqual([]);
  });

  it("leaves nothing of the country out at sea", () => {
    // A box well off the west coast.
    const sea = placeOf(36.5, 124.5);

    expect(landIn(boxAround(sea))).toEqual([]);
    expect(coastIn(boxAround(sea))).toEqual([]);
  });

  it("draws land under Seoul Station", () => {
    expect(landIn(boxAround({ x: 0, z: 0 })).length).toBeGreaterThan(0);
  });

  it("never reaches past the box it was given", () => {
    const box = boxAround(placeOf(34.807, 126.392));

    for (const ring of landIn(box)) {
      for (let i = 0; i < ring.length; i += 2) {
        expect(ring[i]).toBeGreaterThanOrEqual(box.minX - 1e-6);
        expect(ring[i]).toBeLessThanOrEqual(box.maxX + 1e-6);
        expect(ring[i + 1]).toBeGreaterThanOrEqual(box.minZ - 1e-6);
        expect(ring[i + 1]).toBeLessThanOrEqual(box.maxZ + 1e-6);
      }
    }
  });
});

describe("cutting the coast down", () => {
  it("keeps only the steps that are in the box", () => {
    // Over the square's bottom left corner, so two of its sides run in.
    const corner = { minX: -20, maxX: 0, minZ: -20, maxZ: 0 };
    const coast = clipCoast(SQUARE, corner);

    expect(coast.length).toBeGreaterThan(0);
    for (let i = 0; i < coast.length; i += 2) {
      expect(coast[i]).toBeGreaterThanOrEqual(corner.minX - 1e-6);
      expect(coast[i]).toBeLessThanOrEqual(corner.maxX + 1e-6);
      expect(coast[i + 1]).toBeGreaterThanOrEqual(corner.minZ - 1e-6);
      expect(coast[i + 1]).toBeLessThanOrEqual(corner.maxZ + 1e-6);
    }
  });

  it("keeps nothing of a coast the box does not reach", () => {
    // The square's sides run along 10, and this box stops at 5.
    expect(clipCoast(SQUARE, SMALL)).toEqual([]);
  });

  it("does not draw the sides of the box as if they were coast", () => {
    // A box wholly inside the square: its own sides are the only lines
    // there, and none of them is a coast.
    expect(clipCoast(SQUARE, { minX: -2, maxX: 2, minZ: -2, maxZ: 2 })).toEqual([]);
  });

  it("draws the coast at Mokpo", () => {
    expect(coastIn(boxAround(placeOf(34.807, 126.392))).length).toBeGreaterThan(0);
  });
});

describe("the places named", () => {
  it("names Seoul in the room everyone starts in", () => {
    const named = placesIn(boxAround({ x: 0, z: 0 }, 0)).map((one) => one.name);

    expect(named).toContain("서울특별시");
  });

  it("names nothing out at sea", () => {
    expect(placesIn(boxAround(placeOf(36.5, 124.5)))).toEqual([]);
  });

  it("names more places with the eight rooms around than without", () => {
    const here = placesIn(boxAround({ x: 0, z: 0 }, 0));
    const around = placesIn(boxAround({ x: 0, z: 0 }, 1));

    expect(around.length).toBeGreaterThan(here.length);
  });

  it("puts nearly every place it names on land", () => {
    const whole = { minX: -500, maxX: 500, minZ: -500, maxZ: 500 };
    const all = placesIn(whole, KOREA_PLACES, Infinity);
    const adrift = all.filter((one) => !isOnLand(one.x, one.z));

    expect(all.length).toBeGreaterThan(1000);
    // A coastline simplified to half a kilometre loses the thin necks and
    // small islands that some coastal towns sit on, so a few names end up
    // just offshore. That is the price of a coast with a tenth of the
    // points, and it is a few in a thousand.
    expect(adrift.length / all.length).toBeLessThan(0.05);
  });
});

describe("the roads", () => {
  it("draws the same roads filed as it would unfiled", () => {
    // The index is only a way of not looking at every road. If it ever
    // answers differently from looking at every road, it is wrong.
    for (const at of [
      placeOf(37.5547, 126.9707), placeOf(35.18, 129.08),
      placeOf(36.35, 127.38), placeOf(33.5, 126.53),
    ]) {
      const box = boxAround(at);
      const filed = roadsIn(box);
      const all: number[] = [];
      for (const road of KOREA_ROADS) all.push(...clipCoast(road, box));

      expect(filed.length).toBe(all.length);
      expect([...filed].sort()).toEqual([...all].sort());
    }
  });

  it("stays inside the rooms it was asked for", () => {
    const box = boxAround({ x: 0, z: 0 });

    const road = roadsIn(box);
    expect(road.length).toBeGreaterThan(0);
    for (let i = 0; i < road.length; i += 2) {
      expect(road[i]).toBeGreaterThanOrEqual(box.minX - 1e-6);
      expect(road[i]).toBeLessThanOrEqual(box.maxX + 1e-6);
      expect(road[i + 1]).toBeGreaterThanOrEqual(box.minZ - 1e-6);
      expect(road[i + 1]).toBeLessThanOrEqual(box.maxZ + 1e-6);
    }
  });

  it("draws no roads out at sea", () => {
    expect(roadsIn(boxAround(placeOf(36.5, 124.5)))).toEqual([]);
  });
});

describe("how many names are drawn", () => {
  it("stops at a dozen, however many the country has there", () => {
    const seoul = placesIn(boxAround({ x: 0, z: 0 }));

    expect(seoul.length).toBeLessThanOrEqual(MOST_NAMES);
  });

  it("takes the cities before the towns", () => {
    const ranks = placesIn(boxAround({ x: 0, z: 0 })).map((one) => one.rank);

    expect([...ranks].sort((a, b) => b - a)).toEqual(ranks);
  });

  it("leaves nothing out when there is room for everything", () => {
    const box = boxAround(placeOf(37.4, 128.6));
    const all = placesIn(box, KOREA_PLACES, Infinity);

    expect(placesIn(box).length).toBe(Math.min(all.length, MOST_NAMES));
  });
});

describe("a line that only grazes the box", () => {
  it("is not drawn as a line from a point to itself", () => {
    // Along the far edge and away: the clip is the one touching point.
    const grazing = [0, 5, 0.1, 9];

    expect(clipCoast(grazing, { minX: -5, maxX: 5, minZ: -5, maxZ: 5 })).toEqual([]);
  });
});
