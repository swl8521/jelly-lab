import { describe, expect, it } from "vitest";
import { eventAt, eventKindOf, remainingText, EVENT_SIZE, EVENT_SPREAD } from "./miningEvents";
import { eventRockId } from "./miningEvents";
import { ROCK_KINDS } from "./rockCatalog";
import { harvestMany, readMiningSave, siteGap, specimenFound } from "./mining";
import { towards } from "../world/moon";

describe("rare pile events", () => {
  it("builds the same pile from a seed every time, anywhere on the Moon", () => {
    const first = eventAt(12345);
    expect(eventAt(12345)).toEqual(first);
    expect(first.sites).toHaveLength(EVENT_SIZE);
    expect(first.lat).toBeGreaterThanOrEqual(-90);
    expect(first.lat).toBeLessThanOrEqual(90);
    expect(first.lon).toBeGreaterThanOrEqual(-180);
    expect(first.lon).toBeLessThanOrEqual(180);
    const centre = towards(first.lat, first.lon);
    for (const site of first.sites) {
      // The kind, and no grade: a pile is rare throughout, and the server is
      // the only side that says so (`server/judge.mjs`).
      expect(ROCK_KINDS.map(kind => kind.id)).toContain(site.kind);
      expect(siteGap(site.direction, centre)).toBeLessThanOrEqual(EVENT_SPREAD + 1e-6);
    }
    // Different seeds land somewhere else.
    const elsewhere = [1, 2, 3, 4].map(seed => `${eventAt(seed).lat}/${eventAt(seed).lon}`);
    expect(new Set(elsewhere).size).toBe(4);
  });

  it("keeps a pile rock's kind after a reload, and takes its grade from the answer", () => {
    const pile = eventAt(777);
    expect(eventKindOf(pile.sites[0].id)).toBe(pile.sites[0].kind);
    expect(eventKindOf(eventRockId(777, EVENT_SIZE))).toBeUndefined();
    expect(eventKindOf("17:0/3")).toBeUndefined();
    const dug = harvestMany(readMiningSave(null), pile.sites.map(site => site.id));
    // The grade in the row comes back from the lab; the kind is read here.
    for (const site of pile.sites) {
      expect(specimenFound({ id: site.id, grade: "rare" })).toBe(`${site.kind}:rare`);
    }
    expect(harvestMany(dug, [pile.sites[0].id])).toBe(dug);
    expect(readMiningSave(JSON.stringify(dug))).toEqual(dug);
  });

  it("counts a pile's time down to the second, and never past zero", () => {
    expect(remainingText(10_000, 0)).toBe("0:10");
    expect(remainingText(605_000, 5_000)).toBe("10:00");
    expect(remainingText(1_000, 5_000)).toBe("0:00");
  });
});
