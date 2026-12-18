import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { apart } from "./moonGeo.mjs";

export { apart };

/**
 * How long one visit lasts, in milliseconds.
 *
 * A reload inside it stands in the same place and finds the same stone: a
 * person who looks away and comes back has not been thrown to the other side
 * of the Moon (2026-12-15 사용자 결정, 로드맵 A절 2-가). After it, the next
 * visit is somewhere else, with a stone of its own.
 */
export const VISIT_MS = 30 * 60_000;

/**
 * How long one address waits between stones, in milliseconds.
 *
 * The cookie's half hour is the rule; this is the floor under it, for a
 * browser that drops its cookie on every visit. It is shorter because an
 * address is shared - an office, a phone network - and the cost of being
 * wrong here is somebody's stone not being placed.
 */
export const ADDRESS_MS = 10 * 60_000;

/**
 * How many stones one visit may place by hand, beyond the one it lands on.
 *
 * The landing stone is the world answering the fact that somebody came
 * (로드맵 A절 2-나); these are the person answering back. Three, and only
 * inside the visit's half hour, so that the Moon still fills up at the rate
 * people arrive rather than at the rate a held-down button fires.
 */
export const MOST_PLACED = 3;

/** How far a first answer reaches, in units. 120 units is 1,200km. */
export const WITHIN = 120;

/** How many stones one answer carries at most. */
export const MOST_AT_ONCE = 2_000;

/**
 * How many taken stones are remembered, so a page can be told what went.
 *
 * A page polls every half minute and asks by revision, so it needs only what
 * has gone since its last answer; this is the ceiling on the memory, not on
 * the taking. The file keeps every one of them for ever.
 */
const MOST_TAKEN = 500;

/**
 * The stones standing on the Moon.
 *
 * One is placed where a person lands, and only a creature takes it away
 * (2026-12-15 사용자 결정): nothing expires and there is no ceiling. So the
 * file is **append-only** - a line a stone, a line a stone taken - and it is
 * never rewritten whole. A register that rewrote a growing file every few
 * seconds is exactly what the creature register does, and the arithmetic
 * says that stops working somewhere around ten thousand rows.
 *
 * Numbers are what a person sees (`MoonStone 1428`), so they count up from
 * one and are never given out twice.
 */
