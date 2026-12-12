import { countryOf } from "./countries";
import { seasonEnd, seasonOf } from "./season";

/**
 * The page's side of the country board.
 *
 * Ranking is between countries: a browser says once which country it mines
 * for, and from then on the room puts what it grants that browser on that
 * country's tally. The page never sends a score - it only asks who is
 * winning - so there is nothing here for anyone to inflate.
 *
 * The choice is kept in this browser as well as on the server, because the
 * server knows a browser only by a cookie that lasts a day. When the cookie
 * is new and the browser remembers a country, it says so again rather than
 * asking the player a second time.
 */
export const NATION_URL = "/api/shared/nations";
/** Where this browser remembers the country it picked. */
export const NATION_KEY = "jelly-lab.nation.v1";
/** How often the board is brought up to date while somebody is looking. */
export const BOARD_POLL_MS = 30_000;

export interface NationRow {
  code: string;
  score: number;
  /** How many browsers are mining for this country right now. */
  miners: number;
  /** How many browsers have chosen this country at all. */
  players: number;
  /** How many weeks this country has won. A reset never clears it. */
  wins: number;
}

export interface NationState {
  /** The country this browser mines for, as the server has it. */
  mine: string | null;
  board: NationRow[];
  /** The week the board belongs to, and when it ends. */
  season: number;
  endsAt: number;
  /** The week before, as it finished. */
  last: { season: number; rows: { code: string; score: number }[] };
  /** The newest legendary finds anywhere on the Moon, newest first. */
  finds: { code: string; at: number }[];
}

export const NO_NATIONS: NationState = {
  mine: null, board: [], season: 0, endsAt: 0, last: { season: 0, rows: [] }, finds: [],
};

/** A country and a score, however the answer spelled them. */
function readRow(row: { code?: unknown; score?: unknown }) {
  return {
    code: countryOf(row.code)!.code,
    score: Math.max(0, Math.floor(Number(row.score))),
  };
}

/**
 * An answer only if it is one, with rows for countries this page can name.
 *
 * A server from before the weeks says nothing about a season; the page then
 * works out the week itself, which is the same arithmetic either side.
 */
export function readBoard(value: unknown, now = Date.now()): NationState | null {
  if (!value || typeof value !== "object") return null;
  const answer = value as { mine?: unknown; board?: unknown; season?: unknown; endsAt?: unknown; last?: unknown };
  if (!Array.isArray(answer.board)) return null;
  const season = Number.isSafeInteger(answer.season) ? Number(answer.season) : seasonOf(now);
  const told = answer.last as { season?: unknown; rows?: unknown } | undefined;
  const finds = Array.isArray((answer as { finds?: unknown }).finds)
    ? (answer as { finds: { code?: unknown; at?: unknown }[] }).finds
    : [];
  return {
    mine: countryOf(answer.mine)?.code ?? null,
    board: answer.board
      .filter(row => countryOf(row?.code) && Number.isFinite(row?.score))
      .map(row => ({
        ...readRow(row),
        miners: Math.max(0, Math.floor(Number(row.miners) || 0)),
        players: Math.max(0, Math.floor(Number(row.players) || 0)),
        wins: Math.max(0, Math.floor(Number(row.wins) || 0)),
      })),
    season,
    endsAt: Number.isFinite(answer.endsAt) ? Number(answer.endsAt) : seasonEnd(season),
    last: {
      season: Number.isSafeInteger(told?.season) ? Number(told!.season) : 0,
      rows: (Array.isArray(told?.rows) ? told!.rows : [])
        .filter((row: { code?: unknown; score?: unknown }) => countryOf(row?.code) && Number.isFinite(row?.score))
        .map(readRow),
    },
    finds: finds
      .filter(find => countryOf(find?.code) && Number.isFinite(find?.at))
      .map(find => ({ code: countryOf(find.code)!.code, at: Number(find.at) })),
  };
}

/** The country this browser remembers, if it is still a country. */
export function readChosen(stored: string | null): string | null {
  return countryOf(stored)?.code ?? null;
}

/** Where a country stands on the board: 1 is first. Unscored countries too. */
export function rankOf(board: readonly NationRow[], code: string | null): number {
  const at = board.findIndex(row => row.code === code);
  return at < 0 ? 0 : at + 1;
}

/** Keeps a page in step with the board, and tells the room where it is from. */
export class NationRoom {
  private state: NationState = NO_NATIONS;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private reachable = true;
  private kept: string | null = null;
  private changed: (state: NationState, online: boolean) => void;

  /** `remembered` is what this browser picked before, if anything. */
  constructor(changed: (state: NationState, online: boolean) => void, remembered: string | null = null) {
    this.changed = changed;
    this.kept = readChosen(remembered);
  }

  get known(): NationState { return this.state; }
  get online(): boolean { return this.reachable; }

  start() {
    void this.poll();
  }

  stop() {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /**
   * This browser mines for this country from now on.
   *
   * Answers with the choice that stands, so a refused one leaves the picker
   * open rather than pretending. Changing country is allowed: the score stays
   * with the country that earned it.
   */
  async join(code: string): Promise<string | null> {
    const wanted = countryOf(code)?.code;
    if (!wanted) return this.state.mine;
    try {
      const response = await fetch(NATION_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-jelly-action": "nations" },
        body: JSON.stringify({ code: wanted }),
      });
      if (!response.ok) throw new Error(String(response.status));
      const answer = readBoard(await response.json());
      if (!answer) throw new Error("no answer");
      this.kept = answer.mine;
      this.state = answer;
      this.settle(true);
      return answer.mine;
    } catch {
      this.settle(false);
      return null;
    }
  }

  /**
   * Asks for the board now, without waiting for the next round.
   *
   * What the room has just granted is already scored on the server, so the
   * page asks again straight away rather than showing a stale rank for half
   * a minute. The polling round is left alone: this is one extra question.
   */
  async refresh() {
    if (this.stopped) return;
    await this.ask();
  }

  /** One question and what it does to the page. */
  private async ask() {
    try {
      const response = await fetch(NATION_URL, { headers: { accept: "application/json" } });
      const answer = response.ok ? readBoard(await response.json()) : null;
      if (!answer) throw new Error("no answer");
      this.state = answer;
      this.settle(true);
      // A new cookie has forgotten a country this browser still remembers.
      if (!answer.mine && this.kept) await this.join(this.kept);
    } catch {
      this.settle(false);
    }
  }

  private async poll() {
    if (this.stopped) return;
    await this.ask();
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.poll(), BOARD_POLL_MS);
  }

  private settle(reachable: boolean) {
    const was = this.reachable;
    this.reachable = reachable;
    if (reachable || was) this.changed(this.state, reachable);
  }
}
