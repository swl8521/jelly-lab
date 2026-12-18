/** How long one visit lasts: a reload inside it lands in the same place. */
export const VISIT_MS: number;
/** How long one address waits between stones. */
export const ADDRESS_MS: number;
/** How far a first answer reaches, in units. */
export const WITHIN: number;
/** How many stones one answer carries at most. */
export const MOST_AT_ONCE: number;
/** How many stones one visit may place by hand, beyond its landing stone. */
export const MOST_PLACED: number;

/** How far apart two places are, along the ground, in units. */
export function apart(
  a: { lat: number; lon: number }, b: { lat: number; lon: number },
): number;

/** One stone, as everybody outside the server may see it. */
export interface StoneRow {
  /** The number a person reads: `MoonStone 1428`. */
  n: number;
  lat: number;
  lon: number;
  /** When it was placed. */
  at: number;
}

export interface StonesAnswer {
  clock: number;
  now: number;
  whole: boolean;
  placed: number;
  stones: StoneRow[];
  gone: number[];
}

export interface StonesRegister {
  visit(token: string, address?: string): {
    lat: number; lon: number; stone: number | null; left: number;
  };
  /** A stone this visit puts down itself. `stone` is null when it may not. */
  place(token: string, where: { lat?: unknown; lon?: unknown } | null): {
    stone: StoneRow | null;
    left: number;
    why?: "nobody" | "spent" | "nowhere";
  };
  /** How many this visit may still place by hand. */
  leftFor(token: string): number;
  since(version: number, view?: { lat: number; lon: number } | null): StonesAnswer;
  map(): StonesAnswer & { here: null };
  /** The stone still standing nearest to a place, or null. */
  nearest(
    from: { lat: number; lon: number } | null, skip?: number | null,
  ): { n: number; lat: number; lon: number } | null;
  /** A creature takes a stone away. Returns what went, or null. */
  take(n: number, by?: string, at?: number): { n: number; lat: number; lon: number } | null;
  size(): number;
  peek(n: number): { n: number; lat: number; lon: number; at: number; revision: number } | undefined;
  close(): void;
}

export function createStones(options?: {
  file?: string;
  now?: () => number;
  random?: () => number;
  visitMs?: number;
  addressMs?: number;
  mostPlaced?: number;
}): StonesRegister;
