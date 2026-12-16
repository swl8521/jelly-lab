import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { botKeyOf, classify, clientIpOf, confirmHost, isPageRequest } from "./botClass.mjs";
import { apart, between, NEAR_ANTIPODE } from "./moonGeo.mjs";

/**
 * The Moon's creatures: the robots that read this site, as living things.
 *
 * A signal from the Earth's internet reaches the Moon, joins the rock lying
 * there and something wakes up. Every crawler that calls here is one creature
 * standing somewhere on the surface, and everybody sees the same ones in the
 * same places - so the register lives on the server, as the rare rocks do.
 *
 * What it does **not** do is get in the way of a request. `note` classifies
 * nothing and looks nothing up: it copies three fields into a queue and
 * returns, and the work happens on a timer afterwards. A reverse DNS lookup
 * on the way to a page would be hundreds of milliseconds added to somebody's
 * first paint.
 *
 * Time is kept as timestamps, never as a countdown. A creature is always on
 * its way from somewhere to somewhere - that is a **leg** - and the server
 * sends the two ends and the two times, never a position. The page works out
 * where it is from the ratio between them, so two browsers that agree on the
 * clock draw it in the same spot. Nothing ticks here either: the legs are
 * walked forward when somebody asks.
 */

/**
 * How far an answer reaches when a page says where it is looking, in units.
 *
 * **Nothing ever leaves the Moon any more** (2026-12-15 사용자 결정): there is
 * no ceiling on how many creatures may live and nothing expires, so the
 * register grows for ever and the answer cannot be "all of them". A page is
 * told what is within this of the ground it is standing on, which is twice as
 * far as it can see, plus the totals for the board.
 *
 * What is outside it is **not gone** - it is not near. The two are different
 * answers and the page keeps them apart (로드맵 A절 6-다).
 */
export const WITHIN = 200;
/** How many creatures one answer carries at most. */
const MOST_AT_ONCE = 500;
/**
 * How many of the nearest are sent even when none of them is near.
 *
 * A Moon with five creatures on it is a Moon where the circle above is
 * usually empty, and an empty circle is a board with nothing to watch and a
 * page that never draws a creature. So the nearest few come anyway: the
 * circle is what bounds the answer when the Moon is full, and this is what
 * fills it when the Moon is empty.
 */
const LEAST_NEAR = 12;
/**
 * The least time between two visits that count towards growing.
 *
 * A crawler can ask for a page many times a second; growth is meant to
 * measure "keeps coming back", not "came back fast". Real requests are still
 * all counted, separately, as `totalRequests`.
 */
export const GROWTH_GAP_MS = 60_000;
/**
 * How many visits that count each level takes.
 *
 * Kept low on purpose. A small site sees a crawler a few dozen times a day,
 * and with the gap above a robot can earn at most 1,440 a day, so the obvious
 * ladder of 1/10/100/1000/10000 would have left nearly every creature at
 * level one for ever (2026-12-14 사용자 결정). The level is **worked out from
 * `effectiveVisits` when it is read**, never stored, so changing this table
 * re-levels every creature that already exists.
 */
export const LEVELS = [1, 5, 25, 120, 600];
/**
 * How fast a creature crosses the ground, in units a second.
 *
 * 0.3 units a second is 18 units a minute, 180km: a leg between two places on
 * the Moon averages 273 units, so it takes about 15 minutes and never more
 * than 30. At the usual camera height the view is some ten units across, so a
 * creature crosses the screen in well under a minute - which is what makes it
 * read as walking rather than as standing still (2026-12-15 사용자 결정;
 * 로드맵 A절 3-다는 0.2를 권고했고 화면에서 보고 0.3으로 올렸다).
 */
export const SPEED_UNITS_S = 0.3;
/** The shortest a leg may take, so a stone underfoot is not reached at once. */
const LEAST_LEG_MS = 1_000;
/**
 * How many legs a creature walks through to catch up before it gives up.
 *
 * A creature nobody has asked about for days is behind by hundreds of legs,
 * all of them aimed at stones that are long gone. Past this it stands where
 * its last leg ended and sets out again from now.
 */
const CATCH_UP_LEGS = 8;
/**
 * How many of the stones a creature has taken are named in its row.
 *
 * The count is the whole number; these are only the last few, for the line
 * the reading shows. The register never holds the whole list - that is what
 * the gravestones in `data/stones.jsonl` are (로드맵 A절 5).
 */
