import { HAPPENINGS, KEPT_EVENTS, type Creature, type CreatureEvent, type CreatureTotals, type Happening, type Leg } from "./creatures";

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
/**
 * How far around the page's own place it asks about, in units.
 *
 * Nothing leaves the Moon any more and nothing expires, so the register grows
 * without end and "all of them" stops being an answer (로드맵 A절 6-나). A
 * page asks about the ground it is standing on - twice as far as it can see -
 * and is told the totals for the board separately.
 */
export const CREATURE_WITHIN = 200;

export interface CreatureReply {
  clock: number;
  now: number;
  whole: boolean;
  creatures: Creature[];
  gone: string[];
  /** What happened that the page has not been told about yet. */
  events: CreatureEvent[];
  /**
   * Whether `events` is the whole history or only what is new.
   *
   * **Not the same question as `whole`.** The creatures are sent whole every
   * time a page says where it is looking, because what is not near must be
   * let go of; the history is still only what the page has not seen, and
   * throwing the rest of it away on every reply would empty the board.
   */
  wholeEvents: boolean;
  /** Totals by kind, sent whole every time because they are a few numbers. */
  past: CreatureTotals[];
  /** How many are alive in all, however few of them are near. */
  alive: number;
  /** What is alive by kind, which a list of only the near ones cannot say. */
  kinds: CreatureKinds[];
}

/** One kind's share of the whole Moon, as the server counts it. */
export interface CreatureKinds {
  botType: string;
  alive: number;
  requests: number;
}

export interface CreatureState {
  clock: number;
  /**
   * The ones near enough to be drawn, oldest first, so a list does not
   * shuffle as replies arrive. **Not all of them**: `alive` says how many
   * there are, and what is not here is not near rather than gone.
   */
  creatures: readonly Creature[];
  /** What has happened, newest first, as far back as the server remembers. */
  events: readonly CreatureEvent[];
  past: readonly CreatureTotals[];
  alive: number;
  kinds: readonly CreatureKinds[];
}

export const NO_CREATURES: CreatureState = {
  clock: 0, creatures: [], events: [], past: [], alive: 0, kinds: [],
};

const NUMBERS = [
  "level", "seed", "speed", "spawnLat", "spawnLon", "spawnedAt",
  "firstSeen", "lastSeen", "totalRequests", "effectiveVisits", "revision",
] as const;

/** One leg, or null if the server sent something that is not one. */
export function readLeg(value: unknown): Leg | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  for (const field of ["fromLat", "fromLon", "toLat", "toLon", "startedAt", "arriveAt"]) {
    if (!Number.isFinite(row[field])) return null;
  }
  return {
    fromLat: Number(row.fromLat),
    fromLon: Number(row.fromLon),
    toLat: Number(row.toLat),
    toLon: Number(row.toLon),
    startedAt: Number(row.startedAt),
    arriveAt: Number(row.arriveAt),
    stone: Number.isSafeInteger(row.stone) && Number(row.stone) > 0 ? Number(row.stone) : null,
  };
}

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
    // Not in NUMBERS: a server from before the legs sends neither, and a row
    // without them is still a row - it stands where it was born.
    ...(Number.isFinite(row.motion) ? { motion: Number(row.motion) } : {}),
    leg: readLeg(row.leg),
    next: readLeg(row.next),
    // Neither is in NUMBERS for the same reason: an older server sends no
    // stones at all, and a creature that has taken none is still a creature.
    stones: Number.isFinite(row.stones) ? Math.max(0, Math.floor(Number(row.stones))) : 0,
    recent: Array.isArray(row.recent)
      ? row.recent.filter(n => Number.isSafeInteger(n) && Number(n) > 0).map(Number)
      : [],
    revision: Number(row.revision),
  };
}

/** One event, or null. A kind this page does not know is not an event. */
export function readEvent(value: unknown): CreatureEvent | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.botType !== "string") return null;
  if (!(HAPPENINGS as readonly unknown[]).includes(row.what)) return null;
  if (!Number.isFinite(row.at) || !Number.isFinite(row.clock)) return null;
  return {
    id: row.id,
    botType: row.botType,
    what: row.what as Happening,
    level: Math.max(0, Math.floor(Number(row.level) || 0)),
    at: Number(row.at),
    clock: Number(row.clock),
    ...(Number.isSafeInteger(row.stone) && Number(row.stone) > 0
      ? { stone: Number(row.stone) }
      : {}),
  };
}

