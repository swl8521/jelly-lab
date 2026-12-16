import type { IncomingMessage } from "node:http";

/** How far an answer reaches from where a page says it is looking, in units. */
export const WITHIN: number;
/** The least time between two visits that count towards growing. */
export const GROWTH_GAP_MS: number;
/** How many counting visits each level takes. */
export const LEVELS: readonly number[];
/** How many things that happened are remembered. */
export const MOST_EVENTS: number;

/** What level this many counting visits is worth. */
export function levelOf(visits: number): number;
/** How fast a creature with this seed wobbles, in units a second. */
export function speedOf(seed: number): number;
/** How fast a creature crosses the ground, in units a second. */
export const SPEED_UNITS_S: number;
/** A number from a seed, the same everywhere, in 0 to 1. */
export function roll(seed: number, index: number): number;
/** Where a creature wanders to when there is no stone to fetch. */
export function waypoint(seed: number, index: number): { lat: number; lon: number };

/**
 * One leg: a creature is always on its way from somewhere to somewhere.
 *
 * The two ends and the two times are everything the page is sent; where the
 * creature is now is the ratio between them.
 */
export interface CreatureLeg {
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  startedAt: number;
  arriveAt: number;
  /** The stone waiting at the far end, if the far end is a stone. */
  stone: number | null;
}

/** One creature, as everybody outside the server may see it. */
export interface CreatureRow {
  id: string;
  /** `googlebot`, `bingbot`, `gptbot`, `claudebot`, or `other`. */
  botType: string;
  /** Confirmed by the service's own DNS, both ways. */
  verified: boolean;
  /** Taken at its word, because the service publishes no reverse DNS. */
  claimed: boolean;
  level: number;
  seed: number;
  speed: number;
  spawnLat: number;
  spawnLon: number;
  spawnedAt: number;
  firstSeen: number;
  lastSeen: number;
  totalRequests: number;
  effectiveVisits: number;
  /** Kept from before sleep was taken away, and never read. */
  motion: number;
  /** How many stones it has picked up. */
  stones: number;
  /** The last few it picked up, by number, oldest first. */
  recent: number[];
  /** The leg it is walking now. A started leg is never changed. */
  leg: CreatureLeg | null;
  /** The leg after it, sent early so the arrival is not a gap. */
  next: CreatureLeg | null;
  revision: number;
}

/** What kind of thing happened to a creature. */
export type CreatureHappening = "born" | "grew" | "woke" | "took";

/**
 * One thing that happened, for the board.
 *
 * `clock` comes off the same counter the revisions do, so a page reads the
 * events it has not seen with the `since` it already sends.
 */
export interface CreatureEventRow {
  id: string;
  botType: string;
  what: CreatureHappening;
  /** The level it stood at when this happened. */
  level: number;
  at: number;
  clock: number;
  /** Which stone, when the thing that happened was taking one. */
  stone?: number;
}

/** A kind's totals, counting the creatures that have already left. */
export interface CreaturePastRow {
  botType: string;
  creatures: number;
  requests: number;
}

export interface CreatureRegister {
  /**
   * Hatches from a request this server never had, at a place of the
   * caller's choosing. For the operator only. Says whether it was taken.
   */
  hatch(detail: {
    userAgent: string;
    ip?: string;
    path?: string;
    /** Where to put it. Left out, the Moon chooses as it does for a crawler. */
    lat?: number;
    lon?: number;
  }): boolean;
  /**
   * Puts a request in the queue and returns. Classifies nothing, looks
   * nothing up: it is called in front of every answer this server gives.
   */
  note(request: Partial<IncomingMessage> & { url?: string; method?: string }): void;
  /**
   * What a page may see, and the server's clock.
   *
   * With a `view` it is everything within `within` units of that place,
   * whole every time. Without one it is what has changed since the revision
   * the page holds.
   */
  since(version: number, view?: { lat: number; lon: number; within?: number } | null): {
    clock: number;
    now: number;
    whole: boolean;
    creatures: CreatureRow[];
    /** Always empty: nothing leaves the Moon. Kept for older pages. */
    gone: string[];
    events: CreatureEventRow[];
    past: CreaturePastRow[];
    /** How many are alive in all, however few are near. */
    alive: number;
    /** What is alive by kind, which a list of the near ones cannot say. */
    kinds: { botType: string; alive: number; requests: number }[];
  };
  /** Everything alive, for the admin path and the tests. */
  all(): ReturnType<CreatureRegister["since"]>;
  advance(): void;
  /** Empties the queue now. For tests, and for the admin path. */
  flush(): Promise<void>;
  size(): number;
  peek(key: string): unknown;
  /** What has happened, oldest first. For tests. */
  history(): CreatureEventRow[];
  close(): void;
}

export const WALK_MS: number;
export function createCreatures(options?: {
  /** Where the register is kept. Defaults to `data/creatures.json`. */
  file?: string;
  now?: () => number;
  /** How long to wait for more changes before writing the file. */
  saveAfterMs?: number;
  /** The key the hashes are made with. Falls back to the file's own. */
  secret?: string;
  growthGapMs?: number;
  /** How far an answer reaches when a page says where it is looking. */
  within?: number;
  /** The whole-file register to read once if this one has nothing yet. */
  before?: string;
  random?: () => number;
  /** How fast a creature walks, in units a second. */
  speed?: number;
  /** Current stones, used for contact checks along independent free paths. */
  standingStones?: () => { n: number; lat: number; lon: number; at: number }[];
  /** Takes a stone away when its centre comes within 10km of the path. */
  takeStone?: (n: number, by: string, at: number) => unknown;
  /** How often the crawler queue is emptied. Movement runs every second. */
  drainMs?: number;
  /** For deterministic tests: disables queue and movement timers. */
  timer?: false;
  /** Stands in for `node:dns` while testing. */
  lookup?: {
    reverse(ip: string): Promise<string[]>;
    resolve4?(name: string): Promise<string[]>;
    resolve6?(name: string): Promise<string[]>;
  };
}): CreatureRegister;
