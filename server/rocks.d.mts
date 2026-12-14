/** A pile of rare rocks drops this often and stands exactly as long. */
export const EVENT_INTERVAL_MS: number;
/** How long a rock of each grade stays somebody's before it grows back. */
export const REGROW_MS: number;
/** At most this many ids in one claim. */
export const MOST_CLAIMED: number;

export interface RockRegister {
  /** Everything, or only what changed since a version the client names. */
  since(mark: number): {
    version: number;
    full: boolean;
    taken: string[];
    events: { seed: number; endsAt: number }[];
  };
  /** First come, first served: which of these rocks are now this client's. */
  claim(ids: unknown, by?: string): { version: number; granted: string[]; denied: string[] };
  size(): number;
  close(): void;
}

export function createRocks(options?: {
  /** Where the register is kept. Defaults to `data/rocks.json`. */
  file?: string;
  now?: () => number;
  /** How long to wait for more changes before writing the file. */
  saveAfterMs?: number;
  /** How long one pile stands, and so how often the next drops. */
  life?: number;
  /** How long a claim is held before the rock grows back: one time for every
   * grade, or a time per grade. */
  regrow?: number;
  /** Who says what a rock is. Shared with every other register. */
  judge?: import("./judge.d.mts").Judge;
  /** The seed of the next pile. Tests fix it; service rolls it. */
  seed?: () => number;
}): RockRegister;
