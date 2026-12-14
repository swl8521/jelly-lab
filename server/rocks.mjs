import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { eventSeedOf } from "./rockGrade.mjs";
import { createJudge } from "./judge.mjs";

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
 * The same clock the page keeps its own mined rocks gone by (`REGROW_MS` in
 * `src/shared/mining.ts`), so the two sides of a rock disappear and return
 * together.
 *
 * **One clock for every grade** (2026-12-14, 3단계). It used to be four - the
 * rarer the rock the longer the Moon took to replace it (2026-12-12 결정) -
 * and that cannot stand now that the grade is a secret: a hole that lasts
 * twelve hours is a hole with a legendary rock in it, and the page would
 * have to be told which one it was holding to keep it. So every rock is gone
 * for two hours, and what it was stays unknowable until the analysis says.
 */
export const REGROW_MS = 2 * 60 * 60_000;
/** The file this register is written in. A file from before is not read. */
const FORMAT = 2;
/** At most this many ids in one claim; a press cannot take more than a few. */
export const MOST_CLAIMED = 200;
/** How long the register waits before writing itself out. */
const SAVE_AFTER_MS = 5_000;

export function createRocks(options = {}) {
  const file = resolve(options.file ?? "data/rocks.json");
  const now = options.now ?? (() => Date.now());
  const saveAfterMs = options.saveAfterMs ?? SAVE_AFTER_MS;
  const life = options.life ?? EVENT_INTERVAL_MS;
  const regrow = options.regrow ?? REGROW_MS;
  /** Who says what a rock is. The register only needs to know which are shared. */
  const judge = options.judge ?? createJudge();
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
    // A file written before the grades moved behind the key holds claims on
    // rocks that are not rare any more, and no claim on rocks that now are.
    // There is nothing to convert: the Moon it describes does not exist.
    const claims = read?.format === FORMAT ? read.taken : [];
    if (read?.format !== FORMAT) console.log("rocks: 판정 키 이전의 선점 기록을 비웁니다");
    for (const row of Array.isArray(claims) ? claims : []) {
      if (!judge.isPrized(row?.id) || held.has(row.id)) continue;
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
      format: FORMAT,
      version,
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
    // Rare rocks grow back, so a claim is only ever held for a while.
    let freed = false;
    for (const [id, entry] of held) {
      if (clock - entry.at < regrow) continue;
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
      if (!judge.isPrized(id)) continue;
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
