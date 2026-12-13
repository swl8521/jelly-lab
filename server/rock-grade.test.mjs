import { expect, it } from "vitest";
import { gradeOf, isPrized, eventSeedOf, worthOf, SCORE_VALUE, PRIZED_BELOW } from "./rockGrade.mjs";
import { rockSites } from "../src/shared/mining";
import { rarityAt } from "../src/shared/rockCatalog";
import { SCORE_VALUE as PAGE_SCORE, PRIZE_ROCKS } from "../src/shared/mining";

it("agrees with the page about which rocks the room shares", () => {
  let prized = 0;
  for (const key of ["0:0", "17:0", "17:67", "33:0", "9:12"]) {
    for (const site of rockSites(key)) {
      const shared = site.specimen.rarity !== "common";
      expect(isPrized(site.id)).toBe(shared);
      // The grade itself has to match too: it is what decides how long the
      // room holds a claim on the rock.
      expect(gradeOf(site.id)).toBe(site.specimen.rarity);
      if (shared) prized++;
    }
  }
  expect(prized).toBeGreaterThan(20);
  // The threshold is the page's own common boundary.
  expect(rarityAt(PRIZED_BELOW - 1e-9)).not.toBe("common");
  expect(rarityAt(PRIZED_BELOW)).toBe("common");
});

it("counts every rock of an event pile, and nothing it cannot read", () => {
  expect(isPrized("e:12345/7")).toBe(true);
  expect(gradeOf("e:12345/7")).toBe("rare");
  expect(eventSeedOf("e:12345/7")).toBe(12345);
  expect(eventSeedOf("17:0/3")).toBe(null);
  for (const nonsense of ["", "rock", "17:0", "e:x/1", null, 7, "1:1/" + "9".repeat(40)]) {
    expect(isPrized(nonsense)).toBe(false);
    expect(gradeOf(nonsense)).toBe("common");
  }
});

it("scores a claim the way the page says it will", () => {
  expect(SCORE_VALUE).toEqual(PAGE_SCORE);
  // The board and what the player is paid are different tables on purpose: a
  // legendary rock is a hundred points to its country and 400 rocks to the
  // player who took it.
  expect(SCORE_VALUE.legendary).toBe(100);
  expect(PRIZE_ROCKS.legendary).toBe(400);
  const sites = rockSites("17:0");
  const rare = sites.find(site => site.specimen.rarity === "rare").id;
  const hero = sites.find(site => site.specimen.rarity === "hero")?.id
    ?? rockSites("33:0").find(site => site.specimen.rarity === "hero").id;
  const plain = sites.find(site => site.specimen.rarity === "common").id;
  expect(worthOf([rare, hero, plain])).toBe(SCORE_VALUE.rare + SCORE_VALUE.hero);
  // A pile rock is rare throughout, and nonsense is worth nothing.
  expect(worthOf(["e:12345/7"])).toBe(SCORE_VALUE.rare);
  expect(worthOf(["rock", null, 7])).toBe(0);
  expect(worthOf("rare")).toBe(0);
});
