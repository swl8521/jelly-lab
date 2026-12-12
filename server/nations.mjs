import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { readCountry } from "./countries.mjs";
import { seasonEnd, seasonOf } from "./season.mjs";

/**
 * The score each country has taken out of the Moon.
 *
 * Ranking is between countries, not people: a browser says once which country
 * it mines for, and from then on every rare rock the room grants it is worth
 * its grade to that country. Only rare and above counts, and only as the
 * register already knows it - the page never sends a number, so there is
 * nothing for it to inflate.
 *
 * Changing country is allowed and the score stays where it was earned: the
 * tally belongs to the country, not to the browser that happened to earn it,
 * so nobody can walk a lead over to the next flag.
 *
 * The board runs in weeks (`season.mjs`). At the turn of a week the points go
 * and the roll of winners stays: the week that has ended is kept whole as the
 * last season, and its first place is given a trophy that no reset takes
 * away. Without that the country that scored first would stay first for good.
 */

/** A browser's choice is forgotten this long after its last word. */
const FORGET_MS = 30 * 24 * 60 * 60_000;
/**
 * A browser counts as mining right now if it has spoken within this.
 *
 * The page asks for the board every thirty seconds while it is open, so ten
 * minutes is "somebody is there", not "somebody was there once". Everyone who
 * ever chose the country is counted separately, as players.
 */
const ACTIVE_MS = 10 * 60_000;
/**
 * How many legendary finds the room remembers.
 *
 * Only legendary: there are seventeen on the whole Moon and they grow back
 * every twelve hours, so a find is news. Rare and hero happen by the thousand
 * and would be noise, not a story.
 */
const MOST_FINDS = 20;
/** How long the register waits before writing itself out. */
const SAVE_AFTER_MS = 5_000;

