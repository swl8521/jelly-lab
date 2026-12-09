import { describe, expect, it } from "vitest";
import { chargeSeed, readConquestBook, readCollectedItems, randomRoomReward, roomSiteCount,
  SEED_REWARDS, seedSites } from "./awakening";
import { spherePartition } from "./partition";
import { bandCount, columnCount, sphereCellOf } from "./sphereCells";
import { MOON_SPHERE_RADIUS, towards } from "../world/moon";
import { mineralAt, readMineralInventory } from "./lunarMinerals";

export function allRoomKeys(): string[] {
  return Array.from({ length: bandCount() }, (_, band) =>
    Array.from({ length: columnCount(band) }, (_, column) => `${band}:${column}`)).flat();
}

function distance(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * MOON_SPHERE_RADIUS;
}

describe("room capture", () => {
  it("needs three seconds and rejects connection gaps", () => {
    let charge = 0;
    for (let i = 0; i < 30; i++) charge = chargeSeed(charge, true, 0.1);
    expect(charge).toBeCloseTo(1);
    expect(chargeSeed(1, false, 0.1)).toBe(1);
    expect(chargeSeed(0.5, true, 5)).toBe(0.5);
    expect(chargeSeed(0.5, false, 0.2)).toBeCloseTo(0.4);
  });
  it("draws from the whole expandable catalog without capture-order input", () => {
    const ids = SEED_REWARDS.map((_, index) => randomRoomReward(() => (index + 0.5) / SEED_REWARDS.length).id);
    expect(new Set(ids).size).toBe(SEED_REWARDS.length);
    expect(randomRoomReward(() => 1)).toBe(SEED_REWARDS.at(-1));
  });
  it("gives every room a stable count between one and four", () => {
    const counts = [0, 0, 0, 0];
    const keys = allRoomKeys();
    expect(keys).toHaveLength(1478);
    for (const key of keys) {
      const count = roomSiteCount(key);
      expect(count).toBeGreaterThanOrEqual(1);
      expect(count).toBeLessThanOrEqual(4);
      expect(roomSiteCount(key)).toBe(count);
      counts[count - 1]++;
      const anchor = spherePartition().centreOf(key);
      expect(seedSites({ x: anchor.x, y: anchor.y ?? 0, z: anchor.z })).toHaveLength(count);
    }
    expect(counts.every((count) => count > 0)).toBe(true);
    console.info("방별 점령지 개수 분포(1~4개):", counts.join(", "));
  });
  it("fits four non-overlapping circles in every room, including the polar caps", () => {
    const partition = spherePartition();
    let minimumSpacing = Infinity;
    let minimumBoundary = Infinity;
    for (const key of allRoomKeys()) {
      const anchor = partition.centreOf(key);
      const sites = seedSites({ x: anchor.x, y: anchor.y ?? 0, z: anchor.z }, 4);
      const cell = sphereCellOf(key);
      for (const [index, site] of sites.entries()) {
        expect(partition.keyOf(site)).toBe(key);
        for (const other of sites.slice(index + 1)) minimumSpacing = Math.min(minimumSpacing, distance(site, other));
        for (let step = 0; step <= 80; step++) {
          const lat = cell.minLat + (cell.maxLat - cell.minLat) * step / 80;
          const lon = cell.minLon + (cell.maxLon - cell.minLon) * step / 80;
          for (const boundary of [towards(lat, cell.minLon), towards(lat, cell.maxLon),
            towards(cell.minLat, lon), towards(cell.maxLat, lon)]) {
            minimumBoundary = Math.min(minimumBoundary, distance(site, boundary));
          }
        }
      }
    }
    expect(minimumSpacing).toBeGreaterThan(3);
    expect(minimumBoundary).toBeGreaterThan(1.5);
    console.info(`전체 방 4개 배치: 최소 중심 간격 ${minimumSpacing.toFixed(3)}, 경계 여유 ${minimumBoundary.toFixed(3)}`);
  });
});

describe("saved room progress", () => {
  it("restores separate rooms and a reward already drawn", () => {
    const key = allRoomKeys()[0];
    const rooms = { [key]: { awake: Array(roomSiteCount(key)).fill(true), rewardId: "flower" } };
    const restored = readConquestBook(JSON.stringify({ rooms, wearing: false, equipped: "flower" }));
    expect(restored).toMatchObject({ rooms, wearing: false, equipped: "flower" });
    expect(Object.values(restored.inventory).reduce((sum, count) => sum + count, 0)).toBe(roomSiteCount(key));
    expect(restored.inventory[mineralAt(key, 0).id]).toBeGreaterThan(0);
  });
  it("ignores corrupt records, impossible counts, and incomplete rooms with rewards", () => {
    expect(readConquestBook("broken").rooms).toEqual({});
    const key = allRoomKeys()[0];
    const rooms = { [key]: { awake: Array(roomSiteCount(key)).fill(false), rewardId: "flower" },
      "900:900": { awake: [true], rewardId: "sprout" } };
    expect(readConquestBook(JSON.stringify({ rooms })).rooms).toEqual({});
  });
  it("preserves earlier collected decorations without keeping order-based rewards", () => {
    expect(readCollectedItems('["123","132","321","sprout","unknown"]'))
      .toEqual(["sprout", "flower", "mushroom"]);
  });
  it("keeps inventory counts independent of reset room progress and rejects invalid counts", () => {
    expect(readConquestBook(JSON.stringify({ rooms: {}, inventory: { olivine: 7 }, wearing: true })).inventory)
      .toEqual({ rock: 7 });
    expect(readMineralInventory({ olivine: -1, pyroxene: 0.5, plagioclase: "3", ilmenite: 2, unknown: 50 }))
      .toEqual({ rock: 2 });
    expect(readMineralInventory({ rock: 1, plagioclase: 2, pyroxene: 3, olivine: 4, ilmenite: 5 }))
      .toEqual({ rock: 15 });
  });
});
