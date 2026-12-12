import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { eventSeedOf, gradeOf, isPrized } from "./rockGrade.mjs";

/**
 * Who took which rare rock, for the whole Moon.
 *
 * Plain material is nobody's business but the browser that mined it. Rare and
 * above is one rock, once: the room decides who got there first, and everyone
 * else is told it is gone. The whole register is small enough to hand over as
 * it stands - the Moon holds about 11,700 rare rocks in all - so a client asks
 * for everything once and then only for what changed.
 */

/** A pile of rare rocks drops this often and stands exactly as long. */
export const EVENT_INTERVAL_MS = 30 * 60_000;
/**
 * How long a rock stays somebody's before it grows back for everyone.
 *
 * The same clocks the page keeps its own mined rocks gone by (`REGROW_MS` in
 * `src/shared/mining.ts`), so the two sides of a rock disappear and return
 * together. The rarer the grade the longer the Moon takes to replace it; the
 * register only ever holds rare and above, but common is here so the two
 * tables can be read side by side. Without it the Moon's 11,664 rare rocks
 * would simply run out.
 */
export const REGROW_MS = {
  common: 2 * 60 * 60_000,
  rare: 3 * 60 * 60_000,
  hero: 5 * 60 * 60_000,
  legendary: 12 * 60 * 60_000,
};
/** At most this many ids in one claim; a press cannot take more than a few. */
export const MOST_CLAIMED = 200;
/** How long the register waits before writing itself out. */
const SAVE_AFTER_MS = 5_000;

export function createRocks(options = {}) {
  const file = resolve(options.file ?? "data/rocks.json");
  const now = options.now ?? (() => Date.now());
  const saveAfterMs = options.saveAfterMs ?? SAVE_AFTER_MS;
  const life = options.life ?? EVENT_INTERVAL_MS;
  // A number holds every grade for the same time; tests use it to run fast.
  const regrow = typeof options.regrow === "number"
    ? { common: options.regrow, rare: options.regrow, hero: options.regrow, legendary: options.regrow }
    : { ...REGROW_MS, ...options.regrow };
  const nextSeed = options.seed ?? (() => Math.floor(Math.random() * 1_000_000_000));
  /** id -> { version, at, by }: the version is what makes a delta possible. */
  const held = new Map();
  let events = [];
  let version = 0;
  /** The version at which something was last let go, so a delta cannot miss it. */
  let freedAt = 0;
  let saveTimer = null;
  let closed = false;

  try {
    const read = JSON.parse(readFileSync(file, "utf8"));
    version = Number.isSafeInteger(read?.version) && read.version > 0 ? read.version : 0;
    for (const row of Array.isArray(read?.taken) ? read.taken : []) {
      if (!isPrized(row?.id) || held.has(row.id)) continue;
      held.set(row.id, { version: Number(row.version) || 1, at: Number(row.at) || 0, by: String(row.by ?? "") });
    }
    for (const row of Array.isArray(read?.events) ? read.events : []) {
      if (Number.isSafeInteger(row?.seed) && Number.isFinite(row?.endsAt)) events.push({ seed: row.seed, endsAt: row.endsAt });
    }
    version = Math.max(version, ...[...held.values()].map(entry => entry.version));
  } catch {
    // Nothing written yet, or nothing readable: an empty Moon is the same start.
  }

  function writeNow() {
    if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
    const body = JSON.stringify({
      version: 1,
      saved: now(),
      taken: [...held].map(([id, entry]) => ({ id, version: entry.version, at: entry.at, by: entry.by })),
      events,
    });
    try {
      mkdirSync(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, body, "utf8");
      renameSync(temp, file);
    } catch (trouble) {
      console.error("rocks: 기록을 저장하지 못했습니다", trouble);
    }
  }

  function later() {
    if (closed || saveTimer !== null) return;
    saveTimer = setTimeout(() => { saveTimer = null; writeNow(); }, saveAfterMs);
    saveTimer.unref?.();
  }

  /**
   * Keeps one pile standing, and forgets the rocks of piles that have gone.
   *
   * An event rock only exists while its pile does, so holding on to who took
   * one would grow the register without end. Ordinary rocks are a fixed set
   * and stay.
   */
  function tick() {
    const clock = now();
    // Rare rocks grow back, so a claim is only ever held for a while - and the
    // rarer the rock, the longer that while is.
    let freed = false;
    for (const [id, entry] of held) {
      if (clock - entry.at < regrow[gradeOf(id)]) continue;
      held.delete(id);
      freed = true;
    }
    if (freed) { freedAt = ++version; later(); }
    const standing = events.filter(event => event.endsAt > clock);
    if (standing.length !== events.length) {
      const gone = new Set(events.filter(event => event.endsAt <= clock).map(event => event.seed));
      for (const [id] of held) {
        const seed = eventSeedOf(id);
        if (seed !== null && gone.has(seed)) { held.delete(id); freedAt = version + 1; }
      }
      events = standing;
      version++;
      later();
    }
    if (!events.length) {
      events = [{ seed: nextSeed(), endsAt: clock + life }];
      version++;
      later();
    }
  }

  /** The register as a client needs it: everything, or only what is new to it. */
  function since(mark) {
    tick();
    // A delta can only add, so a client that missed a rock growing back is
    // handed the register whole rather than left holding one that is there.
    const full = !Number.isSafeInteger(mark) || mark <= 0 || mark > version || mark < freedAt;
    const taken = full
      ? [...held.keys()]
      : [...held].filter(([, entry]) => entry.version > mark).map(([id]) => id);
    return { version, full, taken, events: events.map(event => ({ ...event })) };
  }

  /**
   * First come, first served.
   *
   * Ids that are nobody's business - plain material, or a pile that is no
   * longer standing - are simply not answered for: the page keeps its own
   * common rocks either way, and claiming a rock of a pile that has gone is
   * a claim on nothing.
   */
  function claim(ids, by = "") {
    tick();
    const granted = [];
    const denied = [];
    const standing = new Set(events.map(event => event.seed));
    for (const id of Array.isArray(ids) ? ids.slice(0, MOST_CLAIMED) : []) {
      if (!isPrized(id)) continue;
      const seed = eventSeedOf(id);
      if (seed !== null && !standing.has(seed)) continue;
      const mine = held.get(id);
      if (!mine) {
        held.set(id, { version: ++version, at: now(), by });
        granted.push(id);
      } else if (mine.by && mine.by === by) {
        granted.push(id);
      } else {
        denied.push(id);
      }
    }
    if (granted.length) later();
    return { version, granted, denied };
  }

  return {
    since,
    claim,
    /** For tests and for the page's own counting. */
    size: () => held.size,
    close() {
      if (closed) return;
      closed = true;
      writeNow();
    },
  };
}
