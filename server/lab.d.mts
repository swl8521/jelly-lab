/** The analysis lab: what a rock turns out to be, and how long that takes. */

export const MOST_HELD: number;
export const MOST_DONE: number;
export const MOST_SLOTS: number;
export const QUICKEST: number;
export const FIRST_MS: number;
export const PLAIN_MIN_MS: number;
export const PLAIN_MOST_MS: number;
export const KEEP_MS: number;
export const KEEP_EMPTY_MS: number;
export const BASE_SLOTS: number;
export const LAB_SLOT_TIERS: readonly { cost: number; slots: number }[];
export const LAB_SPEED_TIERS: readonly { cost: number; speed: number }[];
export const PRIZE_ROCKS: Record<"rare" | "hero" | "legendary", number>;

/** The record one explorer code names: the wallet, the catalog and the ladders. */
export interface LabRecord {
  rocks: number;
  lifetime: number;
  collection: Record<string, number>;
  regions: Record<string, number>;
  labSlots: number;
  labSpeed: number;
}

/** The grades whose four kinds have all been found. */
export function wholeGrades(collection: Record<string, number>): string[];
/** How many samples this record runs at once. */
export function slotsOf(record: LabRecord): number;
/** What an analysis takes here, as a share of the plain time. */
export function speedOf(record: LabRecord): number;

/** How long one rock takes to analyse, at this speed. */
export function analysisMs(id: string, speed?: number, first?: boolean): number;

/** A sample in a slot. Its grade is not here: that is what the wait is for. */
export interface LabSample {
  id: string;
  startedAt: number;
  endsAt: number;
}

/** A finished analysis, waiting to be collected. */
export interface LabResult {
  id: string;
  grade: "common" | "rare" | "hero" | "legendary";
  at: number;
}

export interface LabState {
  /** The server's clock, which every bar on the page is drawn against. */
  now: number;
  slots: number;
  /** Queue and slots together: what the lab is holding unidentified. */
  held: number;
  mostHeld: number;
  queued: number;
  running: LabSample[];
  done: LabResult[];
  /** Whether the row has an explorer code. The code itself is never sent. */
  named: boolean;
  /** The record this row holds, which the page draws. */
  record: LabRecord;
}

export interface LabRegister {
  state(token: string): LabState;
  deposit(token: string, ids: unknown[]): LabState & { taken: string[] };
  collect(token: string, what: { ids?: unknown[]; all?: boolean },
    claim?: ((prized: string[]) => string[]) | null):
    LabState & { collected: LabResult[]; denied: string[]; paid: number };
  /** Buys the next rung of a ladder, with the rocks the record holds. */
  upgrade(token: string, which: unknown): LabState & { bought: boolean };
  /** Fills an empty record once, from the copy the page kept. */
  seed(token: string, record: unknown): LabState & { seeded: boolean };
  /** Gives this row a code, or a new one in place of the old. */
  issueCode(token: string, what?: { rotate?: boolean }): { code: string | null; has: boolean };
  /** Points this browser at the row a code names. */
  restore(token: string, code: unknown): ({ ok: false }) | (LabState & { ok: true });
  /** An empty lab, for a browser that has no token yet. Makes no record. */
  empty(): LabState;
  size(): number;
  peek(token: string): unknown;
  close(): void;
}

export function createLab(options?: {
  file?: string;
  now?: () => number;
  saveAfterMs?: number;
  keepMs?: number;
  keepEmptyMs?: number;
  mostHeld?: number;
  secret?: string;
  /** Who says what a sample turned out to be. Shared with every register. */
  judge?: import("./judge.d.mts").Judge;
}): LabRegister;
