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

/** How long one rock takes to analyse, at this speed. */
export function analysisMs(id: string, speed?: number, first?: boolean): number;

/** The upgrades the page says it has bought. The register clamps them. */
export interface LabUpgrades {
  slots?: number;
  speed?: number;
}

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
}

export interface LabRegister {
  state(token: string, upgrades?: LabUpgrades): LabState;
  deposit(token: string, ids: unknown[], upgrades?: LabUpgrades): LabState & { taken: string[] };
  collect(token: string, what: { ids?: unknown[]; all?: boolean }, upgrades?: LabUpgrades):
    LabState & { collected: LabResult[] };
  /** An empty lab, for a browser that has no token yet. Makes no record. */
  empty(upgrades?: LabUpgrades): LabState;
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
}): LabRegister;
