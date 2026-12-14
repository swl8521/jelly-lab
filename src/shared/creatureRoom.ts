import type { Creature } from "./creatures";

/**
 * Keeping a page in step with the Moon's creatures.
 *
 * Asking rather than being told, on purpose: a creature's state is four
 * timestamps, and between one visit and the next there is nothing to push.
 * The page works out every position itself, so a round of thirty seconds is
 * not a stale world - it is a world whose births and deaths arrive within
 * half a minute, which is the whole of what changes.
 *
 * What the page cannot work out is the time. A browser's clock can be minutes
 * out, and two that disagree would draw the same creature in two places. So
 * every reply carries the server's own clock and the gap is kept here; every
 * position is worked out from `now()` below and never from `Date.now()`.
 */
export const CREATURE_URL = "/api/shared/creatures";
/** How often the page asks what has changed. */
export const CREATURE_POLL_MS = 30_000;
/** How soon it asks again after a miss: a deploy or a red light is seconds. */
export const CREATURE_RETRY_MS = 5_000;

export interface CreatureReply {
  clock: number;
  now: number;
  whole: boolean;
  creatures: Creature[];
  gone: string[];
}

export interface CreatureState {
  clock: number;
  /** Alive, oldest first, so a list does not shuffle as replies arrive. */
  creatures: readonly Creature[];
}

export const NO_CREATURES: CreatureState = { clock: 0, creatures: [] };

const NUMBERS = [
  "level", "seed", "speed", "spawnLat", "spawnLon", "spawnedAt",
  "firstSeen", "lastSeen", "totalRequests", "effectiveVisits", "revision",
] as const;

/** One creature, or null if the server sent something that is not one. */
export function readCreature(value: unknown): Creature | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.botType !== "string") return null;
  for (const field of NUMBERS) if (!Number.isFinite(row[field])) return null;
  return {
    id: row.id,
    botType: row.botType,
    verified: row.verified === true,
    claimed: row.claimed === true,
    level: Number(row.level),
    seed: Number(row.seed),
    speed: Number(row.speed),
    spawnLat: Number(row.spawnLat),
    spawnLon: Number(row.spawnLon),
    spawnedAt: Number(row.spawnedAt),
    firstSeen: Number(row.firstSeen),
    lastSeen: Number(row.lastSeen),
    totalRequests: Number(row.totalRequests),
    effectiveVisits: Number(row.effectiveVisits),
    // Not in NUMBERS: a server from before this sends none, and a row
    // without it is still a row. `travelled` says what that means.
    ...(Number.isFinite(row.motion) ? { motion: Number(row.motion) } : {}),
    revision: Number(row.revision),
  };
}

/** A reply only if it is one: anything else leaves the page as it was. */
export function readCreatureReply(value: unknown): CreatureReply | null {
  if (!value || typeof value !== "object") return null;
  const reply = value as Record<string, unknown>;
  if (!Number.isSafeInteger(reply.clock) || !Number.isFinite(reply.now)) return null;
  if (!Array.isArray(reply.creatures) || !Array.isArray(reply.gone)) return null;
  return {
    clock: Number(reply.clock),
    now: Number(reply.now),
    whole: reply.whole === true,
    creatures: reply.creatures.map(readCreature).filter((one): one is Creature => one !== null),
    gone: reply.gone.filter((id): id is string => typeof id === "string"),
  };
}

/**
 * What the page knows after a reply.
 *
 * A whole reply replaces the Moon; a partial one is a patch - the creatures
 * in it are new or have changed, the ones it names as gone have left, and
 * everything it does not mention stands exactly as it was.
 */
export function applyCreatures(state: CreatureState, reply: CreatureReply): CreatureState {
  const held = new Map(reply.whole ? [] : state.creatures.map(one => [one.id, one]));
  for (const one of reply.creatures) held.set(one.id, one);
  for (const id of reply.gone) held.delete(id);
  return {
    clock: reply.clock,
    creatures: [...held.values()].sort((a, b) => a.spawnedAt - b.spawnedAt || a.id.localeCompare(b.id)),
  };
}

export class CreatureRoom {
  private state: CreatureState = NO_CREATURES;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private missed = false;
  /** The server's clock less this browser's, in milliseconds. */
  private skew = 0;
  private heard = false;
  private changed: (state: CreatureState) => void;
  private clock: () => number;

  constructor(changed: (state: CreatureState) => void, clock: () => number = Date.now) {
    this.changed = changed;
    this.clock = clock;
  }

  get known(): CreatureState { return this.state; }
  /** Whether the room has ever answered: until it has, there is no Moon to draw. */
  get online(): boolean { return this.heard; }
  /** The server's time, as near as this page can tell. */
  now(): number { return this.clock() + this.skew; }

  start() { void this.poll(); }

  stop() {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Asks for everything again: what a page does when it has been away. */
  refresh() {
    this.state = NO_CREATURES;
    void this.poll();
  }

  private async poll() {
    if (this.stopped) return;
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    try {
      const response = await fetch(`${CREATURE_URL}?since=${this.state.clock}`, {
        headers: { accept: "application/json" },
      });
      // A build with no register answers 404, and there is nothing to ask again.
      if (response.status === 404) { this.stop(); return; }
      const reply = response.ok ? readCreatureReply(await response.json()) : null;
      if (!reply) throw new Error("no reply");
      this.skew = reply.now - this.clock();
      this.state = applyCreatures(this.state, reply);
      this.heard = true;
      this.missed = false;
      this.changed(this.state);
    } catch {
      this.missed = true;
    }
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.poll(), this.missed ? CREATURE_RETRY_MS : CREATURE_POLL_MS);
  }
}