/** One kind's totals, or null. */
export function readTotals(value: unknown): CreatureTotals | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.botType !== "string") return null;
  if (!Number.isFinite(row.creatures) || !Number.isFinite(row.requests)) return null;
  return { botType: row.botType, creatures: Number(row.creatures), requests: Number(row.requests) };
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
    // A server from before this said nothing, and then `whole` was the
    // answer to both questions.
    wholeEvents: reply.wholeEvents === undefined ? reply.whole === true : reply.wholeEvents === true,
    creatures: reply.creatures.map(readCreature).filter((one): one is Creature => one !== null),
    gone: reply.gone.filter((id): id is string => typeof id === "string"),
    // A server from before the board sends neither, and a Moon without a
    // history is still a Moon: the board reads as "nothing yet" and the
    // creatures draw exactly as they did.
    events: (Array.isArray(reply.events) ? reply.events : [])
      .map(readEvent).filter((one): one is CreatureEvent => one !== null),
    past: (Array.isArray(reply.past) ? reply.past : [])
      .map(readTotals).filter((one): one is CreatureTotals => one !== null),
    // A server from before the circle sends neither. Then what it sent is
    // everything there is, which is exactly what those two would have said.
    alive: Number.isFinite(reply.alive)
      ? Math.max(0, Math.floor(Number(reply.alive)))
      : reply.creatures.length,
    kinds: (Array.isArray(reply.kinds) ? reply.kinds : [])
      .map(readKinds).filter((one): one is CreatureKinds => one !== null),
  };
}

/** One kind's share of the Moon, or null. */
export function readKinds(value: unknown): CreatureKinds | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.botType !== "string") return null;
  if (!Number.isFinite(row.alive) || !Number.isFinite(row.requests)) return null;
  return { botType: row.botType, alive: Number(row.alive), requests: Number(row.requests) };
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
  // The events are a patch as well: a reply carries the ones this page has
  // not been told of, and `clock` is unique per event, so it is both the
  // order and the identity.
  const history = new Map(reply.wholeEvents ? [] : state.events.map(one => [one.clock, one]));
  for (const one of reply.events) history.set(one.clock, one);
  return {
    clock: reply.clock,
    creatures: [...held.values()].sort((a, b) => a.spawnedAt - b.spawnedAt || a.id.localeCompare(b.id)),
    events: [...history.values()].sort((a, b) => b.clock - a.clock).slice(0, KEPT_EVENTS),
    past: reply.past.length > 0 || reply.whole ? reply.past : state.past,
    alive: reply.alive,
    kinds: reply.kinds.length > 0 || reply.whole ? reply.kinds : state.kinds,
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
  /** Where the page is looking, so the answer is what is near it. */
  private view: { lat: number; lon: number } | null = null;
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

  /**
   * Says where the page is standing, so the next answer is what is near.
   *
   * Told on every step the scene reports. Only a move worth a new answer
   * starts one: a creature crosses a tenth of a unit in half a second, so
   * asking again for every footfall would be asking every frame.
   */
  look(at: { lat: number; lon: number }) {
    const had = this.view;
    this.view = { lat: at.lat, lon: at.lon };
    if (!had) { void this.poll(); return; }
    const moved = Math.abs(had.lat - at.lat) + Math.abs(had.lon - at.lon);
    if (moved > 0.2) void this.poll();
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
      const view = this.view;
      const where = view
        ? `&lat=${view.lat.toFixed(4)}&lon=${view.lon.toFixed(4)}&within=${CREATURE_WITHIN}`
        : "";
      // The history whole, every time, the way the stones' room reads its
      // circle whole. A revision alone cannot describe a history this page
      // missed: a server that has been restarted answers from a clock below
      // the one the page holds, and every event it writes afterwards is then
      // filtered out as "already seen" - the board freezes while the ground
      // keeps changing, and only a reload brings it back
      // (2026-12-18 사용자 발견). The creatures come whole whenever a view is
      // sent in any case, so what this adds to a reply is sixty rows.
      const since = view ? 0 : this.state.clock;
      const response = await fetch(`${CREATURE_URL}?since=${since}${where}`, {
        headers: { accept: "application/json" },
      });
      // A build with no register answers 404, and there is nothing to ask again.
      if (response.status === 404) { this.stop(); return; }
      const reply = response.ok ? readCreatureReply(await response.json()) : null;
      if (!reply) throw new Error("no reply");
      this.skew = reply.now - this.clock();
      // A clock that has gone backwards is a register that was restarted:
      // what this page holds is from a Moon that no longer counts that high,
      // so it starts again rather than patching one onto the other.
      if (reply.clock < this.state.clock) this.state = NO_CREATURES;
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
