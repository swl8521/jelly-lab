import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createHmac, randomBytes } from "node:crypto";
import { eventSeedAt, eventSeedOf, regionOf } from "./rockGrade.mjs";
import { createJudge } from "./judge.mjs";
import { hashCode, makeCode, normaliseCode } from "./explorerCode.mjs";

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
 * **The record is here too, and it is the original rather than a backup**
 * (2026-12-14 사용자 결정). The wallet, the catalog, the region tallies and
 * the two upgrade ladders live in this register's `record`; the page keeps a
 * copy in `localStorage` and draws it, but what is true is what is here. It
 * has to be: an explorer code restores a record onto a browser that has
 * never held it, and there is nothing to restore if the numbers were only
 * ever in the browser that left.
 *
 * So the only ways the wallet moves are the two this register performs:
 * {@link LabRegister.collect} pays for a finished analysis, and
 * {@link LabRegister.upgrade} spends on a ladder. A number sent in by a page
 * is never written. The grade is worked out from the rock's id here, and so
 * is which specimen it was and which region it came from.
 *
 * **A row is named by an id, not by a browser.** `owners` maps the keyed
 * hash of a browser token to the id of the row it opens, so a phone and a
 * desktop can hold the same record and a lost cookie is not a lost record -
 * see `docs/SAMPLE_ANALYSIS.md`. The code itself is kept only as a hash.
 */

/**
 * The two upgrade ladders, as the page shows them.
 *
 * The same tables as `src/shared/mining.ts`, because the buying happens here
 * now: the page draws the costs and this takes the rocks. `lab.test.mjs`
 * holds the two to each other so neither can drift alone.
 */
export const BASE_SLOTS = 5;
export const LAB_SLOT_TIERS = [
  { cost: 300, slots: 6 },
  { cost: 700, slots: 7 },
  { cost: 1_400, slots: 8 },
  { cost: 2_500, slots: 10 },
  { cost: 4_000, slots: 12 },
];
export const LAB_SPEED_TIERS = [
  { cost: 250, speed: 0.9 },
  { cost: 600, speed: 0.8 },
  { cost: 1_200, speed: 0.7 },
  { cost: 2_200, speed: 0.55 },
  { cost: 3_500, speed: 0.4 },
];
/** What a prized sample pays when it is collected. */
export const PRIZE_ROCKS = { rare: 10, hero: 50, legendary: 400 };
/** The four kinds a grade's row needs before it is whole. */
const KINDS = ["basalt", "anorthosite", "breccia", "glass"];
const GRADES = ["common", "rare", "hero", "legendary"];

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
/**
 * The file this register writes.
 *
 * 1: one row a browser, named by the browser's token. 2: rows with ids of
 * their own, `owners`, and the record. 3: the grades moved behind the
 * judge's key, so nothing written before it can be read.
 */
const FORMAT = 3;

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

/** The grades whose four kinds have all been found. A row stays whole. */
export function wholeGrades(collection) {
  return GRADES.filter(grade => KINDS.every(kind => (collection[`${kind}:${grade}`] ?? 0) > 0));
}

/** How many samples this record runs at once: its ladder, plus the catalog's. */
export function slotsOf(record) {
  const bought = record.labSlots > 0 ? LAB_SLOT_TIERS[record.labSlots - 1].slots : BASE_SLOTS;
  const whole = wholeGrades(record.collection);
  return Math.min(MOST_SLOTS, bought + (whole.includes("common") ? 1 : 0));
}

/** What an analysis takes here, as a share of the plain time. */
export function speedOf(record) {
  let share = record.labSpeed > 0 ? LAB_SPEED_TIERS[record.labSpeed - 1].speed : 1;
  const whole = wholeGrades(record.collection);
  if (whole.includes("hero")) share *= 0.9;
  if (whole.includes("legendary")) share *= 0.9;
  return Math.max(QUICKEST, Number(share.toFixed(3)));
}

/** An id this register will take: the page's own rock ids, and nothing else. */
function readable(id) {
  return typeof id === "string" && id.length <= 40
    && (/^\d+:\d+\/\d+$/.test(id) || /^e:\d+\/\d+$/.test(id));
}

