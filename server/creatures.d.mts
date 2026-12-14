import type { IncomingMessage } from "node:http";

/** How many creatures can be alive at once. */
export const MOST_ALIVE: number;
/** The least time between two visits that count towards growing. */
export const GROWTH_GAP_MS: number;
/** How many counting visits each level takes. */
export const LEVELS: readonly number[];
/** How long after its last visit a creature leaves the Moon. */
export const GONE_MS: number;
/** How many things that happened are remembered. */
export const MOST_EVENTS: number;

/** What level this many counting visits is worth. */
export function levelOf(visits: number): number;
/** How fast a creature with this seed wanders, in units a second. */
export function speedOf(seed: number): number;
/** How long a creature keeps moving after a visit. Matches the page's. */
export const ENERGY_MS: number;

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
  /**
   * How long this creature has spent awake, in milliseconds, up to
   * `lastSeen`. The page adds the time awake since then and walks its path
   * by the total, so a creature that slept wakes where it lay down.
   */
  motion: number;
  revision: number;
}

/** What kind of thing happened to a creature. */
export type CreatureHappening = "born" | "grew" | "woke";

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
  /** What has changed since a revision the page holds, and the server's clock. */
  since(version: number): {
    clock: number;
    now: number;
    whole: boolean;
    creatures: CreatureRow[];
    gone: string[];
    events: CreatureEventRow[];
    past: CreaturePastRow[];
  };
  /** Everything alive, for a page that has just arrived. */
  all(): ReturnType<CreatureRegister["since"]>;
  /** Empties the queue now. For tests, and for the admin path. */
  flush(): Promise<void>;
  size(): number;
  peek(key: string): unknown;
  /** What has happened, oldest first. For tests. */
  history(): CreatureEventRow[];
  close(): void;
}

export function createCreatures(options?: {
  /** Where the register is kept. Defaults to `data/creatures.json`. */
  file?: string;
  now?: () => number;
  /** How long to wait for more changes before writing the file. */
  saveAfterMs?: number;
  /** The key the hashes are made with. Falls back to the file's own. */
  secret?: string;
  growthGapMs?: number;
  goneMs?: number;
  mostAlive?: number;
  random?: () => number;
  /** How often the queue is emptied, and `false` to run no timer at all. */
  drainMs?: number;
  timer?: false;
  /** Stands in for `node:dns` while testing. */
  lookup?: {
    reverse(ip: string): Promise<string[]>;
    resolve4?(name: string): Promise<string[]>;
    resolve6?(name: string): Promise<string[]>;
  };
}): CreatureRegister;
