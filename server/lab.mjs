import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createHmac, randomBytes } from "node:crypto";
import { gradeOf } from "./rockGrade.mjs";

/**
 * The analysis lab: what a rock turns out to be, and how long that takes.
 *
 * A rock comes out of the ground as an **unidentified sample**. What it is
 * is not in the page's hands at all - the sample is handed to this register,
 * it sits in a queue, a slot takes it for half a minute or so, and only then
 * does the grade come back.
 *
 * **Why the server holds the clock.** The analysis has to run while the
 * browser is shut (2026-12-14 사용자 기획: 오프라인 분석 가능), and a page
 * that keeps its own timestamps is a page whose clock can be wound forward.
 * So the times live here and the page is told what they are, exactly as the
 * creatures work.
 *
 * What is **not** here yet: the wallet and the upgrade levels. Those are
 * still the page's, so the slots and the speed arrive as numbers from the
 * page and this clamps them to the table below. A client that lies about its
 * upgrades analyses its own rocks faster and nobody else's - there is no
 * ranking left to inflate - and the next step of the plan moves the wallet
 * over. See `docs/SAMPLE_ANALYSIS.md`.
 */

/** How many unidentified samples one lab can hold, queue and slots together. */
export const MOST_HELD = 100;
/** How many finished results can wait to be collected. */
export const MOST_DONE = 200;
/** The most slots any upgrade can reach, whatever the page says. */
export const MOST_SLOTS = 12;
/** The least a sample can take, as a share of its plain time. */
export const QUICKEST = 0.4;
/** The first sample a lab ever analyses, so nobody waits to learn the game. */
export const FIRST_MS = 3_000;
/** What an analysis takes, before the lab's own speed is applied. */
export const PLAIN_MIN_MS = 30_000;
export const PLAIN_MOST_MS = 60_000;
/**
 * How long an untouched lab is kept before it is forgotten.
 *
 * As long as the cookie that names it (`server/shared-api.mjs`), so the two
 * do not disagree: a browser whose token is still good must not come back to
 * find its samples swept.
 */
export const KEEP_MS = 400 * 24 * 60 * 60_000;
/**
 * How long a lab that holds nothing is kept.
 *
 * A crawler that asks once is given a token like anybody, and the next thing
 * it asks makes a row. A row with no sample, no result and no name of its
 * own is that and nothing else, so it is not kept for a year.
 */
export const KEEP_EMPTY_MS = 7 * 24 * 60 * 60_000;
/** How long the register waits before writing itself out. */
const SAVE_AFTER_MS = 5_000;

function hash(text) {
  let value = 2166136261;
  for (const letter of text) value = Math.imul(value ^ letter.charCodeAt(0), 16777619) >>> 0;
  return value;
}

/**
 * How long this rock takes to analyse, in milliseconds.
 *
 * From the id, so the same rock takes the same time however often it is
 * asked about, and so two samples in one batch do not finish together in a
 * block. Thirty seconds to a minute, less what the lab's speed takes off.
 */
export function analysisMs(id, speed = 1, first = false) {
  const plain = first ? FIRST_MS
    : PLAIN_MIN_MS + (hash(`${id}:analysis`) % (PLAIN_MOST_MS - PLAIN_MIN_MS + 1));
  return Math.max(1_000, Math.round(plain * speed));
}

/** An id this register will take: the page's own rock ids, and nothing else. */
function readable(id) {
  return typeof id === "string" && id.length <= 40
    && (/^\d+:\d+\/\d+$/.test(id) || /^e:\d+\/\d+$/.test(id));
}