export function createStones(options = {}) {
  const file = resolve(options.file ?? "data/stones.jsonl");
  const now = options.now ?? (() => Date.now());
  const random = options.random ?? Math.random;
  const visitMs = options.visitMs ?? VISIT_MS;
  const addressMs = options.addressMs ?? ADDRESS_MS;
  /** number -> `{ n, lat, lon, at, revision }`, the stones still standing. */
  const standing = new Map();
  /** The stones a creature has taken: `{ n, clock }`, for the pages to drop. */
  const taken = [];
  const mostPlaced = options.mostPlaced ?? MOST_PLACED;
  /** token -> `{ lat, lon, stone, at, placed }`: where this browser is this half hour. */
  const visits = new Map();
  /** An address's last stone, by keyed hash: the floor under the cookie. */
  const addresses = new Map();
  let clock = 0;
  let counter = 0;
  let closed = false;

  /**
   * Reads the file back, a line at a time.
   *
   * A line that will not parse is skipped rather than fatal: the last line of
   * an appended file can be half-written when a process dies, and losing one
   * stone is better than losing the Moon. The next number is taken from the
   * highest number **seen**, not only from the header, so a counter that was
   * never written still cannot hand the same number out twice.
   */
  try {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!line.trim()) continue;
      let row;
      try { row = JSON.parse(line); } catch { continue; }
      if (!row || typeof row !== "object") continue;
      if (Number.isSafeInteger(row.counter) && row.counter > counter) counter = row.counter;
      const gone = Number(row["-"]);
      if (Number.isSafeInteger(gone) && gone > 0) {
        standing.delete(gone);
        counter = Math.max(counter, gone);
        continue;
      }
      const n = Number(row.n);
      const lat = Number(row.lat);
      const lon = Number(row.lon);
      if (!Number.isSafeInteger(n) || n <= 0) continue;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      counter = Math.max(counter, n);
      standing.set(n, {
        n,
        lat: Math.max(-90, Math.min(90, lat)),
        lon: Math.max(-180, Math.min(180, lon)),
        at: Math.max(0, Math.floor(Number(row.at) || 0)),
        revision: 0,
      });
    }
  } catch { /* 없으면 빈 달에서 시작한다 */ }
  // Every stone read is older than anything this run will say changed, so
  // they all sit at revision one: a page asking "since nothing" gets them.
  clock = 1;
  for (const stone of standing.values()) stone.revision = clock;

  function append(row) {
    try {
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, `${JSON.stringify(row)}\n`, "utf8");
    } catch (trouble) {
      console.error("stones: 돌멩이를 기록하지 못했습니다", trouble);
    }
  }

  /** Somewhere on the whole Moon, with the poles getting only their share. */
  function somewhere() {
    return {
      lat: (Math.asin(2 * random() - 1) * 180) / Math.PI,
      lon: random() * 360 - 180,
    };
  }

  function forget(at) {
    for (const [token, visit] of visits) if (at - visit.at >= visitMs) visits.delete(token);
    for (const [key, when] of addresses) if (at - when >= addressMs) addresses.delete(key);
  }

  return {
    /**
     * Where this browser is standing, and the stone at its feet.
     *
     * Called once an answer: the place is the server's to give, so that the
     * page cannot choose where it lands or where its stone goes. `address`
     * is a keyed hash, never an address.
     */
    visit(token, address = "") {
      const at = now();
      forget(at);
      const had = visits.get(token);
      if (had) {
        return { lat: had.lat, lon: had.lon, stone: had.stone, left: mostPlaced - had.placed };
      }

      const where = somewhere();
      // The cookie's half hour has passed; the address's ten minutes is what
      // is left to ask. A visit with no stone is still a visit.
      const free = !address || !addresses.has(address);
      let stone = null;
      if (free && !closed) {
        counter += 1;
        clock += 1;
        stone = counter;
        standing.set(stone, { n: stone, lat: where.lat, lon: where.lon, at, revision: clock });
        append({ n: stone, lat: Number(where.lat.toFixed(4)), lon: Number(where.lon.toFixed(4)), at, counter });
        if (address) addresses.set(address, at);
      }
      visits.set(token, { lat: where.lat, lon: where.lon, stone, at, placed: 0 });
      return { lat: where.lat, lon: where.lon, stone, left: mostPlaced };
    },

    /**
     * A stone this visit puts down itself, where it says it is standing.
     *
     * The landing place is the server's to give and this is not: nobody can
     * be told where they are standing after half an hour of walking, so the
     * page says it and the server believes it. What keeps that from being a
     * way to bury the Moon is the count, not the coordinate - three to a
     * visit, and a visit is half an hour.
     *
     * Returns the stone and how many are left, or `{ stone: null }` with the
     * reason when there is nothing to place: `nobody` for a browser with no
     * visit yet, `spent` when the three are gone.
     */
    place(token, where) {
      const at = now();
      forget(at);
      const visit = visits.get(token);
      // No visit means no half hour to count against, and a stone placed
      // outside a visit is a stone nobody is standing beside.
      if (!visit) return { stone: null, left: 0, why: "nobody" };
      const left = mostPlaced - visit.placed;
      if (left <= 0 || closed) return { stone: null, left: Math.max(0, left), why: "spent" };
      const lat = Number(where?.lat);
      const lon = Number(where?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return { stone: null, left, why: "nowhere" };
      }
      const spot = {
        lat: Math.max(-90, Math.min(90, lat)),
        lon: Math.max(-180, Math.min(180, lon)),
      };
      counter += 1;
      clock += 1;
      const n = counter;
      visit.placed += 1;
      standing.set(n, { n, lat: spot.lat, lon: spot.lon, at, revision: clock });
      append({ n, lat: Number(spot.lat.toFixed(4)), lon: Number(spot.lon.toFixed(4)), at, counter, by: "hand" });
      return { stone: { n, lat: spot.lat, lon: spot.lon, at }, left: left - 1 };
    },

    /** How many this visit may still place by hand. */
    leftFor(token) {
      const visit = visits.get(token);
      return visit ? Math.max(0, mostPlaced - visit.placed) : mostPlaced;
    },

    /**
     * The stones a page has not heard about yet.
     *
     * `since` is the last revision it holds, as the creatures' register
     * does. A first answer - `since` nothing - would otherwise carry every
     * stone on the Moon, so it carries only what is within `WITHIN` of the
     * place the page says it is looking at.
     */
    since(version, view = null) {
      const from = Number.isSafeInteger(version) && version > 0 ? version : 0;
      const near = view && Number.isFinite(view.lat) && Number.isFinite(view.lon) ? view : null;
      const rows = [];
      for (const stone of standing.values()) {
        if (stone.revision <= from) continue;
        if (from === 0 && near && apart(near, stone) > WITHIN) continue;
        rows.push({ n: stone.n, lat: stone.lat, lon: stone.lon, at: stone.at });
        if (rows.length >= MOST_AT_ONCE) break;
      }
      return {
        clock,
        now: now(),
        whole: from === 0,
        /** How many have ever been placed: the number on the newest stone. */
        placed: counter,
        stones: rows,
        gone: taken.filter(one => one.clock > from).map(one => one.n),
      };
    },

    /** The whole Moon for the map: no visit, distance cut or row limit. */
    map() {
      return {
        clock, now: now(), whole: true, placed: counter, gone: [], here: null,
        stones: [...standing.values()].map(({ n, lat, lon, at }) => ({ n, lat, lon, at })),
      };
    },

    /**
     * The stone still standing nearest to a place, or null if there is none.
     *
     * This is what a creature aims at (`server/creatures.mjs`), handed over
     * as a function rather than as this register, so that the creatures know
     * nothing about files or numbers - only "there is a stone that way".
     *
     * `skip` is a number to pass over: the stone a creature is already on its
     * way to, which will not be standing by the time it asks again.
     */
    nearest(from, skip = null) {
      if (!from || !Number.isFinite(from.lat) || !Number.isFinite(from.lon)) return null;
      let best = null;
      let least = Infinity;
      for (const stone of standing.values()) {
        if (skip !== null && stone.n === Number(skip)) continue;
        const away = apart(from, stone);
        if (away >= least) continue;
        least = away;
        best = stone;
      }
      return best ? { n: best.n, lat: best.lat, lon: best.lon } : null;
    },

    /**
     * A creature takes a stone away: the one thing that ever removes one.
     *
     * The gravestone is the record - `{"-": n, by, at}` - and it is appended
     * rather than written over the line that placed the stone, so the file
     * keeps both halves of the story. Returns the stone that went, or null
     * if there was nothing of that number standing.
     */
    take(n, by = "", at = now()) {
      if (closed) return null;
      const stone = standing.get(Number(n));
      if (!stone) return null;
      standing.delete(stone.n);
      clock += 1;
      taken.push({ n: stone.n, clock });
      while (taken.length > MOST_TAKEN) taken.shift();
      append({ "-": stone.n, by: String(by).slice(0, 32), at });
      return { n: stone.n, lat: stone.lat, lon: stone.lon };
    },

    /** For tests: how many stones are standing. */
    size: () => standing.size,
    /** For tests: one stone by number. */
    peek: n => standing.get(n),

    close() {
      if (closed) return;
      closed = true;
    },
  };
}