const MOST_RECENT = 5;
/** How long a confirmed address stays confirmed before it is looked up again. */
const PROOF_MS = 60 * 60_000;
/** How many addresses the proof cache holds, and how many hits the queue does. */
const MOST_PROOFS = 500;
const MOST_QUEUED = 500;
/** How long the register waits before writing itself out. */
const SAVE_AFTER_MS = 5_000;
/** How often the queue is emptied. */
const DRAIN_MS = 250;
/**
 * How many lines of slack the file is allowed before it is written afresh.
 *
 * The file is appended to, a line a change, so a creature that is visited a
 * thousand times leaves a thousand lines of which only the last counts. The
 * reading folds them, and when it has folded away more than this much, the
 * file is written out whole **once, at startup** - never while it is
 * answering.
 */
const SLACK_LINES = 4;
const LEAST_SLACK = 400;
/**
 * How many things that happened are remembered, for the board.
 *
 * The Moon's living is slow - a handful of crawlers a day - so sixty entries
 * is days of history, and a page reads the ones it has not seen by the same
 * revision it reads creatures by. Birth and a level are what cannot be worked
 * out from a creature's timestamps afterwards: the first is in `spawnedAt`,
 * but the page missed it, and when it grew is nowhere once the visit is
 * counted. `woke` is no longer written - nothing sleeps - but rows from
 * before are still read and still shown as the past they are.
 */
export const MOST_EVENTS = 60;

/** What level this many counting visits is worth. */
export function levelOf(visits) {
  let level = 0;
  for (const need of LEVELS) if (visits >= need) level += 1;
  return level;
}

/**
 * How fast this creature wanders, in units a second.
 *
 * From the seed, so the server need not store it and the page need not be
 * told twice. Between about one and three units a minute: the view is some
 * thirty units across, so a creature crosses it in a quarter of an hour and
 * is somewhere else when you come back, without ever darting.
 */
export function speedOf(seed) {
  return 0.02 + ((seed % 1000) / 1000) * 0.03;
}

/**
 * A number from a seed, the same everywhere, in 0 to 1.
 *
 * The same hash as the page's `roll` in `src/shared/creatures.ts`. The page
 * does not need these numbers - it is sent the ends of the leg - but a
 * waypoint drawn from the seed is reproducible, which is what makes it
 * testable and what keeps a restarted server from sending a creature
 * somewhere else.
 */
export function roll(seed, index) {
  let value = (seed ^ (index * 0x9e3779b9)) >>> 0;
  value = Math.imul(value ^ (value >>> 15), 0x85ebca6b) >>> 0;
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35) >>> 0;
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

/**
 * Where this creature wanders to when there is no stone to fetch.
 *
 * Uniform on the sphere - `asin(2u − 1)` rather than a flat latitude - so the
 * poles get only their share, exactly as `spawn()` below does it.
 */
export function waypoint(seed, index) {
  return {
    lat: (Math.asin(2 * roll(seed, index) - 1) * 180) / Math.PI,
    lon: roll(seed, index + 1) * 360 - 180,
  };
}