export function createLab(options = {}) {
  const file = resolve(options.file ?? "data/lab.json");
  const now = options.now ?? (() => Date.now());
  const saveAfterMs = options.saveAfterMs ?? SAVE_AFTER_MS;
  const keepMs = options.keepMs ?? KEEP_MS;
  const keepEmptyMs = options.keepEmptyMs ?? KEEP_EMPTY_MS;
  const mostHeld = options.mostHeld ?? MOST_HELD;
  /** key -> lab. The key is a keyed hash of the browser's token. */
  const labs = new Map();
  let secret = options.secret ?? process.env.JELLY_LAB_SECRET ?? "";
  let saveTimer = null;
  let closed = false;

  try {
    const read = JSON.parse(readFileSync(file, "utf8"));
    if (typeof read?.secret === "string" && read.secret.length >= 32 && !secret) secret = read.secret;
    for (const row of Array.isArray(read?.labs) ? read.labs : []) {
      const one = readLab(row);
      if (one) labs.set(one.key, one);
    }
  } catch {
    // Nothing written yet: every lab is empty.
  }

  // The same reason the creatures keep one: without it every browser's lab
  // would be handed to a different key after a restart.
  if (!secret) secret = randomBytes(32).toString("hex");

  /** One stored lab, or null if the file holds something that is not one. */
  function readLab(row) {
    const key = typeof row?.key === "string" ? row.key.slice(0, 64) : "";
    if (!key) return null;
    const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
    const running = (Array.isArray(row.running) ? row.running : [])
      .filter(one => readable(one?.id))
      .map(one => ({ id: one.id, startedAt: count(one.startedAt), endsAt: count(one.endsAt) }));
    return {
      key,
      queue: (Array.isArray(row.queue) ? row.queue : []).filter(readable).slice(0, mostHeld),
      running: running.slice(0, MOST_SLOTS),
      done: (Array.isArray(row.done) ? row.done : [])
        .filter(one => readable(one?.id))
        .map(one => ({ id: one.id, grade: gradeOf(one.id), at: count(one.at) }))
        .slice(-MOST_DONE),
      learned: row.learned === true,
      seen: count(row.seen),
    };
  }

  function writeNow() {
    if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
    const body = JSON.stringify({
      format: 1,
      saved: now(),
      // Keys the browser tokens so a copy of this file is not a pile of
      // cookies. Nothing else about anybody is in here.
      secret,
      labs: [...labs.values()],
    });
    try {
      mkdirSync(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, body, "utf8");
      renameSync(temp, file);
    } catch (trouble) {
      console.error("lab: 기록을 저장하지 못했습니다", trouble);
    }
  }

  function later() {
    if (closed || saveTimer !== null) return;
    saveTimer = setTimeout(() => { saveTimer = null; writeNow(); }, saveAfterMs);
    saveTimer.unref?.();
  }

  function keyOf(token) {
    return createHmac("sha256", secret).update(String(token)).digest("base64url").slice(0, 32);
  }

  /**
   * A lab that holds nothing and is named by nothing.
   *
   * `codeHash` is what an explorer code leaves behind; there are none yet,
   * and a row that has one is never empty once there are.
   */
  function nothingIn(one) {
    return one.queue.length === 0 && one.running.length === 0 && one.done.length === 0
      && one.learned !== true && !one.codeHash;
  }

  /** Forgets the labs nobody has opened in a long time. */
  function tick() {
    const at = now();
    for (const [key, one] of labs) {
      if (at - one.seen > (nothingIn(one) ? Math.min(keepEmptyMs, keepMs) : keepMs)) labs.delete(key);
    }
  }

  function labOf(token) {
    const key = keyOf(token);
    let one = labs.get(key);
    if (!one) {
      one = { key, queue: [], running: [], done: [], learned: false, seen: now() };
      labs.set(key, one);
    }
    return one;
  }

  /** How many slots and how fast, as the page says, inside what is possible. */
  function limits(options = {}) {
    const slots = Math.max(1, Math.min(MOST_SLOTS, Math.floor(Number(options.slots) || 0) || 5));
    const speed = Math.max(QUICKEST, Math.min(1, Number(options.speed) || 1));
    return { slots, speed };
  }

  /**
   * Runs the lab forward to now.
   *
   * A slot that frees while nobody is looking starts the next sample **at
   * the moment it freed**, not when somebody came back: a queue of twenty
   * left overnight is twenty results in the morning, which is what offline
   * analysis means.
   */
  function advance(one, at, slots, speed) {
    let moved = false;
    for (;;) {
      one.running.sort((a, b) => a.endsAt - b.endsAt);
      const first = one.running[0];
      if (first && first.endsAt <= at) {
        one.running.shift();
        one.done.push({ id: first.id, grade: gradeOf(first.id), at: first.endsAt });
        one.learned = true;
        if (one.done.length > MOST_DONE) one.done.splice(0, one.done.length - MOST_DONE);
        // The freed slot takes the next sample at the moment it freed.
        if (one.queue.length > 0 && one.running.length < slots) {
          const id = one.queue.shift();
          one.running.push({ id, startedAt: first.endsAt, endsAt: first.endsAt + analysisMs(id, speed, false) });
        }
        moved = true;
        continue;
      }
      if (one.running.length < slots && one.queue.length > 0) {
        const id = one.queue.shift();
        const takes = analysisMs(id, speed, !one.learned && one.running.length === 0 && one.done.length === 0);
        one.running.push({ id, startedAt: at, endsAt: at + takes });
        moved = true;
        continue;
      }
      return moved;
    }
  }

  /** What one lab looks like from outside: no keys, no hashes. */
  function shown(one, at, slots) {
    return {
      now: at,
      slots,
      held: one.queue.length + one.running.length,
      mostHeld,
      queued: one.queue.length,
      running: one.running.map(sample => ({ id: sample.id, startedAt: sample.startedAt, endsAt: sample.endsAt })),
      // The grade is the whole answer, so it is sent only once the analysis
      // is over. A sample still in a slot says nothing but its id.
      done: one.done.map(sample => ({ id: sample.id, grade: sample.grade, at: sample.at })),
    };
  }

  return {
    /**
     * What this browser's lab is doing, run forward to now.
     *
     * `slots` and `speed` are the page's upgrades; they are clamped here.
     */
    state(token, options = {}) {
      tick();
      const { slots, speed } = limits(options);
      const one = labOf(token);
      const at = now();
      one.seen = at;
      advance(one, at, slots, speed);
      later();
      return shown(one, at, slots);
    },

    /**
     * Hands the lab what has just been mined.
     *
     * Says which ids it took: a full lab takes none, and an id it cannot
     * read is not an id. The page keeps what was refused in the ground.
     */
    deposit(token, ids, options = {}) {
      tick();
      const { slots, speed } = limits(options);
      const one = labOf(token);
      const at = now();
      one.seen = at;
      const taken = [];
      const held = new Set([...one.queue, ...one.running.map(sample => sample.id)]);
      for (const id of Array.isArray(ids) ? ids.slice(0, mostHeld) : []) {
        if (!readable(id) || held.has(id)) continue;
        if (one.queue.length + one.running.length >= mostHeld) break;
        one.queue.push(id);
        held.add(id);
        taken.push(id);
      }
      advance(one, at, slots, speed);
      later();
      return { taken, ...shown(one, at, slots) };
    },

    /**
     * Collects finished results, and hands them over once.
     *
     * `ids` collects those; `all` collects everything finished. What comes
     * back is what the page may write into its own records - and the grade
     * in it was worked out here, from the rock's id.
     */
    collect(token, { ids, all = false } = {}, options = {}) {
      tick();
      const { slots, speed } = limits(options);
      const one = labOf(token);
      const at = now();
      one.seen = at;
      advance(one, at, slots, speed);
      const wanted = all ? null : new Set(Array.isArray(ids) ? ids : []);
      const given = [];
      one.done = one.done.filter(sample => {
        if (wanted && !wanted.has(sample.id)) return true;
        given.push(sample);
        return false;
      });
      later();
      return { collected: given, ...shown(one, at, slots) };
    },

    /**
     * An empty lab, for a browser that has no token yet.
     *
     * It is given one with this answer, so the next ask is a real lab. A
     * record is not made here: a crawler asking once must not leave one.
     */
    empty(options = {}) {
      const { slots } = limits(options);
      return {
        now: now(), slots, held: 0, mostHeld, queued: 0, running: [], done: [],
      };
    },

    /** For tests: how many labs are held. */
    size: () => labs.size,
    /** For tests: one lab by its browser token. */
    peek: token => labs.get(keyOf(token)),

    close() {
      if (closed) return;
      closed = true;
      writeNow();
    },
  };
}
