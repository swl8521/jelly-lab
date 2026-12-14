import type { RockCollection, RockRarity } from "./rockCatalog";
import { readRockCollection } from "./rockCatalog";

/**
 * Keeping a page in step with its analysis lab.
 *
 * The lab's clock is the server's (`server/lab.mjs`): the page is told when
 * each sample started and when it will be done, and draws the bars against
 * the server's time rather than its own. A browser two minutes out would
 * otherwise show a sample finishing two minutes early, and then not have it.
 *
 * Asking rather than being told, as the creatures do. Between one sample
 * finishing and the next there is nothing to push, and a round of fifteen
 * seconds is close enough for a thirty-second analysis - the page also asks
 * straight after it mines or collects, which is when it actually changes.
 */
export const LAB_URL = "/api/shared/lab";
/** How often the page asks how the analysis is going. */
export const LAB_POLL_MS = 15_000;
/** How soon it asks again after a miss. */
export const LAB_RETRY_MS = 5_000;
/** The shortest the page will ever wait before asking again. */
export const LAB_SOONEST_MS = 1_000;
/** How long after a slot is due to free the page asks, to let the server settle. */
const AFTER_DUE_MS = 250;
/** How many rungs each upgrade ladder has (`src/shared/mining.ts`). */
const LADDER_RUNGS = 5;

/** A sample under analysis. What it is is not here: that is the wait. */
export interface LabSample {
  id: string;
  startedAt: number;
  endsAt: number;
}

/** A finished analysis, waiting to be collected. */
export interface LabResult {
  id: string;
  grade: RockRarity;
  at: number;
}

/**
 * The record the lab holds for this browser: the original, not a copy.
 *
 * The wallet, the catalog, the region tallies and the two ladders all live
 * on the server now (`server/lab.mjs`), because an explorer code has to be
 * able to put them on a browser that has never held them. The page draws
 * this and keeps a copy in `localStorage`, and the copy is only a copy.
 */
export interface LabRecord {
  rocks: number;
  lifetime: number;
  collection: RockCollection;
  regions: Record<string, number>;
  labSlots: number;
  labSpeed: number;
}

export const NO_RECORD: LabRecord = {
  rocks: 0, lifetime: 0, collection: {}, regions: {}, labSlots: 0, labSpeed: 0,
};

export interface LabState {
  /** The server's clock when this was sent. */
  now: number;
  slots: number;
  /** Whether this record has an explorer code. The code itself never comes back. */
  named: boolean;
  /** What this browser has mined and found, as the server holds it. */
  record: LabRecord;
  /** Queue and slots together: the unidentified samples the lab holds. */
  held: number;
  mostHeld: number;
  queued: number;
  running: readonly LabSample[];
  done: readonly LabResult[];
}

export const NO_LAB: LabState = {
  now: 0, slots: 5, named: false, record: NO_RECORD,
  held: 0, mostHeld: 100, queued: 0, running: [], done: [],
};

const GRADES: readonly RockRarity[] = ["common", "rare", "hero", "legendary"];

function readSample(value: unknown): LabSample | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string") return null;
  if (!Number.isFinite(row.startedAt) || !Number.isFinite(row.endsAt)) return null;
  return { id: row.id, startedAt: Number(row.startedAt), endsAt: Number(row.endsAt) };
}

function readResult(value: unknown): LabResult | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || !Number.isFinite(row.at)) return null;
  if (!GRADES.includes(row.grade as RockRarity)) return null;
  return { id: row.id, grade: row.grade as RockRarity, at: Number(row.at) };
}

/** A tally of regions, keeping only the shape the page writes. */
function readRegions(value: unknown): Record<string, number> {
  const regions: Record<string, number> = {};
  if (!value || typeof value !== "object") return regions;
  for (const [key, count] of Object.entries(value as Record<string, unknown>)) {
    if (/^\d+:\d+$/.test(key) && Number.isSafeInteger(count) && (count as number) > 0) {
      regions[key] = count as number;
    }
  }
  return regions;
}