export function createCreatures(options = {}) {
  const file = resolve(options.file ?? "data/creatures.jsonl");
  /**
   * The whole-file register this one grew out of, read once if it is there.
   *
   * `data/creatures.json` was rewritten entire every few seconds, which stops
   * working somewhere around ten thousand creatures (로드맵 A절 6-나). The old
   * file is **read and left alone** - not deleted - so there is somewhere to
   * go back to.
   */
  const before = options.before ?? file.replace(/\.jsonl$/, ".json");
  const now = options.now ?? (() => Date.now());
  const saveAfterMs = options.saveAfterMs ?? SAVE_AFTER_MS;
  const growthGapMs = options.growthGapMs ?? GROWTH_GAP_MS;
  /** How fast a creature walks, in units a second. Hurried by tests. */
  const speed = options.speed ?? SPEED_UNITS_S;
  /**
   * The nearest stone still standing to a place, or null.
   *
   * Handed in by whoever puts the server together (`server/start.mjs`), so
   * that this register knows nothing about the stones' file or its numbers -
   * only "there is a stone that way". Without it a creature simply wanders.
   */
  const nearestStone = options.nearestStone ?? (() => null);
  /** Takes a stone away, when a creature has walked all the way to it. */
  const takeStone = options.takeStone ?? (() => null);
  /** How far an answer reaches from the place a page says it is looking. */
  const within = options.within ?? WITHIN;
  const lookup = options.lookup;
  const random = options.random ?? Math.random;
  /** botKey -> creature. The key is the service's name, or a keyed hash. */
  const alive = new Map();
  /** Which creatures have changed since the last write. */
  const dirty = new Set();
  /** Which events have happened since the last write. */
  const unwritten = [];
  /** What happened, oldest first: `{ id, botType, what, at, clock }`. */
  const events = [];
  /** `${ip}/${type}` -> { ok, at } or a promise while it is being looked up. */
  const proofs = new Map();
  /** What is waiting to be classified: `{ ip, ua, at }`. */
  const queue = [];
  /** Totals that outlive the creatures, by kind of robot. */
  const past = new Map();
  let clock = 0;
  let counter = 0;
  let secret = options.secret ?? process.env.JELLY_CREATURE_SECRET ?? "";
  /** How many rows the file held, so one thick with slack is written afresh. */
  let readLines = 0;
  let saveTimer = null;
  let drainTimer = null;
  let draining = false;
  let closed = false;

  /** Everything a whole-file register from before this held. */
  function useWhole(read) {
    if (typeof read?.secret === "string" && read.secret.length >= 32 && !secret) secret = read.secret;
    if (Number.isSafeInteger(read?.clock) && read.clock > 0) clock = read.clock;
    if (Number.isSafeInteger(read?.counter) && read.counter > 0) counter = read.counter;
    for (const row of Array.isArray(read?.creatures) ? read.creatures : []) useCreature(row);
    for (const row of Array.isArray(read?.events) ? read.events : []) useEvent(row);
    for (const row of Array.isArray(read?.past) ? read.past : []) usePast(row);
  }

  function useCreature(row) {
    const one = readCreature(row);
    // Last line wins: a creature's newest row is the one that counts, and
    // the ones before it are the slack the reading folds away.
    if (one) alive.set(one.botKey, one);
  }

  function useEvent(row) {
    const what = row?.what;
    if (what !== "born" && what !== "grew" && what !== "woke" && what !== "took") return;
    if (typeof row.id !== "string" || typeof row.botType !== "string") return;
    const stone = Math.floor(Number(row.stone) || 0);
    events.push({
      id: row.id.slice(0, 32),
      botType: row.botType.slice(0, 32),
      what,
      level: Math.max(0, Math.floor(Number(row.level) || 0)),
      at: Math.max(0, Math.floor(Number(row.at) || 0)),
      clock: Math.max(0, Math.floor(Number(row.clock) || 0)),
      ...(stone > 0 ? { stone } : {}),
    });
    while (events.length > MOST_EVENTS) events.shift();
  }

  function usePast(row) {
    if (typeof row?.botType !== "string") return;
    past.set(row.botType, {
      creatures: Math.max(0, Math.floor(Number(row.creatures) || 0)),
      requests: Math.max(0, Math.floor(Number(row.requests) || 0)),
    });
  }

  /**
   * Reads the register back, a line at a time.
   *
   * Three kinds of line and nothing else: `m` the register's own numbers,
   * `c` a creature as it stood when the line was written, `e` something that
   * happened. A line that will not parse is skipped rather than fatal - the
   * last line of an appended file can be half-written when a process dies -
   * and a kind this version does not know is skipped too.
   */
  let found = false;
  let wasWhole = false;
  try {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!line.trim()) continue;
      found = true;
      readLines += 1;
      let row;
      try { row = JSON.parse(line); } catch { continue; }
      if (row?.t === "c") useCreature(row);
      else if (row?.t === "e") useEvent(row);
      // The whole-file register from before this, written where this one
      // keeps its own. Read it and write the file out again in this shape.
      else if (Array.isArray(row?.creatures) || Array.isArray(row?.past)
        || Number.isSafeInteger(row?.format)) {
        useWhole(row);
        wasWhole = true;
      }
      else if (row?.t === "m") {
        if (typeof row.secret === "string" && row.secret.length >= 32 && !secret) secret = row.secret;
        if (Number.isSafeInteger(row.clock) && row.clock > clock) clock = row.clock;
        if (Number.isSafeInteger(row.counter) && row.counter > counter) counter = row.counter;
        for (const kind of Array.isArray(row.past) ? row.past : []) usePast(kind);
      }
    }
  } catch {
    // Nothing written yet: an empty Moon is the same start.
  }
  // Nothing of this register's own, but there may be the one it grew out of.
  if (!found) {
    try { useWhole(JSON.parse(readFileSync(before, "utf8"))); }
    catch { /* 둘 다 없으면 빈 달에서 시작한다 */ }
  }
  // The clock has to stand above every revision in the register, or a page
  // asking for "everything since nothing" would be told about a creature
  // whose revision is zero - that is, about nothing. A row that comes back
  // without one is given the next number.
  for (const one of alive.values()) clock = Math.max(clock, one.revision);
  for (const one of alive.values()) if (one.revision < 1) { clock += 1; one.revision = clock; }
  // The same rule the revisions follow: a saved event must not sit above the
  // clock, or the next thing to happen would take a number a page has
  // already been told it holds.
  for (const one of events) clock = Math.max(clock, one.clock);

  // Without a key there is no identifier for an unconfirmed robot. One is
  // made here and written with the register, because a key that changed on
  // every restart would hatch every scanner as a brand new creature.
  if (!secret) secret = randomBytes(32).toString("hex");
  // A file read with more slack in it than substance is written out afresh -
  // once, here, before anything is answered. And a register that came from
  // the whole-file one before it is written out so that a file exists.
  if (wasWhole) writeWhole();
  else if (readLines > LEAST_SLACK && readLines > (alive.size + events.length) * SLACK_LINES) writeWhole();
  else if (!found && (alive.size > 0 || events.length > 0)) writeWhole();

  /** A stored row, or null if it is not one. Nothing on disk is trusted. */
  function readCreature(row) {
    const botKey = typeof row?.botKey === "string" ? row.botKey.slice(0, 64) : "";
    const botType = typeof row?.botType === "string" ? row.botType.slice(0, 32) : "";
    const id = typeof row?.id === "string" ? row.id.slice(0, 32) : "";
    const lat = Number(row?.spawnLat);
    const lon = Number(row?.spawnLon);
    if (!botKey || !botType || !id) return null;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const count = (value, least = 0) => Math.max(least, Math.floor(Number(value) || 0));
    return {
      id, botKey, botType,
      verified: row.verified === true,
      claimed: row.claimed === true,
      seed: count(row.seed) || 1,
      spawnLat: Math.max(-90, Math.min(90, lat)),
      spawnLon: Math.max(-180, Math.min(180, lon)),
      spawnedAt: count(row.spawnedAt),
      firstSeen: count(row.firstSeen),
      lastSeen: count(row.lastSeen),
      totalRequests: count(row.totalRequests),
      effectiveVisits: count(row.effectiveVisits, 1),
      lastGrowthAt: count(row.lastGrowthAt),
      // Kept as it was found and never read again: sleep is gone, and with
      // it the reason this existed (로드맵 A절 3-바). It stays in the file
      // and in the answer so that a page from before the legs still draws
      // something rather than nothing.
      motion: count(row.motion),
      /** How many waypoints this creature has drawn from its seed. */
      legs: count(row.legs),
      /** How many stones it has picked up, and the last few by number. */
      stones: count(row.stones),
      recent: Array.isArray(row.recent)
        ? row.recent.map(n => Math.floor(Number(n) || 0)).filter(n => n > 0).slice(-MOST_RECENT)
        : [],
      leg: readLeg(row.leg),
      next: readLeg(row.next),
      revision: count(row.revision),
    };
  }

  /** One leg off the disk, or null if it is not one. */
  function readLeg(row) {
    if (!row || typeof row !== "object") return null;
    for (const field of ["fromLat", "fromLon", "toLat", "toLon", "startedAt", "arriveAt"]) {
      if (!Number.isFinite(Number(row[field]))) return null;
    }
    const stone = Number(row.stone);
    return {
      fromLat: Number(row.fromLat),
      fromLon: Number(row.fromLon),
      toLat: Number(row.toLat),
      toLon: Number(row.toLon),
      startedAt: Math.max(0, Math.floor(Number(row.startedAt))),
      arriveAt: Math.max(0, Math.floor(Number(row.arriveAt))),
      stone: Number.isSafeInteger(stone) && stone > 0 ? stone : null,
    };
  }

  /** One line of the register's own numbers. */
  function metaLine() {
    return {
      t: "m",
      saved: now(),
      // Not a credential for anything but the hashes above, and the file is
      // the operator's own. `JELLY_CREATURE_SECRET` overrides it.
      secret,
      clock,
      counter,
      // Read-only from here on: nothing departs, so nothing is added to it.
      // It is carried forward for the creatures that left before 3-c.
      past: [...past].map(([botType, totals]) => ({ botType, ...totals })),
    };
  }

  function lines(rows) {
    return `${rows.map(row => JSON.stringify(row)).join("\n")}\n`;
  }

  /**
   * Writes out what has changed, by adding to the end of the file.
   *
   * Never the whole file: it grows for ever now, and rewriting a growing
   * file every few seconds is the thing this register was moved off
   * (로드맵 A절 6-나). One line for the numbers, one for each creature that
   * changed, one for each thing that happened.
   */
  function writeNow() {
    if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
    if (dirty.size === 0 && unwritten.length === 0) return;
    const rows = [metaLine()];
    for (const key of dirty) {
      const one = alive.get(key);
      if (one) rows.push({ t: "c", ...one });
    }
    for (const one of unwritten) rows.push({ t: "e", ...one });
    dirty.clear();
    unwritten.length = 0;
    try {
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, lines(rows), "utf8");
    } catch (trouble) {
      console.error("creatures: 기록을 저장하지 못했습니다", trouble);
    }
  }

  /**
   * Writes the file afresh, with one line a creature and nothing folded away.
   *
   * **At startup and nowhere else.** A file read with more slack in it than
   * substance is rewritten once, before the server answers anything; while it
   * is answering, the only writing that happens is appending.
   */
  function writeWhole() {
    const rows = [metaLine()];
    for (const one of alive.values()) rows.push({ t: "c", ...one });
    for (const one of events) rows.push({ t: "e", ...one });
    dirty.clear();
    unwritten.length = 0;
    try {
      mkdirSync(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, lines(rows), "utf8");
      renameSync(temp, file);
      readLines = rows.length;
    } catch (trouble) {
      console.error("creatures: 기록을 다시 쓰지 못했습니다", trouble);
    }
  }

  function later() {
    if (closed || saveTimer !== null) return;
    saveTimer = setTimeout(() => { saveTimer = null; writeNow(); }, saveAfterMs);
    saveTimer.unref?.();
  }

  /** Remembers that something changed, so a page can be sent only that. */
  function touch(one) {
    clock += 1;
    one.revision = clock;
    dirty.add(one.botKey);
    later();
  }

  /**
   * Writes down that something happened to a creature.
   *
   * It takes a number off the same clock the revisions come from, so a page
   * reads what it has not seen with the `since` it already sends. Nothing
   * here says who the robot was beyond its kind: an event is `c3 grew`, and
   * the address was never in the register to begin with.
   */
  function happened(what, one, stone = 0, at = now()) {
    clock += 1;
    events.push({
      id: one.id,
      botType: one.botType,
      what,
      level: levelOf(one.effectiveVisits),
      at,
      clock,
      // Only a `took` carries one, and the reading of an old file that has
      // none still reads: the page shows the number when it is there.
      ...(stone > 0 ? { stone } : {}),
    });
    while (events.length > MOST_EVENTS) events.shift();
    unwritten.push(events[events.length - 1]);
    later();
  }

  /**
   * Where a creature is standing now, in latitude and longitude.
   *
   * The server works this out for one thing only - whether a creature is
   * inside the circle a page is asking about. The sway the page draws is not
   * in it: eight kilometres does not decide a two-thousand-kilometre circle.
   */
  function whereNow(one, at) {
    const leg = one.leg;
    if (!leg) return { lat: one.spawnLat, lon: one.spawnLon };
    const span = leg.arriveAt - leg.startedAt;
    const part = span > 0 ? Math.min(1, Math.max(0, (at - leg.startedAt) / span)) : 1;
    return between(
      { lat: leg.fromLat, lon: leg.fromLon },
      { lat: leg.toLat, lon: leg.toLon },
      part,
    );
  }

  /**
   * Whether this address is the service it says it is, asked once an hour.
   *
   * The promise itself is cached while it is in flight, so a crawler arriving
   * ten times in a second is one lookup rather than ten.
   */
  function proven(ip, type, hosts) {
    const key = `${ip}/${type}`;
    const held = proofs.get(key);
    if (held && typeof held.then === "function") return held;
    if (held && now() - held.at < PROOF_MS) return Promise.resolve(held.ok);
    const asking = confirmHost(ip, hosts, lookup).then(ok => {
      proofs.set(key, { ok, at: now() });
      if (proofs.size > MOST_PROOFS) for (const old of [...proofs.keys()].slice(0, proofs.size - MOST_PROOFS)) proofs.delete(old);
      return ok;
    }).catch(() => false);
    proofs.set(key, asking);
    return asking;
  }

  /** Where a leg ends: where the next one starts from. */
  function legEnd(leg) {
    return { lat: leg.toLat, lon: leg.toLon };
  }

  /**
   * One leg: from a place, starting at a time, to wherever it is going next.
   *
   * The destination is one of two things and never a third. If a stone is
   * standing anywhere on the Moon, the nearest one is where it goes, and the
   * number rides along so that arriving is taking. If there is none, it goes
   * to a waypoint drawn from its own seed. That is the whole of the movement:
   * the errand and the wandering are the same mechanism.
   */
  function planLeg(one, from, startedAt, skip = null) {
    const found = nearestStone(from.lat, from.lon, skip);
    let to = null;
    let stone = null;
    if (found && Number.isFinite(found.lat) && Number.isFinite(found.lon)) {
      to = { lat: found.lat, lon: found.lon };
      stone = Number(found.n);
    } else {
      // Not the antipode: the great circle between two opposite points is
      // not one circle, and the page's interpolation divides by its sine.
      // One in forty thousand rolls lands there; it is rolled again.
      for (let tries = 0; tries < 8 && !to; tries += 1) {
        one.legs += 2;
        const spot = waypoint(one.seed, one.legs);
        if (apart(from, spot) <= NEAR_ANTIPODE) to = spot;
      }
      // Eight rolls all on the far side does not happen. A quarter turn east
      // is still an answer, where a NaN would be a creature that vanishes.
      if (!to) to = { lat: from.lat, lon: ((from.lon + 270) % 360) - 180 };
    }
    const away = apart(from, to);
    return {
      fromLat: from.lat,
      fromLon: from.lon,
      toLat: to.lat,
      toLon: to.lon,
      startedAt,
      arriveAt: startedAt + Math.max(LEAST_LEG_MS, Math.round((away / speed) * 1000)),
      stone,
    };
  }

  /**
   * Walks one creature up to now: arriving, setting out, and looking ahead.
   *
   * **A leg that has started is never changed.** The page is told about a
   * creature every half minute at best, so a destination swapped under it
   * would make the creature jump, and a creature that kept re-aiming would
   * read as dithering. A nearer stone waits for the next leg - at most 46
   * minutes (2026-12-15 사용자 결정, 로드맵 A절 3-나).
   */
  function march(one, at, budget = CATCH_UP_LEGS) {
    let changed = false;
    if (!one.leg) {
      one.leg = planLeg(one, { lat: one.spawnLat, lon: one.spawnLon }, at);
      one.next = null;
      changed = true;
    }
    let walked = 0;
    while (at >= one.leg.arriveAt && walked < budget) {
      // Arriving is taking: the stone this leg was aimed at goes now. The
      // count and the last few numbers are the register's own record of it;
      // the gravestone in the stones' file is the first source (A절 5).
      if (one.leg.stone && takeStone(one.leg.stone, one.id, one.leg.arriveAt)) {
        one.stones += 1;
        one.recent.push(one.leg.stone);
        while (one.recent.length > MOST_RECENT) one.recent.shift();
        happened("took", one, one.leg.stone, one.leg.arriveAt);
      }
      const startedAt = one.leg.arriveAt;
      const from = legEnd(one.leg);
      one.leg = one.next && one.next.startedAt === startedAt
        ? one.next
        : planLeg(one, from, startedAt);
      one.next = null;
      changed = true;
      walked += 1;
    }
    if (at >= one.leg.arriveAt) {
      one.leg = planLeg(one, legEnd(one.leg), at);
      one.next = null;
      changed = true;
    }
    // The leg after this one, sent early: a page that hears about the
    // arrival half a minute late would otherwise have nothing to draw in
    // between. It has not started, so replacing it moves nothing.
    const end = legEnd(one.leg);
    const found = nearestStone(end.lat, end.lon, one.leg.stone);
    const wants = found ? Number(found.n) : null;
    if (!one.next || one.next.startedAt !== one.leg.arriveAt || one.next.stone !== wants) {
      one.next = planLeg(one, end, one.leg.arriveAt, one.leg.stone);
      changed = true;
    }
    if (changed) touch(one);
    return changed;
  }

  /** Walks arrivals in time order, including subsequent legs of each creature. */
  function walk(at) {
    // A min-heap keeps catch-up O(N log N), rather than scanning the whole
    // register for every arrival. Registration order only breaks exact ties.
    const pending = [];
    const earlier = (a, b) => a.one.leg.arriveAt < b.one.leg.arriveAt
      || (a.one.leg.arriveAt === b.one.leg.arriveAt && a.order < b.order);
    function push(row) {
      let index = pending.length;
      pending.push(row);
      while (index > 0) {
        const parent = (index - 1) >> 1;
        if (!earlier(row, pending[parent])) break;
        pending[index] = pending[parent];
        index = parent;
      }
      pending[index] = row;
    }
    function pop() {
      const first = pending[0];
      const last = pending.pop();
      if (pending.length) {
        let index = 0;
        while (index * 2 + 1 < pending.length) {
          let child = index * 2 + 1;
          if (child + 1 < pending.length && earlier(pending[child + 1], pending[child])) child += 1;
          if (!earlier(pending[child], last)) break;
          pending[index] = pending[child];
          index = child;
        }
        pending[index] = last;
      }
      return first;
    }
    let order = 0;
    for (const one of alive.values()) {
      if (!one.leg) march(one, at);
      push({ one, order: order++, walked: 0 });
    }
    while (pending.length && pending[0].one.leg.arriveAt <= at) {
      const row = pop();
      march(row.one, row.one.leg.arriveAt, 1);
      row.walked += 1;
      if (row.walked < CATCH_UP_LEGS) push(row);
    }
    // Refresh lookahead only after historical arrivals have been resolved.
    // A creature still overdue after eight legs resumes from its endpoint now.
    for (const one of alive.values()) march(one, at, 0);
  }

  /** Somewhere on the whole Moon, with the poles getting only their share. */
  function spawn() {
    return {
      lat: (Math.asin(2 * random() - 1) * 180) / Math.PI,
      lon: random() * 360 - 180,
    };
  }

  /** One hit, once it is known what made it. */
  async function place(hit) {
    const kind = classify(hit.ua);
    if (!kind) return null;

    let { type } = kind;
    let verified = false;
    let claimed = kind.claimed;
    if (kind.hosts.length > 0) {
      verified = await proven(hit.ip, type, kind.hosts);
      // A claim on Google's name that Google's own DNS will not back is not
      // Google. It is an unknown robot, and it is given an unknown robot's
      // identifier so it cannot join the real one's creature.
      if (!verified) { type = "other"; claimed = false; }
    }
    const botKey = type === "other" ? botKeyOf(secret, hit.ip, hit.ua) : type;
    const at = hit.at;
    const held = alive.get(botKey);

    if (held) {
      held.totalRequests += 1;
      // The same robot on a new address, or one whose claim has just been
      // confirmed: the creature keeps its place and its growth.
      if (verified && !held.verified) held.verified = true;
      held.claimed = claimed;
      if (at - held.lastGrowthAt >= growthGapMs) {
        const was = levelOf(held.effectiveVisits);
        held.effectiveVisits += 1;
        held.lastGrowthAt = at;
        if (levelOf(held.effectiveVisits) !== was) happened("grew", held);
      }
      held.lastSeen = at;
      touch(held);
      return held;
    }

    counter += 1;
    // Where the operator asked for, if this is a hatch rather than real
    // traffic. A crawler never chooses: its place is the Moon's to give.
    const where = hit.where ?? spawn();
    const one = {
      id: `c${counter}`,
      botKey, botType: type, verified, claimed,
      seed: Math.floor(random() * 1_000_000_000) + 1,
      spawnLat: where.lat,
      spawnLon: where.lon,
      spawnedAt: at,
      firstSeen: at,
      lastSeen: at,
      totalRequests: 1,
      effectiveVisits: 1,
      lastGrowthAt: at,
      motion: 0,
      stones: 0,
      recent: [],
      legs: 0,
      leg: null,
      next: null,
      revision: 0,
    };
    alive.set(botKey, one);
    touch(one);
    happened("born", one);
    // It is walking from the moment it stands up: the first answer that
    // carries it carries a leg, so nothing is ever drawn standing still.
    march(one, at);
    return one;
  }

  /** Empties the queue. One at a time, so two hits never race on one key. */
  async function drain() {
    if (draining) return;
    draining = true;
    try {
      while (queue.length > 0) await place(queue.shift());
    } finally {
      draining = false;
    }
  }

  if (options.timer !== false) {
    drainTimer = setInterval(() => { void drain(); }, options.drainMs ?? DRAIN_MS);
    drainTimer.unref?.();
  }

  /** What leaves the server: everything but the identifier and the address. */
  function shown(one) {
    return {
      id: one.id,
      botType: one.botType,
      verified: one.verified,
      claimed: one.claimed,
      level: levelOf(one.effectiveVisits),
      seed: one.seed,
      speed: speedOf(one.seed),
      spawnLat: one.spawnLat,
      spawnLon: one.spawnLon,
      spawnedAt: one.spawnedAt,
      firstSeen: one.firstSeen,
      lastSeen: one.lastSeen,
      totalRequests: one.totalRequests,
      effectiveVisits: one.effectiveVisits,
      motion: one.motion,
      /** How many stones it has taken, and the last few by number. */
      stones: one.stones,
      recent: [...one.recent],
      leg: one.leg ? { ...one.leg } : null,
      next: one.next ? { ...one.next } : null,
      revision: one.revision,
    };
  }

  return {
    /**
     * Puts a request in the queue, and says nothing about it.
     *
     * Everything this does is a field copy and a length check: it is called
     * on every request the server answers, in front of the answer.
     */
    /**
     * Hatches from a request this server never had, at a place of the
     * caller's choosing.
     *
     * For whoever runs the Moon, and for nobody else - `shared-api.mjs`
     * keeps it behind the admin token. It exists because the alternative
     * way to see a birth is to wait for a crawler and then hope it lands
     * within sight: a new creature goes anywhere on a Moon a thousand units
     * round, so the odds of one appearing where somebody is standing are
     * about three in a hundred.
     *
     * Everything else is the real path: the user agent is classified, the
     * address is looked up, and a name that DNS will not back still falls
     * to `other`. Only the place is given.
     */
    hatch(detail = {}) {
      if (closed) return false;

      const ua = detail.userAgent;
      if (typeof ua !== "string" || ua.length < 8) return false;
      const path = typeof detail.path === "string" ? detail.path.split("?")[0] : "/";
      if (!isPageRequest("GET", path)) return false;
      if (queue.length >= MOST_QUEUED) return false;

      const lat = Number(detail.lat);
      const lon = Number(detail.lon);
      const where = Number.isFinite(lat) && Number.isFinite(lon)
        ? { lat: Math.max(-90, Math.min(90, lat)), lon: Math.max(-180, Math.min(180, lon)) }
        : undefined;

      queue.push({
        ip: typeof detail.ip === "string" ? detail.ip : "127.0.0.1",
        ua,
        at: now(),
        where,
      });
      return true;
    },

    note(request) {
      if (closed) return;
      const url = request?.url ?? "";
      const path = url.startsWith("/") ? url.split("?")[0] : "";
      if (!isPageRequest(request?.method, path)) return;
      const ua = request.headers?.["user-agent"];
      if (typeof ua !== "string" || ua.length < 8) return;
      // A flood is dropped rather than queued: the queue is memory, and a
      // robot that is refused one visit out of five still grows.
      if (queue.length >= MOST_QUEUED) return;
      queue.push({ ip: clientIpOf(request), ua, at: now() });
    },

    /**
     * What a page may see from where it is standing, and the server's clock.
     *
     * `view` is where it is looking, and when it is given the answer is
     * **what is near**: every creature within `within` of that place, whole
     * every time. A register with no ceiling cannot hand over everything, and
     * a page that was sent only the changes would keep drawing a creature it
     * stopped hearing about long after that creature walked away.
     *
     * Without a view it is the old answer - what has changed since `since` -
     * which is what the admin path and the tests ask for.
     *
     * The page needs the clock because every position is worked out from it:
     * a browser whose own clock is two minutes out would otherwise draw every
     * creature somewhere else.
     */
    since(version, view = null) {
      const at = now();
      walk(at);
      const from = Number.isSafeInteger(version) && version > 0 ? version : 0;
      const near = view && Number.isFinite(view.lat) && Number.isFinite(view.lon) ? view : null;
      const reach = near && Number.isFinite(view.within)
        ? Math.max(1, Math.min(600, view.within))
        : within;
      let rows = [];
      if (near) {
        // Nearest first, so what is cut is always what is furthest away.
        const sorted = [...alive.values()]
          .map(one => ({ one, away: apart(near, whereNow(one, at)) }))
          .sort((first, second) => first.away - second.away);
        rows = sorted
          .filter((row, index) => index < LEAST_NEAR || row.away <= reach)
          .slice(0, MOST_AT_ONCE)
          .map(row => shown(row.one));
      } else {
        for (const one of alive.values()) {
          if (one.revision <= from) continue;
          rows.push(shown(one));
          if (rows.length >= MOST_AT_ONCE) break;
        }
      }
      const kinds = new Map();
      for (const one of alive.values()) {
        const totals = kinds.get(one.botType) ?? { alive: 0, requests: 0 };
        kinds.set(one.botType, {
          alive: totals.alive + 1,
          requests: totals.requests + one.totalRequests,
        });
      }
      return {
        clock,
        now: at,
        // What is near is the whole of what is near: the page replaces its
        // Moon rather than adding to it, and so lets go of what walked away.
        whole: from === 0 || Boolean(near),
        // The history is a patch even when the creatures are not: a page
        // that threw away what it holds on every reply would show an empty
        // board for ever after its first one.
        wholeEvents: from === 0,
        creatures: rows,
        // Nothing ever leaves the Moon now. The field stays so that a page
        // from before this still reads the answer.
        gone: [],
        events: events.filter(one => one.clock > from),
        /** How many are alive in all, however few of them are near. */
        alive: alive.size,
        /** The totals the board reads, which the near list cannot give it. */
        kinds: [...kinds].map(([botType, totals]) => ({ botType, ...totals })),
        // Small, and it no longer changes at all, so it goes whole every time
        // rather than being chased through revisions.
        past: [...past].map(([botType, totals]) => ({ botType, ...totals })),
      };
    },

    /** Resolves arrivals before another register is read, without building a reply. */
    advance() {
      walk(now());
    },

    /** Everything alive, for the admin path and the tests. */
    all() {
      return this.since(0);
    },

    /** For tests and for the admin path: empties the queue now. */
    flush: drain,
    /** For tests: how many creatures are alive. */
    size: () => alive.size,
    /** For tests: the register by key. */
    peek: key => alive.get(key),
    /** For tests: what has happened, oldest first. */
    history: () => [...events],

    close() {
      if (closed) return;
      closed = true;
      if (drainTimer !== null) clearInterval(drainTimer);
      writeNow();
    },
  };
}
