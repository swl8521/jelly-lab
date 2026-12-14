import { expect, it } from "vitest";
import { isRockId, kindOf, regionOf, ROCK_KINDS } from "./rockGrade.mjs";
import { rockSites } from "../src/shared/mining";
import { kindAt, ROCK_KINDS as PAGE_KINDS } from "../src/shared/rockCatalog";
import { regionOf as pageRegionOf } from "../src/shared/miningRegions";
import { columnCount } from "../src/shared/sphereCells";

/** Rocks from a band, as one sample. */
function sample() {
  const rocks = [];
  for (let column = 0; column < columnCount(17); column++) rocks.push(...rockSites(`17:${column}`));
  return rocks;
}

it("reads a rock's kind exactly as the page does", () => {
  // The kind is a name, not a prize, so both sides still work it out from the
  // id - and the order of the four is the data. What a rock is *worth* is in
  // `server/judge.test.mjs`, behind a key this side of the line never sees.
  expect(ROCK_KINDS).toEqual(PAGE_KINDS.map(kind => kind.id));
  for (let column = 0; column < columnCount(17); column++) {
    const key = `17:${column}`;
    rockSites(key).forEach((site, index) => {
      expect(kindOf(site.id)).toBe(site.kind);
      expect(kindOf(site.id)).toBe(kindAt(key, index));
    });
  }
});

it("reads which region a rock came from", () => {
  for (const site of sample().slice(0, 50)) {
    expect(regionOf(site.id)).toBe(pageRegionOf(site.id));
  }
  expect(regionOf("17:3/12")).toBe("17:3");
});

it("knows an id the Moon could have made from one it could not", () => {
  expect(isRockId("17:0/3")).toBe(true);
  // A rock from one of the rare piles is not an id the Moon makes any more.
  for (const nonsense of ["", "rock", "17:0", "e:12345/7", "e:x/1", null, 7, `1:1/${"9".repeat(40)}`]) {
    expect(isRockId(nonsense)).toBe(false);
    expect(kindOf(nonsense)).toBe(null);
  }
});
