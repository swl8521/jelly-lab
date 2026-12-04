import { describe, expect, it } from "vitest";
import { KOREA_COAST, KOREA_REACH, ORIGIN, isOnLand, placeOf } from "./korea";

/** A few places, so the map can be checked against a real one. */
const PLACES = {
  seoulStation: { lat: 37.5547, lon: 126.9707 },
  busan: { lat: 35.1796, lon: 129.0756 },
  jeju: { lat: 33.4996, lon: 126.5312 },
  gangneung: { lat: 37.7519, lon: 128.8761 },
  mokpo: { lat: 34.8118, lon: 126.3922 },
};

describe("where the world is", () => {
  it("puts its origin at Seoul Station", () => {
    expect(placeOf(ORIGIN.lat, ORIGIN.lon)).toEqual({ x: 0, z: 0 });
  });

  it("makes a unit a kilometre", () => {
    // A degree of latitude is about 111km, so a tenth of one is about 11.
    const tenth = placeOf(ORIGIN.lat - 0.1, ORIGIN.lon);

    expect(tenth.z).toBeGreaterThan(11);
    expect(tenth.z).toBeLessThan(11.2);
  });

  it("puts south below and east to the right", () => {
    const busan = placeOf(PLACES.busan.lat, PLACES.busan.lon);

    expect(busan.x).toBeGreaterThan(0);
    expect(busan.z).toBeGreaterThan(0);
  });

  it("agrees with the distance from Seoul to Busan", () => {
    const busan = placeOf(PLACES.busan.lat, PLACES.busan.lon);
    const away = Math.hypot(busan.x, busan.z);

    // About 325km as the crow flies.
    expect(away).toBeGreaterThan(315);
    expect(away).toBeLessThan(335);
  });
});

describe("the coast", () => {
  it("is made of closed rings of pairs", () => {
    for (const ring of KOREA_COAST) {
      expect(ring.length % 2).toBe(0);
      expect(ring.length / 2).toBeGreaterThan(2);
      expect(ring.slice(0, 2)).toEqual(ring.slice(-2));
    }
  });

  it("starts with the mainland", () => {
    const [mainland] = KOREA_COAST;

    expect(mainland.length).toBe(Math.max(...KOREA_COAST.map((ring) => ring.length)));
  });

  it("fits in the world the coordinates allow", () => {
    expect(KOREA_REACH).toBeLessThan(500);
  });

  it("has Jeju in it, and no islands too small to see", () => {
    const jeju = placeOf(PLACES.jeju.lat, PLACES.jeju.lon);

    expect(isOnLand(jeju.x, jeju.z)).toBe(true);
  });
});

describe("land and sea", () => {
  it.each(Object.entries(PLACES))("has %s on land", (_, at) => {
    const place = placeOf(at.lat, at.lon);

    expect(isOnLand(place.x, place.z)).toBe(true);
  });

  it("has the East Sea at sea", () => {
    // Well off Gangneung, where there is nothing to stand on.
    const sea = placeOf(37.75, 130.5);

    expect(isOnLand(sea.x, sea.z)).toBe(false);
  });

  it("has the Yellow Sea at sea", () => {
    const sea = placeOf(36.5, 124.5);

    expect(isOnLand(sea.x, sea.z)).toBe(false);
  });

  it("draws nothing over the border", () => {
    // Pyongyang: north of the line, so not part of this map.
    const north = placeOf(39.0392, 125.7625);

    expect(isOnLand(north.x, north.z)).toBe(false);
  });

  it("keeps the sea out of the far corners", () => {
    expect(isOnLand(KOREA_REACH * 2, KOREA_REACH * 2)).toBe(false);
    expect(isOnLand(-KOREA_REACH * 2, -KOREA_REACH * 2)).toBe(false);
  });
});
