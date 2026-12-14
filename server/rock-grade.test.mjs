import { expect, it } from "vitest";
import { eventEndsAt, eventSeedAt, eventSeedOf, isRockId, kindOf, regionOf, ROCK_KINDS,
  EVENT_INTERVAL_MS } from "./rockGrade.mjs";
import { rockSites } from "../src/shared/mining";
import { kindAt, ROCK_KINDS as PAGE_KINDS } from "../src/shared/rockCatalog";
import { regionOf as pageRegionOf } from "../src/shared/miningRegions";
import { eventAt, pileAt, pileSeedAt, EVENT_INTERVAL_MS as PAGE_INTERVAL } from "../src/shared/miningEvents";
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
  // A pile's rocks are rolled from the pile, and the page agrees there too.
  for (const site of eventAt(4242).sites) expect(kindOf(site.id)).toBe(site.kind);
});

it("reads which region a rock came from, and gives a pile none", () => {
  for (const site of sample().slice(0, 50)) {
    expect(regionOf(site.id)).toBe(pageRegionOf(site.id));
  }
  expect(regionOf("17:3/12")).toBe("17:3");
  expect(regionOf("e:12345/7")).toBe(null);
  expect(pageRegionOf("e:12345/7")).toBe(null);
});

it("knows an id the Moon could have made from one it could not", () => {
  expect(isRockId("17:0/3")).toBe(true);
  expect(isRockId("e:12345/7")).toBe(true);
  expect(eventSeedOf("e:12345/7")).toBe(12345);
  expect(eventSeedOf("17:0/3")).toBe(null);
  for (const nonsense of ["", "rock", "17:0", "e:x/1", null, 7, `1:1/${"9".repeat(40)}`]) {
    expect(isRockId(nonsense)).toBe(false);
    expect(kindOf(nonsense)).toBe(null);
  }
});

it("drops a pile on the same half hour the page does", () => {
  // Nobody is told where a pile is: both sides read the seed out of the clock,
  // so the same half hour has to mean the same pile on both of them.
  expect(EVENT_INTERVAL_MS).toBe(PAGE_INTERVAL);
  for (const at of [0, 1_700_000_000_000, 1_700_000_000_000 + EVENT_INTERVAL_MS - 1]) {
    expect(eventSeedAt(at)).toBe(pileSeedAt(at));
    expect(eventEndsAt(eventSeedAt(at))).toBe(pileAt(at).endsAt);
  }
  // The rocks of the pile the page builds are rocks the server will take.
  const now = 1_700_000_000_000;
  for (const site of pileAt(now).sites) expect(eventSeedOf(site.id)).toBe(eventSeedAt(now));
});
