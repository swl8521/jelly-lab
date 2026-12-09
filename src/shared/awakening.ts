import { spherePartition } from "./partition";
import { sphereCellOf } from "./sphereCells";
import { towards } from "../world/moon";
import { mineralAt, readMineralInventory, type MineralInventory } from "./lunarMinerals";

export const SEED_REST_RADIUS = 0.65;
export const MAX_ROOM_SITES = 4;
export const SEED_CHAPTER_KEY = "jelly-lab.seed-rooms.v3";
export const SEED_ITEMS_KEY = "jelly-lab.seed-items.v2";

export function chargeSeed(charge: number, nearby: boolean, elapsed: number): number {
  if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed > 0.5) return charge;
  if (charge >= 1) return 1;
  return Math.max(0, Math.min(1, charge + elapsed * (nearby ? 1 / 3 : -1 / 2)));
}

/** Stable room-based randomness: revisiting never changes a room's target count. */
export function roomSiteCount(key: string): number {
  let hash = 2166136261;
  for (const letter of `seed-room-v3:${key}`) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  hash ^= hash >>> 16;
  return 1 + ((hash >>> 0) % MAX_ROOM_SITES);
}

/** Add another catalog entry to include it in future random unlock rewards. */
export const SEED_REWARDS = [
  { id: "sprout", name: "새싹 왕관", kind: "sprout", color: 0x8de0a4 },
  { id: "flower", name: "달꽃 왕관", kind: "flower", color: 0xf5b0d0 },
  { id: "crystal", name: "수정 왕관", kind: "crystal", color: 0x9bdaf7 },
  { id: "stars", name: "별빛 고리", kind: "stars", color: 0xffdb87 },
  { id: "crescent", name: "초승달 장식", kind: "crescent", color: 0xc9b6ff },
  { id: "mushroom", name: "버섯 모자", kind: "mushroom", color: 0xf2a18e },
] as const;
export type SeedReward = (typeof SEED_REWARDS)[number];

export function randomRoomReward(random: () => number = Math.random): SeedReward {
  const sample = random();
  const slot = Number.isFinite(sample) ? Math.max(0, Math.min(SEED_REWARDS.length - 1,
    Math.floor(sample * SEED_REWARDS.length))) : 0;
  return SEED_REWARDS[slot];
}

/** Four separated positions inside the room, also used by the all-room layout audit. */
export function seedSites(anchor: { x: number; y: number; z: number }, count?: number) {
  const key = spherePartition().keyOf(anchor);
  const cell = sphereCellOf(key);
  const spots = [[0.28, 0.3], [0.72, 0.3], [0.28, 0.7], [0.72, 0.7]];
  return spots.slice(0, count ?? roomSiteCount(key)).map(([east, north]) => towards(
    cell.minLat + (cell.maxLat - cell.minLat) * north,
    cell.minLon + (cell.maxLon - cell.minLon) * east,
  ));
}

export interface RoomProgress {
  awake: boolean[];
  rewardId: string | null;
  returnCode?: string;
  epoch?: string;
}
export interface ConquestBook {
  rooms: Record<string, RoomProgress>;
  wearing: boolean;
  equipped: string | null;
  inventory: MineralInventory;
}

export function readConquestBook(value: string | null): ConquestBook {
  const result: ConquestBook = { rooms: {}, wearing: true, equipped: null, inventory: {} };
  try {
    const saved = JSON.parse(value ?? "null");
    if (!saved || typeof saved !== "object") return result;
    result.wearing = saved.wearing !== false;
    result.inventory = readMineralInventory(saved.inventory);
    if (SEED_REWARDS.some((reward) => reward.id === saved.equipped)) result.equipped = saved.equipped;
    if (!saved.rooms || typeof saved.rooms !== "object") return result;
    for (const [key, raw] of Object.entries(saved.rooms).slice(0, 1478)) {
      try { sphereCellOf(key); } catch { continue; }
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      if (!Array.isArray(row.awake) || row.awake.length !== roomSiteCount(key)
        || !row.awake.every((awake) => typeof awake === "boolean")) continue;
      const complete = row.awake.every(Boolean);
      const rewardId = typeof row.rewardId === "string" && SEED_REWARDS.some((r) => r.id === row.rewardId)
        ? row.rewardId : null;
      if (complete !== (rewardId !== null)) continue;
      result.rooms[key] = { awake: row.awake, rewardId,
        ...(typeof row.returnCode === "string" && /^[A-Z0-9]{5}$/.test(row.returnCode) ? { returnCode: row.returnCode } : {}),
        ...(typeof row.epoch === "string" ? { epoch: row.epoch } : {}) };
    }
    // Older room saves already know which specimens were investigated.
    if (saved.inventory === undefined) {
      for (const [key, room] of Object.entries(result.rooms)) room.awake.forEach((awake, index) => {
        if (!awake) return;
        const id = mineralAt(key, index).id;
        result.inventory[id] = (result.inventory[id] ?? 0) + 1;
      });
    }
  } catch { /* A broken save is an empty book, not a broken page. */ }
  return result;
}

/** Preserve the collection from the earlier order-based prototype. */
export function readCollectedItems(value: string | null): string[] {
  try {
    const saved: unknown = JSON.parse(value ?? "[]");
    if (!Array.isArray(saved)) return [];
    const legacy = ["123", "132", "213", "231", "312", "321"];
    return SEED_REWARDS.filter((r, index) => saved.includes(r.id) || saved.includes(legacy[index])).map((r) => r.id);
  } catch { return []; }
}
