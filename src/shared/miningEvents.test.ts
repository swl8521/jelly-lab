import { describe, expect, it } from "vitest";
import { eventAt, eventRockId, eventSpecimenOf, remainingText, EVENT_SIZE, EVENT_SPREAD } from "./miningEvents";
import { collectAnalyses, harvestMany, readMiningSave, siteGap, PRIZE_ROCKS } from "./mining";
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
      expect(site.specimen.rarity).toBe("rare");
      expect(siteGap(site.direction, centre)).toBeLessThanOrEqual(EVENT_SPREAD + 1e-6);
    }
    // Different seeds land somewhere else.
    const elsewhere = [1, 2, 3, 4].map(seed => `${eventAt(seed).lat}/${eventAt(seed).lon}`);
    expect(new Set(elsewhere).size).toBe(4);
  });

  it("keeps the grade of an event rock after a reload, and pays when the lab says", () => {
    const pile = eventAt(777);
    expect(eventSpecimenOf(pile.sites[0].id)).toEqual(pile.sites[0].specimen);
    expect(eventSpecimenOf(eventRockId(777, EVENT_SIZE))).toBeUndefined();
    expect(eventSpecimenOf("17:0/3")).toBeUndefined();
    const dug = harvestMany(readMiningSave(null), pile.sites.map(site => site.id));
    // A pile is rare throughout, which the server knows from the ids.
    const save = collectAnalyses(dug, pile.sites.map(site => ({ id: site.id, grade: "rare" as const })));
    expect(save.rocks).toBe(EVENT_SIZE * PRIZE_ROCKS.rare);
    expect(save.lifetime).toBe(EVENT_SIZE * PRIZE_ROCKS.rare);
    expect(harvestMany(save, [pile.sites[0].id])).toBe(save);
    expect(readMiningSave(JSON.stringify(save))).toEqual(save);
  });

  it("counts a pile's time down to the second, and never past zero", () => {
    expect(remainingText(10_000, 0)).toBe("0:10");
    expect(remainingText(605_000, 5_000)).toBe("10:00");
    expect(remainingText(1_000, 5_000)).toBe("0:00");
  });
});
