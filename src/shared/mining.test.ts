import { describe, expect, it } from "vitest";
import { buyHold, harvest, HOLD_COST, readMiningSave, rockSites } from "./mining";
import { bandCount, columnCount } from "./sphereCells";
import { spherePartition } from "./partition";

describe("mining progression", () => {
  it("collects once per persistent rock and retains depletion after reload", () => {
    const first = harvest(readMiningSave(null), "17:0/3");
    expect(first.rocks).toBe(1);
    expect(harvest(first, "17:0/3")).toBe(first);
    const restored = readMiningSave(JSON.stringify(first));
    expect(harvest(restored, "17:0/3")).toBe(restored);
  });

  it("spends the upgrade cost once, leaving lifetime collection unchanged", () => {
    let save = readMiningSave(null);
    expect(buyHold(save)).toBe(save);
    for (let i = 0; i < HOLD_COST; i++) save = harvest(save, `rock/${i}`);
    const upgraded = buyHold(save);
    expect(upgraded).toMatchObject({ rocks: 0, lifetime: HOLD_COST, hold: true });
    expect(buyHold(upgraded)).toBe(upgraded);
    expect(readMiningSave(JSON.stringify(upgraded))).toEqual(upgraded);
  });

  it("migrates existing inventory once and safely handles malformed storage", () => {
    const legacy = JSON.stringify({ rooms: {}, inventory: { olivine: 10, pyroxene: 20 } });
    expect(readMiningSave(null, legacy)).toMatchObject({ rocks: 30, lifetime: 30 });
    const spent = buyHold(readMiningSave(null, legacy));
    expect(readMiningSave(JSON.stringify(spent), legacy).rocks).toBe(5);
    expect(readMiningSave("null")).toEqual(readMiningSave(null));
    expect(readMiningSave('{"rocks":-1}')).toEqual(readMiningSave(null));
  });
});

it("places over a hundred stable rocks inside every cell, including poles and seam", () => {
  const partition = spherePartition();
  for (let band = 0; band < bandCount(); band++) {
    for (let column = 0; column < columnCount(band); column++) {
      const key = `${band}:${column}`;
      const sites = rockSites(key);
      expect(sites.length).toBeGreaterThanOrEqual(110);
      expect(sites.length).toBeLessThanOrEqual(180);
      expect(new Set(sites.map(site => site.id)).size).toBe(sites.length);
      for (const site of sites) expect(partition.keyOf(site.direction)).toBe(key);
    }
  }
  expect(rockSites("17:0")).toEqual(rockSites("17:0"));
  expect(rockSites("17:0")).not.toEqual(rockSites("17:1"));
});
