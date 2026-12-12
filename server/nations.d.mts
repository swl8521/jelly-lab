export interface NationBoardRow {
  code: string;
  score: number;
  /** How many browsers are mining for this country right now (last 10분). */
  miners: number;
  /** How many browsers have chosen this country at all. */
  players: number;
  /** How many weeks this country has won. A reset never clears it. */
  wins: number;
}

export interface NationRegister {
  /** Which country a browser mines for, or null if it has not said. */
  mineOf(client: unknown): string | null;
  /** This browser is here now, which is what the miner count means. */
  seen(client: unknown): void;
  /** This browser mines for this country; returns the choice that stands. */
  join(client: unknown, code: unknown): string | null;
  /** Puts points on this browser's country; returns that country's total. */
  add(client: unknown, points: unknown): number;
  /** Every country anybody mines for this week, best first. */
  board(): NationBoardRow[];
  /** Which week is running, and when it ends. */
  current(): { season: number; endsAt: number };
  /** The week that has ended, as it finished. */
  previous(): { season: number; rows: { code: string; score: number }[] };
  /** A legendary rock has just gone to this browser's country. */
  found(client: unknown): void;
  /** The newest legendary finds, newest first. */
  told(): { code: string; at: number }[];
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
  /** How recently a browser must have spoken to count as mining now. */
  activeMs?: number;
}): NationRegister;