export function createNations(options = {}) {
  const file = resolve(options.file ?? "data/nations.json");
  const now = options.now ?? (() => Date.now());
  const saveAfterMs = options.saveAfterMs ?? SAVE_AFTER_MS;
  const forgetMs = options.forgetMs ?? FORGET_MS;
  const activeMs = options.activeMs ?? ACTIVE_MS;
  /** code -> score, for every country in the week that is running. */
  const scores = new Map();
  /** code -> how many weeks this country has won. A reset never clears it. */
  const trophies = new Map();
  /** The newest legendary finds first: `{ code, at }`. */
  const finds = [];
  /** The week that has ended, kept whole: `{ season, rows }`. */
  let last = { season: 0, rows: [] };
  /** Which week the scores belong to. */
  let season = seasonOf(now());
  /** client token -> { code, at }: who mines for whom, while the cookie lasts. */
  const mine = new Map();
  let saveTimer = null;
  let closed = false;

  try {
    const read = JSON.parse(readFileSync(file, "utf8"));
    for (const row of Array.isArray(read?.countries) ? read.countries : []) {
      const code = readCountry(row?.code);
      const score = Number(row?.score);
      if (code && Number.isFinite(score) && score > 0) scores.set(code, Math.floor(score));
    }
    if (Number.isSafeInteger(read?.season)) season = read.season;
    for (const row of Array.isArray(read?.trophies) ? read.trophies : []) {
      const code = readCountry(row?.code);
      const wins = Number(row?.wins);
      if (code && Number.isFinite(wins) && wins > 0) trophies.set(code, Math.floor(wins));
    }
    for (const row of Array.isArray(read?.finds) ? read.finds : []) {
      const code = readCountry(row?.code);
      const at = Number(row?.at);
      if (code && Number.isFinite(at) && finds.length < MOST_FINDS) finds.push({ code, at });
    }
    if (Number.isSafeInteger(read?.last?.season)) {
      last = {
        season: read.last.season,
        rows: (Array.isArray(read.last.rows) ? read.last.rows : [])
          .filter(row => readCountry(row?.code) && Number.isFinite(row?.score))
          .map(row => ({ code: readCountry(row.code), score: Math.max(0, Math.floor(Number(row.score))) })),
      };
    }
    const clock = now();
    for (const row of Array.isArray(read?.clients) ? read.clients : []) {
      const code = readCountry(row?.code);
      const at = Number(row?.at) || 0;
      if (!code || typeof row.id !== "string" || clock - at > forgetMs) continue;
      mine.set(row.id, { code, at });
    }
  } catch {
    // Nothing written yet: an empty board is the same start.
  }

  function writeNow() {
    if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
    const body = JSON.stringify({
      version: 1,
      saved: now(),
      season,
      countries: [...scores].map(([code, score]) => ({ code, score })),
      trophies: [...trophies].map(([code, wins]) => ({ code, wins })),
      finds,
      last,
      clients: [...mine].map(([id, entry]) => ({ id, code: entry.code, at: entry.at })),
    });
    try {
      mkdirSync(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, body, "utf8");
      renameSync(temp, file);
    } catch (trouble) {
      console.error("nations: 기록을 저장하지 못했습니다", trouble);
    }
  }

  function later() {
    if (closed || saveTimer !== null) return;
    saveTimer = setTimeout(() => { saveTimer = null; writeNow(); }, saveAfterMs);
    saveTimer.unref?.();
  }

  /** Sorts a week's rows the way the board shows them: best first. */
  function ranked(rows) {
    return [...rows].sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
  }

  /**
   * Turns the week over, if a week has turned.
   *
   * The ending week is kept whole and its winner given a trophy; the points
   * start again from nothing. A country somebody still mines for stays on the
   * board at zero, so the week does not open empty.
   */
  function roll() {
    const current = seasonOf(now());
    if (current === season) return;
    const rows = ranked([...scores]
      .filter(([, score]) => score > 0)
      .map(([code, score]) => ({ code, score })));
    if (rows.length) {
      last = { season, rows };
      trophies.set(rows[0].code, (trophies.get(rows[0].code) ?? 0) + 1);
    }
    scores.clear();
    for (const entry of mine.values()) scores.set(entry.code, 0);
    season = current;
    later();
  }

  /** Forgets browsers that have not been heard from in a month. */
  function tick() {
    roll();
    const clock = now();
    for (const [id, entry] of mine) {
      if (clock - entry.at > forgetMs) mine.delete(id);
    }
  }

  /**
   * This browser is here, which is what makes it one of the miners.
   *
   * Called on every ask for the board, so the count means presence. It does
   * not schedule a write of its own: a poll is not news, and the next real
   * change - or closing - puts the time on disk.
   */
  function seen(client) {
    const entry = typeof client === "string" ? mine.get(client) : undefined;
    if (entry) entry.at = now();
  }

  /** Which country this browser mines for, or null if it has not said. */
  function mineOf(client) {
    const entry = typeof client === "string" ? mine.get(client) : undefined;
    return entry ? entry.code : null;
  }

  /**
   * This browser mines for this country from now on.
   *
   * Anything that is not a country is refused rather than stored, and the
   * answer says so by giving back the choice that stands.
   */
  function join(client, code) {
    roll();
    const chosen = readCountry(code);
    if (typeof client !== "string" || !client || !chosen) return mineOf(client);
    mine.set(client, { code: chosen, at: now() });
    // A country on the board with no score yet is still a country somebody
    // mines for, so the board can show how many are digging for it.
    if (!scores.has(chosen)) scores.set(chosen, 0);
    later();
    return chosen;
  }

  /** Puts points on this browser's country. Returns what the country now has. */
  function add(client, points) {
    roll();
    const code = mineOf(client);
    const worth = Math.floor(Number(points) || 0);
    if (!code || worth <= 0) return code ? scores.get(code) ?? 0 : 0;
    const total = (scores.get(code) ?? 0) + worth;
    scores.set(code, total);
    mine.set(client, { code, at: now() });
    later();
    return total;
  }

  /**
   * A legendary rock has just gone to this browser's country.
   *
   * Kept apart from the score: the points are counted by grade like any
   * other rock, and this is only the story of where the rare ones went. A
   * browser with no country has nothing to tell.
   */
  function found(client) {
    const code = mineOf(client);
    if (!code) return;
    finds.unshift({ code, at: now() });
    finds.length = Math.min(finds.length, MOST_FINDS);
    later();
  }

  /** The newest legendary finds, newest first. */
  function told() {
    return finds.map(find => ({ ...find }));
  }

  /** The board: every country anybody mines for this week, best first. */
  function board() {
    tick();
    const clock = now();
    const miners = new Map();
    const players = new Map();
    for (const entry of mine.values()) {
      players.set(entry.code, (players.get(entry.code) ?? 0) + 1);
      if (clock - entry.at <= activeMs) miners.set(entry.code, (miners.get(entry.code) ?? 0) + 1);
    }
    // A country somebody mines for belongs on the board even at nothing, so a
    // week that has just turned over - or a restart, which keeps no zeroes -
    // does not open empty.
    const rows = new Map(scores);
    for (const code of players.keys()) if (!rows.has(code)) rows.set(code, 0);
    return [...rows]
      .map(([code, score]) => ({
        code, score,
        miners: miners.get(code) ?? 0,
        players: players.get(code) ?? 0,
        wins: trophies.get(code) ?? 0,
      }))
      .sort((a, b) => b.score - a.score || b.players - a.players || a.code.localeCompare(b.code));
  }

  /** Which week is running, and when it ends. */
  function current() {
    tick();
    return { season, endsAt: seasonEnd(season) };
  }

  /** The week that has ended, as it finished. */
  function previous() {
    tick();
    return { season: last.season, rows: ranked(last.rows) };
  }

  return {
    mineOf,
    seen,
    join,
    add,
    board,
    current,
    previous,
    found,
    told,
    /** For tests: how many browsers have said where they are from. */
    size: () => mine.size,
    close() {
      if (closed) return;
      closed = true;
      writeNow();
    },
  };
}
