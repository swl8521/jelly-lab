import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { botKeyOf, classify, clientIpOf, confirmHost, isPageRequest } from "./botClass.mjs";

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
 * Time is kept as timestamps, never as a countdown: how awake a creature is
 * and whether it has gone to sleep are worked out from `lastSeen` whenever
 * somebody asks, by the page as much as by this. Nothing ticks.
 */

/**
 * How many creatures can be alive at once.
 *
 * The limit is about the page, not the server: a hundred creatures to draw
 * and to hand over is already more than a person can look at. When it is
 * full, a **confirmed** crawler is never the one to go - one scanner network
 * coming in on fifty addresses must not be able to crowd Googlebot off the
 * Moon - so the oldest unconfirmed one makes room instead.
 */
export const MOST_ALIVE = 100;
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
/** How long after its last visit a creature leaves the Moon altogether. */
export const GONE_MS = 7 * 24 * 60 * 60_000;
/**
 * How long a creature stays awake after a visit, and so how long it keeps
 * moving. **Must match `ENERGY_MS` in `src/shared/creatures.ts`**, which is
 * what the page draws with; a test holds the two together.
 *
 * The server needs it for one thing only: `motion` below counts the time a
 * creature has spent awake, and that is the time it was within this of a
 * visit.
 */
export const ENERGY_MS = 6 * 60 * 60_000;
/** How long a confirmed address stays confirmed before it is looked up again. */
const PROOF_MS = 60 * 60_000;
/** How many addresses the proof cache holds, and how many hits the queue does. */
const MOST_PROOFS = 500;
const MOST_QUEUED = 500;
/** How long the register waits before writing itself out. */
const SAVE_AFTER_MS = 5_000;
/** How often the queue is emptied. */
const DRAIN_MS = 250;
/** How many departures are remembered, so a page can be told what went. */
const MOST_GONE = 200;
/**
 * How many things that happened are remembered, for the board.
 *
 * The Moon's living is slow - a handful of crawlers a day - so sixty entries
 * is days of history, and a page reads the ones it has not seen by the same
 * revision it reads creatures by. Birth, a level, and waking are the three
 * that cannot be worked out from a creature's timestamps afterwards: the
 * first is in `spawnedAt`, but how often it has slept and when it grew are
 * nowhere once the visit is counted.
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

export function createCreatures(options = {}) {
  const file = resolve(options.file ?? "data/creatures.json");
  const now = options.now ?? (() => Date.now());
  const saveAfterMs = options.saveAfterMs ?? SAVE_AFTER_MS;
  const growthGapMs = options.growthGapMs ?? GROWTH_GAP_MS;
  const goneMs = options.goneMs ?? GONE_MS;
  /** How long a creature keeps moving after a visit. Shortened by tests. */
  const energyMs = options.energyMs ?? ENERGY_MS;
  const mostAlive = options.mostAlive ?? MOST_ALIVE;
  const lookup = options.lookup;
  const random = options.random ?? Math.random;
  /** botKey -> creature. The key is the service's name, or a keyed hash. */
  const alive = new Map();
  /** The newest departures first: `{ id, clock }`. */
  const gone = [];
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
  let saveTimer = null;
  let drainTimer = null;
  let draining = false;
  let closed = false;

  try {
    const read = JSON.parse(readFileSync(file, "utf8"));
    if (typeof read?.secret === "string" && read.secret.length >= 32 && !secret) secret = read.secret;
    if (Number.isSafeInteger(read?.clock) && read.clock > 0) clock = read.clock;
    if (Number.isSafeInteger(read?.counter) && read.counter > 0) counter = read.counter;
    for (const row of Array.isArray(read?.creatures) ? read.creatures : []) {
      const one = readCreature(row);
      if (one) alive.set(one.botKey, one);
    }
    // The clock has to stand above every revision in the register, or a page
    // asking for "everything since nothing" would be told about a creature
    // whose revision is zero - that is, about nothing. A row that comes back
    // without one is given the next number.
    for (const one of alive.values()) clock = Math.max(clock, one.revision);
    for (const one of alive.values()) if (one.revision < 1) { clock += 1; one.revision = clock; }
    for (const row of Array.isArray(read?.events) ? read.events : []) {
      const what = row?.what;
      if (what !== "born" && what !== "grew" && what !== "woke") continue;
      if (typeof row.id !== "string" || typeof row.botType !== "string") continue;
      events.push({
        id: row.id.slice(0, 32),
        botType: row.botType.slice(0, 32),
        what,
        level: Math.max(0, Math.floor(Number(row.level) || 0)),
        at: Math.max(0, Math.floor(Number(row.at) || 0)),
        clock: Math.max(0, Math.floor(Number(row.clock) || 0)),
      });
    }
    while (events.length > MOST_EVENTS) events.shift();
    // The same rule the revisions follow: a saved event must not sit above
    // the clock, or the next thing to happen would take a number a page has
    // already been told it holds.
    for (const one of events) clock = Math.max(clock, one.clock);
    for (const row of Array.isArray(read?.past) ? read.past : []) {
      if (typeof row?.botType !== "string") continue;
      past.set(row.botType, {
        creatures: Math.max(0, Math.floor(Number(row.creatures) || 0)),
        requests: Math.max(0, Math.floor(Number(row.requests) || 0)),
      });
    }
  } catch {
    // Nothing written yet: an empty Moon is the same start.
  }
  // Without a key there is no identifier for an unconfirmed robot. One is
  // made here and written with the register, because a key that changed on
  // every restart would hatch every scanner as a brand new creature.
  if (!secret) secret = randomBytes(32).toString("hex");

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
      // A row saved before `motion` existed is taken as having been awake
      // the whole way from its spawn to its last visit. That is exactly what
      // the old reading drew for a creature that was awake, so nothing moves
      // when a server is upgraded under a Moon that is already running.
      motion: row.motion === undefined
        ? Math.max(0, count(row.lastSeen) - count(row.spawnedAt))
        : count(row.motion),
      revision: count(row.revision),
    };
  }

  function writeNow() {
    if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
    const body = JSON.stringify({
      format: 1,
      saved: now(),
      // Not a credential for anything but the hashes above, and the file is
      // the operator's own. `JELLY_CREATURE_SECRET` overrides it.
      secret,
      clock,
      counter,
      creatures: [...alive.values()],
      events,
      past: [...past].map(([botType, totals]) => ({ botType, ...totals })),
    });
    try {
      mkdirSync(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, body, "utf8");
      renameSync(temp, file);
    } catch (trouble) {
      console.error("creatures: 기록을 저장하지 못했습니다", trouble);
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
  function happened(what, one) {
    clock += 1;
    events.push({
      id: one.id,
      botType: one.botType,
      what,
      level: levelOf(one.effectiveVisits),
      at: now(),
      clock,
    });
    while (events.length > MOST_EVENTS) events.shift();
    later();
  }

  function remember(one) {
    const totals = past.get(one.botType) ?? { creatures: 0, requests: 0 };
    past.set(one.botType, {
      creatures: totals.creatures + 1,
      requests: totals.requests + one.totalRequests,
    });
  }

  /**
   * Takes away whatever has been silent for a week.
   *
   * Called before anything is read rather than on a timer: an empty Moon with
   * nobody looking at it has nothing to do.
   */
  function tick() {
    const at = now();
    for (const [key, one] of alive) if (at - one.lastSeen > goneMs) depart(key, one);
  }

  /** Takes one creature off the Moon, and leaves word that it went. */
  function depart(key, one) {
    alive.delete(key);
    remember(one);
    clock += 1;
    gone.unshift({ id: one.id, clock });
    while (gone.length > MOST_GONE) gone.pop();
    later();
  }

  /** Clears room for a new creature, confirmed ones last. */
  function makeRoom() {
    while (alive.size >= mostAlive) {
      let worst = null;
      for (const [key, one] of alive) {
        if (!worst) { worst = { key, one }; continue; }
        // An unconfirmed creature goes before a confirmed one, whatever the
        // times; between two of a kind, the one unheard from longest goes.
        const sooner = worst.one.verified === one.verified
          ? one.lastSeen < worst.one.lastSeen
          : !one.verified;
        if (sooner) worst = { key, one };
      }
      if (!worst) return;
      depart(worst.key, worst.one);
    }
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
      // Out of energy when the signal arrived: it was asleep, and this visit
      // is what woke it. Read before `lastSeen` moves, because afterwards
      // the sleep is in no timestamp at all.
      if (at - held.lastSeen >= energyMs) happened("woke", held);
      if (at - held.lastGrowthAt >= growthGapMs) {
        const was = levelOf(held.effectiveVisits);
        held.effectiveVisits += 1;
        held.lastGrowthAt = at;
        if (levelOf(held.effectiveVisits) !== was) happened("grew", held);
      }
      // The path's own progress, so that waking does not teleport a
      // creature. Everything else is worked out from the clock, but awake
      // time cannot be: how long it slept between two visits is not in any
      // single timestamp. The gap counts only up to the energy it had.
      held.motion += Math.max(0, Math.min(at - held.lastSeen, energyMs));
      held.lastSeen = at;
      touch(held);
      return held;
    }

    makeRoom();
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
      revision: 0,
    };
    alive.set(botKey, one);
    touch(one);
    happened("born", one);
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
     * The creatures a page has not heard about yet, and the server's clock.
     *
     * `since` is the last revision the page holds. The page needs the clock
     * because every position is worked out from it: a browser whose own clock
     * is two minutes out would otherwise draw every creature somewhere else.
     */
    since(version) {
      tick();
      const from = Number.isSafeInteger(version) && version > 0 ? version : 0;
      return {
        clock,
        now: now(),
        whole: from === 0,
        creatures: [...alive.values()].filter(one => one.revision > from).map(shown),
        gone: gone.filter(one => one.clock > from).map(one => one.id),
        events: events.filter(one => one.clock > from),
        // Small, and it changes only when a creature leaves, so it goes
        // whole every time rather than being chased through revisions.
        past: [...past].map(([botType, totals]) => ({ botType, ...totals })),
      };
    },

    /** Everything alive, for the page that has just arrived. */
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