/** The record as the server sent it, read as strictly as the save is. */
export function readLabRecord(value: unknown): LabRecord {
  if (!value || typeof value !== "object") return NO_RECORD;
  const row = value as Record<string, unknown>;
  const count = (one: unknown) => Number.isSafeInteger(one) && (one as number) >= 0 ? one as number : 0;
  const rocks = count(row.rocks);
  const level = (one: unknown, most: number) => Math.min(most, count(one));
  return {
    rocks,
    lifetime: Math.max(count(row.lifetime), rocks),
    collection: readRockCollection(row.collection),
    regions: readRegions(row.regions),
    // Five rungs a ladder, as `src/shared/mining.ts` lists them. A level
    // past the end would draw a rung that is not there.
    labSlots: level(row.labSlots, LADDER_RUNGS),
    labSpeed: level(row.labSpeed, LADDER_RUNGS),
  };
}

/** A lab only if it is one: anything else leaves the page as it was. */
export function readLabState(value: unknown): LabState | null {
  if (!value || typeof value !== "object") return null;
  const reply = value as Record<string, unknown>;
  if (!Number.isFinite(reply.now) || !Number.isFinite(reply.slots)) return null;
  if (!Array.isArray(reply.running) || !Array.isArray(reply.done)) return null;
  return {
    now: Number(reply.now),
    slots: Number(reply.slots),
    named: reply.named === true,
    record: readLabRecord(reply.record),
    held: Math.max(0, Math.floor(Number(reply.held) || 0)),
    mostHeld: Math.max(1, Math.floor(Number(reply.mostHeld) || NO_LAB.mostHeld)),
    queued: Math.max(0, Math.floor(Number(reply.queued) || 0)),
    running: reply.running.map(readSample).filter((one): one is LabSample => one !== null),
    done: reply.done.map(readResult).filter((one): one is LabResult => one !== null),
  };
}

/**
 * What is left of a wait, written as 9:05. Never negative.
 *
 * It lived in `src/shared/miningEvents.ts` while the rare piles did, and came
 * here when they went (2026-12-14): an analysis is the only thing on the Moon
 * that counts anything down now.
 */