/**
 * Whether a rock could have come out of the ground just now.
 *
 * Every rock of a pile is rare by its id alone, so without this an `e:` id
 * is a rare rock anybody could write out by hand, as many as they liked.
 * The pile register used to say which seeds were standing (`server/rocks.mjs`,
 * gone with the claims in 5단계); the seed is the half hour itself now, so
 * the question is only whether that half hour is this one. The one before it
 * is allowed as well: a press lands at the turn of the window, and a browser's
 * clock is its own.
 *
 * Ordinary rocks are not placed in time and are always takeable.
 */
function standing(id, at) {
  const seed = eventSeedOf(id);
  if (seed === null) return true;
  const turn = eventSeedAt(at);
  return seed === turn || seed === turn - 1;
}

export function createLab(options = {}) {
  const file = resolve(options.file ?? "data/lab.json");
  const now = options.now ?? (() => Date.now());
  const saveAfterMs = options.saveAfterMs ?? SAVE_AFTER_MS;
  const keepMs = options.keepMs ?? KEEP_MS;
  const keepEmptyMs = options.keepEmptyMs ?? KEEP_EMPTY_MS;
  /**
   * Who says what a sample turned out to be.
   *
   * The grade is worked out from the rock's id with a key this register does
   * not hold (`server/judge.mjs`), which is what the wait in front of a
   * result is for: before 2026-12-14 the page could roll the same hash.
   */
  const judge = options.judge ?? createJudge();
  const mostHeld = options.mostHeld ?? MOST_HELD;
  /** id -> lab. The id is the row's own name and belongs to no browser. */
  const labs = new Map();
  /**
   * The keyed hash of a browser token -> the id of the row it opens.
   *
   * Many to one on purpose: a phone and a desktop that have both been given
   * the same explorer code both point here at one record, and share it.
   */
  const owners = new Map();
  let secret = options.secret ?? process.env.JELLY_LAB_SECRET ?? "";
  let saveTimer = null;
  let closed = false;

  try {
    const read = JSON.parse(readFileSync(file, "utf8"));
    if (typeof read?.secret === "string" && read.secret.length >= 32 && !secret) secret = read.secret;
    /**
     * A file from before the grades went behind the key is not read.
     *
     * Every catalog row in it says a kind and a grade, and the grades have
     * all just changed: a record written then describes a Moon that no
     * longer exists, and there is no honest way to convert it
     * (2026-12-14 사용자 결정 — "기존 기록 모두 초기화 해도 상관없음").
     * The token keys and the explorer codes go with it: they named rows that
     * are not there any more.
     */
    const rows = read?.format === FORMAT ? read.labs : [];
    if (read?.format !== FORMAT) console.log("lab: 판정 키 이전의 기록을 비웁니다");
    for (const row of Array.isArray(rows) ? rows : []) {
      const one = readLab(row);
      if (one) labs.set(one.id, one);
    }
    // A file from before the rows had ids of their own (`format: 1`) is read
    // as one row a browser, which is what it was: the key becomes the id and
    // the browser that wrote it is its first owner. No migration step.
    const told = rows.length === 0 ? {} : read?.owners;
    if (told && typeof told === "object") {
      for (const [key, id] of Object.entries(told)) {
        if (typeof id === "string" && labs.has(id)) owners.set(key.slice(0, 64), id);
      }
    } else {
      for (const id of labs.keys()) owners.set(id, id);
    }
  } catch {
    // Nothing written yet: every lab is empty.
  }

  // The same reason the creatures keep one: without it every browser's lab
  // would be handed to a different key after a restart.
  if (!secret) secret = randomBytes(32).toString("hex");

  /** A record with nothing in it: what a row starts with. */
  function freshRecord() {
    return { rocks: 0, lifetime: 0, collection: {}, regions: {}, labSlots: 0, labSpeed: 0 };
  }

  /**
   * One stored record, read strictly.
   *
   * A row written before the record moved here has none, and reads as empty:
   * the page seeds it once from its own copy ({@link LabRegister.seed}).
   */
  function readRecord(value) {
    const record = freshRecord();
    if (!value || typeof value !== "object") return record;
    const count = (one) => Number.isSafeInteger(one) && one >= 0 ? one : 0;
    record.rocks = count(value.rocks);
    record.lifetime = Math.max(count(value.lifetime), record.rocks);
    if (value.collection && typeof value.collection === "object") {
      for (const grade of GRADES) for (const kind of KINDS) {
        const held = count(value.collection[`${kind}:${grade}`]);
        if (held > 0) record.collection[`${kind}:${grade}`] = held;
      }
    }
    if (value.regions && typeof value.regions === "object") {
      for (const [key, held] of Object.entries(value.regions)) {
        if (/^\d+:\d+$/.test(key) && count(held) > 0) record.regions[key] = count(held);
      }
    }
    record.labSlots = Math.min(LAB_SLOT_TIERS.length, count(value.labSlots));
    record.labSpeed = Math.min(LAB_SPEED_TIERS.length, count(value.labSpeed));
    return record;
  }

  /** One stored lab, or null if the file holds something that is not one. */
  function readLab(row) {
    // `key` is what a `format: 1` file called the same thing.
    const id = typeof row?.id === "string" ? row.id.slice(0, 64)
      : typeof row?.key === "string" ? row.key.slice(0, 64) : "";
    if (!id) return null;
    const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
    const running = (Array.isArray(row.running) ? row.running : [])
      .filter(one => readable(one?.id))
      .map(one => ({ id: one.id, startedAt: count(one.startedAt), endsAt: count(one.endsAt) }));
    return {
      id,
      codeHash: typeof row.codeHash === "string" && row.codeHash.length <= 64 ? row.codeHash : null,
      record: readRecord(row.record),
      queue: (Array.isArray(row.queue) ? row.queue : []).filter(readable).slice(0, mostHeld),
      running: running.slice(0, MOST_SLOTS),
      done: (Array.isArray(row.done) ? row.done : [])
        .filter(one => readable(one?.id))
        .map(one => ({ id: one.id, grade: judge.gradeOf(one.id), at: count(one.at) }))
        .slice(-MOST_DONE),
      learned: row.learned === true,
      seen: count(row.seen),
    };
  }

  function writeNow() {
    if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
    // Which browser is the only one on a row, so the row can also be written
    // the way a `format: 1` server reads it.
    const alone = new Map();
    for (const [key, id] of owners) alone.set(id, alone.has(id) ? null : key);
    const body = JSON.stringify({
      format: FORMAT,
      saved: now(),
      // Keys the browser tokens so a copy of this file is not a pile of
      // cookies, and keys the explorer codes so a copy is not a pile of
      // those either. Nothing else about anybody is in here.
      secret,
      // `key` is for going back: a server from before this format reads a row
      // by it, and a row with one owner still finds that browser. A row that
      // two browsers share goes back to the first of them.
      labs: [...labs.values()].map(one => ({ ...one, key: alone.get(one.id) ?? one.id })),
      owners: Object.fromEntries(owners),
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

  /** Forgets the labs nobody has opened in a long time, and their owners. */
  function tick() {
    const at = now();
    for (const [id, one] of labs) {
      if (at - one.seen > (nothingIn(one) ? Math.min(keepEmptyMs, keepMs) : keepMs)) labs.delete(id);
    }
    for (const [key, id] of owners) if (!labs.has(id)) owners.delete(key);
  }

  /** A name for a new row: the row's own, and no browser's. */
  function freshId() {
    let id = randomBytes(12).toString("base64url");
    while (labs.has(id)) id = randomBytes(12).toString("base64url");
    return id;
  }

  function labOf(token) {
    const key = keyOf(token);
    const held = owners.get(key);
    const found = held ? labs.get(held) : undefined;
    if (found) return found;
    const one = {
      id: freshId(), codeHash: null, record: freshRecord(),
      queue: [], running: [], done: [], learned: false, seen: now(),
    };
    labs.set(one.id, one);
    owners.set(key, one.id);
    return one;
  }

  /**
   * How many slots and how fast, from the row's own record.
   *
   * It used to come from the page in the query and be clamped here. The
   * record is this register's now, so there is nothing to clamp and nothing
   * to disbelieve.
   */
  function limits(one) {
    return { slots: slotsOf(one.record), speed: speedOf(one.record) };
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
        one.done.push({ id: first.id, grade: judge.gradeOf(first.id), at: first.endsAt });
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
      /**
       * Whether this row has an explorer code. The code itself is not here
       * and cannot be: only its hash is kept.
       */
      named: one.codeHash !== null,
      /** The record, which the page draws and keeps a copy of. */
      record: {
        rocks: one.record.rocks,
        lifetime: one.record.lifetime,
        collection: { ...one.record.collection },
        regions: { ...one.record.regions },
        labSlots: one.record.labSlots,
        labSpeed: one.record.labSpeed,
      },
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
    state(token) {
      tick();
      const one = labOf(token);
      const { slots, speed } = limits(one);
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
    deposit(token, ids) {
      tick();
      const one = labOf(token);
      const { slots, speed } = limits(one);
      const at = now();
      one.seen = at;
      const taken = [];
      const held = new Set([...one.queue, ...one.running.map(sample => sample.id)]);
      for (const id of Array.isArray(ids) ? ids.slice(0, mostHeld) : []) {
        if (!readable(id) || !standing(id, at) || held.has(id)) continue;
        if (one.queue.length + one.running.length >= mostHeld) break;
        one.queue.push(id);
        held.add(id);
        taken.push(id);
        // What a region has ever given is counted as the sample is handed
        // over, so a rock the lab would not take earns the region nothing.
        const region = regionOf(id);
        if (region) one.record.regions[region] = (one.record.regions[region] ?? 0) + 1;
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
    collect(token, { ids, all = false } = {}) {
      tick();
      const one = labOf(token);
      const { slots, speed } = limits(one);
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
      /**
       * Everything found is the finder's.
       *
       * A prized rock used to be asked for at this moment - the room gave it
       * to whoever analysed it first and told everybody else it was gone
       * (`server/rocks.mjs`). The register is gone (2026-12-14, 5단계): a
       * rock belongs to the browser that mined it, and two players finding
       * the same rare rock take one each.
       */
      // Paid for here, because this is the one place a result is handed over
      // and it is handed over once. Read the finished rows before the
      // catalog grows: the row that was already whole is the one that pays.
      const bonus = wholeGrades(one.record.collection).includes("rare") ? 0.1 : 0;
      let paid = 0;
      for (const sample of given) {
        paid += sample.grade === "common" ? 1 : Math.round(PRIZE_ROCKS[sample.grade] * (1 + bonus));
        const specimen = judge.specimenOf(sample.id);
        if (specimen) one.record.collection[specimen] = (one.record.collection[specimen] ?? 0) + 1;
      }
      one.record.rocks += paid;
      // Every rock the Moon has ever paid, prizes included. It only grows.
      one.record.lifetime += paid;
      later();
      // The slots may have just widened - a whole row of the catalog pays in
      // slots - so the answer is drawn with what the record says now.
      return { collected: given, paid, ...shown(one, at, slotsOf(one.record)) };
    },

    /**
     * Buys the next rung of a ladder, with the rocks the record holds.
     *
     * The one way the wallet goes down, as collecting is the one way it goes
     * up. A page that cannot pay is told so rather than refused: it drew the
     * button from a copy that may be a moment behind.
     */
    upgrade(token, which) {
      tick();
      const one = labOf(token);
      const at = now();
      one.seen = at;
      const ladder = which === "slots" ? LAB_SLOT_TIERS : which === "speed" ? LAB_SPEED_TIERS : null;
      if (!ladder) return { bought: false, ...shown(one, at, slotsOf(one.record)) };
      const level = which === "slots" ? one.record.labSlots : one.record.labSpeed;
      const next = ladder[level];
      if (!next || one.record.rocks < next.cost) {
        return { bought: false, ...shown(one, at, slotsOf(one.record)) };
      }
      one.record.rocks -= next.cost;
      if (which === "slots") one.record.labSlots = level + 1;
      else one.record.labSpeed = level + 1;
      // A wider lab starts another sample at once, rather than at the next ask.
      advance(one, at, slotsOf(one.record), speedOf(one.record));
      later();
      return { bought: true, ...shown(one, at, slotsOf(one.record)) };
    },

    /**
     * Fills an empty record once, from numbers handed in.
     *
     * **No page can reach this.** It existed for the browsers that mined
     * before the record moved to the server (4-b단계) and its route was
     * closed on the same day the grades went behind the key: every record
     * started again then, and a page that could hand its old copy up could
     * hand back what had just been cleared. It stays for the tests, which
     * need a record with rocks in it and have no other way to make one.
     *
     * A record that has anything in it at all is not seeded again.
     */
    seed(token, record) {
      tick();
      const one = labOf(token);
      const at = now();
      one.seen = at;
      const { slots, speed } = limits(one);
      const empty = one.record.lifetime === 0 && one.record.rocks === 0
        && Object.keys(one.record.collection).length === 0
        && Object.keys(one.record.regions).length === 0
        && one.record.labSlots === 0 && one.record.labSpeed === 0;
      if (!empty) return { seeded: false, ...shown(one, at, slots) };
      one.record = readRecord(record);
      later();
      advance(one, at, slotsOf(one.record), speedOf(one.record));
      return { seeded: true, ...shown(one, at, slotsOf(one.record)) };
    },

    /**
     * Gives this row an explorer code, or a new one in place of the old.
     *
     * The code is in the answer and nowhere else, ever again: only a keyed
     * hash of it is kept, so this register cannot show somebody their own
     * code a second time. Rotating is therefore the only way to cut off a
     * code that has been seen, and it cuts the old one off at once.
     *
     * Without `rotate` a row that already has one is left alone, so a page
     * asking twice cannot quietly orphan the code its owner wrote down.
     */
    issueCode(token, { rotate = false } = {}) {
      tick();
      const one = labOf(token);
      const at = now();
      one.seen = at;
      if (one.codeHash && !rotate) return { code: null, has: true };
      let code = makeCode();
      // A collision is about one in a million million; rolling again costs
      // nothing and means the answer never hands out a code that opens
      // somebody else's record.
      for (let tries = 0; tries < 10; tries++) {
        const hashed = hashCode(secret, code);
        if (![...labs.values()].some(row => row.codeHash === hashed && row !== one)) break;
        code = makeCode();
      }
      one.codeHash = hashCode(secret, code);
      later();
      return { code, has: true };
    },

    /**
     * Points this browser at the row a code names.
     *
     * Overwriting, not merging: what this browser had is left where it is,
     * because a row with a code of its own has to stay reachable by it. A
     * row with no code is forgotten by {@link KEEP_EMPTY_MS} if it was
     * empty, and kept if it was not.
     *
     * A code that names nothing and a code that is not a code are the same
     * answer, so counting answers tells a guesser nothing.
     */
    restore(token, text) {
      tick();
      const code = normaliseCode(text);
      if (!code) return { ok: false };
      const hashed = hashCode(secret, code);
      const found = [...labs.values()].find(row => row.codeHash === hashed);
      if (!found) return { ok: false };
      const at = now();
      owners.set(keyOf(token), found.id);
      found.seen = at;
      const { slots, speed } = limits(found);
      advance(found, at, slots, speed);
      later();
      return { ok: true, ...shown(found, at, slots) };
    },

    /**
     * An empty lab, for a browser that has no token yet.
     *
     * It is given one with this answer, so the next ask is a real lab. A
     * record is not made here: a crawler asking once must not leave one.
     */
    empty() {
      return {
        now: now(), slots: BASE_SLOTS, named: false, record: freshRecord(),
        held: 0, mostHeld, queued: 0, running: [], done: [],
      };
    },

    /** For tests: how many labs are held. */
    size: () => labs.size,
    /** For tests: one lab by its browser token. */
    peek: token => labs.get(owners.get(keyOf(token))),

    close() {
      if (closed) return;
      closed = true;
      writeNow();
    },
  };
}
