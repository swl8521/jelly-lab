export interface NationBoardRow {
  code: string;
  score: number;
  /** How many browsers are mining for this country right now. */
  miners: number;
}

export interface NationRegister {
  /** Which country a browser mines for, or null if it has not said. */
  mineOf(client: unknown): string | null;
  /** This browser mines for this country; returns the choice that stands. */
  join(client: unknown, code: unknown): string | null;
  /** Puts points on this browser's country; returns that country's total. */
  add(client: unknown, points: unknown): number;
  /** Every country anybody mines for, best first. */
  board(): NationBoardRow[];
  size(): number;
  close(): void;
}

export function createNations(options?: {
  /** Where the board is kept. Defaults to `data/nations.json`. */
  file?: string;
  now?: () => number;
  saveAfterMs?: number;
  /** How long a browser's choice outlives its last word. */
  forgetMs?: number;
}): NationRegister;