export function remainingText(endsAt: number, now: number): string {
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

/** How far along a sample is, from 0 to 1, at the server's time `now`. */
export function analysedBy(sample: LabSample, now: number): number {
  const whole = sample.endsAt - sample.startedAt;
  if (!(whole > 0)) return 1;
  return Math.max(0, Math.min(1, (now - sample.startedAt) / whole));
}

export class LabRoom {
  private state: LabState = NO_LAB;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private missed = false;
  /** The server's clock less this browser's, in milliseconds. */
  private skew = 0;
  private heard = false;
  /**
   * What the page is told, and whether the lab answered.
   *
   * `false` comes with the state as it was last heard: the page says the
   * server is out of reach and leaves what is on screen standing, rather
   * than emptying the lab because one ask missed.
   */
  private changed: (state: LabState, reachable: boolean) => void;
  private clock: () => number;

  constructor(changed: (state: LabState, reachable: boolean) => void, clock: () => number = Date.now) {
    this.changed = changed;
    this.clock = clock;
  }

  get known(): LabState { return this.state; }
  /** Whether the lab has ever answered. Until it has, there is no lab. */
  get online(): boolean { return this.heard; }
  /** The server's time, as near as this page can tell. */
  now(): number { return this.clock() + this.skew; }

  start() { void this.poll(); }

  stop() {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /**
   * How long until the next ask.
   *
   * The register runs its clock only when it is asked, so a sample that is
   * over sits in its slot, drawn at `0:00`, until the next round comes by.
   * Fifteen seconds of that looks broken, so the page asks **as the slot
   * frees** instead. Never sooner than a second, however stale the state.
   */
  nextIn(): number {
    if (this.missed) return LAB_RETRY_MS;
    let soonest = Infinity;
    for (const sample of this.state.running) soonest = Math.min(soonest, sample.endsAt);
    if (!Number.isFinite(soonest)) return LAB_POLL_MS;
    return Math.max(LAB_SOONEST_MS, Math.min(LAB_POLL_MS, soonest - this.now() + AFTER_DUE_MS));
  }

  /** Puts the next ask in the diary, in place of whatever was there. */
  private schedule() {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.poll(), this.nextIn());
  }

  private took(state: LabState | null): LabState | null {
    if (!state) { this.miss(); return null; }
    this.skew = state.now - this.clock();
    this.state = state;
    this.heard = true;
    this.missed = false;
    this.changed(state, true);
    return state;
  }

  /** The lab did not answer. The page is told, and keeps what it has. */
  private miss() {
    this.missed = true;
    this.changed(this.state, false);
  }

  /** Hands the lab what has just been mined. Says which ids it took. */
  async deposit(ids: readonly string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    try {
      const response = await fetch(LAB_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-jelly-action": "lab" },
        body: JSON.stringify({ ids }),
      });
      if (!response.ok) throw new Error("no");
      const body = await response.json();
      this.took(readLabState(body));
      const taken = (body as { taken?: unknown }).taken;
      return Array.isArray(taken) ? taken.filter((id): id is string => typeof id === "string") : [];
    } catch {
      this.miss();
      return [];
    } finally {
      // A fresh sample may be the next thing to finish, so the round is redrawn.
      this.schedule();
    }
  }

  /**
   * Collects finished analyses and hands them to the caller.
   *
   * The server gives each result once and pays for it itself, so what comes
   * back here is what to **say**, not what to add up. Nothing is retried: a
   * lost answer is a lost answer.
   */
  async collect(what: { ids?: readonly string[]; all?: boolean }): Promise<LabResult[]> {
    try {
      const response = await fetch(`${LAB_URL}/collect`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-jelly-action": "lab" },
        body: JSON.stringify({ ids: what.ids ?? [], all: what.all === true }),
      });
      if (!response.ok) throw new Error("no");
      const body = await response.json();
      this.took(readLabState(body));
      const collected = (body as { collected?: unknown }).collected;
      return Array.isArray(collected)
        ? collected.map(readResult).filter((one): one is LabResult => one !== null)
        : [];
    } catch {
      this.miss();
      return [];
    } finally {
      this.schedule();
    }
  }

  /**
   * Asks the lab to do something that is not about samples, and takes the
   * state in the answer.
   *
   * The upgrades, the code and the restore all answer with the record as it
   * now stands, so one path reads all three.
   */
  private async ask(path: string, body: unknown): Promise<Record<string, unknown> | null> {
    try {
      const response = await fetch(`${LAB_URL}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-jelly-action": "lab" },
        body: JSON.stringify(body),
      });
      if (!response.ok) return null;
      const answer = await response.json() as Record<string, unknown>;
      this.took(readLabState(answer));
      return answer;
    } catch {
      this.miss();
      return null;
    } finally {
      this.schedule();
    }
  }

  /** Buys the next rung of a ladder. The rocks are the server's to spend. */
  async upgrade(which: "slots" | "speed"): Promise<boolean> {
    return (await this.ask("/upgrade", { which }))?.bought === true;
  }

  /**
   * Asks for this record's explorer code.
   *
   * The plain code is in this one answer and in no other: a record that
   * already has one answers `has` without a code, and the only way to see a
   * code again is to replace it.
   */
  async issueCode(rotate = false): Promise<{ code: string | null; has: boolean } | null> {
    try {
      const response = await fetch(`${LAB_URL}/code`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-jelly-action": "lab" },
        body: JSON.stringify({ rotate }),
      });
      if (!response.ok) return null;
      const answer = await response.json() as { code?: unknown; has?: unknown };
      return {
        code: typeof answer.code === "string" ? answer.code : null,
        has: answer.has === true,
      };
    } catch {
      return null;
    }
  }

  /**
   * Puts the record a code names on this browser.
   *
   * `false` for a code that is wrong, for one whose record is gone, and for
   * too many tries: the server answers the same way to all three, and so
   * does this.
   */
  async restore(code: string): Promise<boolean> {
    return (await this.ask("/restore", { code }))?.ok === true;
  }

  private async poll() {
    if (this.stopped) return;
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    try {
      const response = await fetch(LAB_URL, { headers: { accept: "application/json" } });
      // A build with no register answers 404, and there is nothing to ask again.
      if (response.status === 404) { this.stop(); return; }
      if (!this.took(response.ok ? readLabState(await response.json()) : null)) throw new Error("no reply");
    } catch {
      this.miss();
    }
    this.schedule();
  }
}
