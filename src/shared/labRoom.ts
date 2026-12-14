import type { RockRarity } from "./rockCatalog";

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

export interface LabState {
  /** The server's clock when this was sent. */
  now: number;
  slots: number;
  /** Queue and slots together: the unidentified samples the lab holds. */
  held: number;
  mostHeld: number;
  queued: number;
  running: readonly LabSample[];
  done: readonly LabResult[];
}

export const NO_LAB: LabState = {
  now: 0, slots: 5, held: 0, mostHeld: 100, queued: 0, running: [], done: [],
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

/** A lab only if it is one: anything else leaves the page as it was. */
export function readLabState(value: unknown): LabState | null {
  if (!value || typeof value !== "object") return null;
  const reply = value as Record<string, unknown>;
  if (!Number.isFinite(reply.now) || !Number.isFinite(reply.slots)) return null;
  if (!Array.isArray(reply.running) || !Array.isArray(reply.done)) return null;
  return {
    now: Number(reply.now),
    slots: Number(reply.slots),
    held: Math.max(0, Math.floor(Number(reply.held) || 0)),
    mostHeld: Math.max(1, Math.floor(Number(reply.mostHeld) || NO_LAB.mostHeld)),
    queued: Math.max(0, Math.floor(Number(reply.queued) || 0)),
    running: reply.running.map(readSample).filter((one): one is LabSample => one !== null),
    done: reply.done.map(readResult).filter((one): one is LabResult => one !== null),
  };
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
  private changed: (state: LabState) => void;
  private upgrades: () => { slots: number; speed: number };
  private clock: () => number;

  constructor(changed: (state: LabState) => void,
    upgrades: () => { slots: number; speed: number },
    clock: () => number = Date.now) {
    this.changed = changed;
    this.upgrades = upgrades;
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

  /** The upgrades, as the query the register clamps. */
  private query(): string {
    const { slots, speed } = this.upgrades();
    return `slots=${slots}&speed=${speed}`;
  }

  private took(state: LabState | null): LabState | null {
    if (!state) { this.missed = true; return null; }
    this.skew = state.now - this.clock();
    this.state = state;
    this.heard = true;
    this.missed = false;
    this.changed(state);
    return state;
  }

  /** Hands the lab what has just been mined. Says which ids it took. */
  async deposit(ids: readonly string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    try {
      const response = await fetch(`${LAB_URL}?${this.query()}`, {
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
      this.missed = true;
      return [];
    } finally {
      // A fresh sample may be the next thing to finish, so the round is redrawn.
      this.schedule();
    }
  }

  /**
   * Collects finished analyses and hands them to the caller.
   *
   * The server gives each result once, so what comes back here is what the
   * page may pay itself for. Nothing is retried: a lost answer is a lost
   * answer, and asking twice would be asking to be paid twice.
   */
  async collect(what: { ids?: readonly string[]; all?: boolean }): Promise<LabResult[]> {
    try {
      const response = await fetch(`${LAB_URL}/collect?${this.query()}`, {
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
      this.missed = true;
      return [];
    } finally {
      this.schedule();
    }
  }

  private async poll() {
    if (this.stopped) return;
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    try {
      const response = await fetch(`${LAB_URL}?${this.query()}`, { headers: { accept: "application/json" } });
      // A build with no register answers 404, and there is nothing to ask again.
      if (response.status === 404) { this.stop(); return; }
      if (!this.took(response.ok ? readLabState(await response.json()) : null)) throw new Error("no reply");
    } catch {
      this.missed = true;
    }
    this.schedule();
  }
}
