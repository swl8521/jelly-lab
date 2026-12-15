import { readStone, type MoonStone } from "./stones";

/**
 * Keeping a page in step with the stones, and asking where it is standing.
 *
 * The same shape as the creatures' room, and for the same reason: a stone
 * does not move, so there is nothing to push between one visit and the next.
 * The page says where it is looking, and a first answer carries only the
 * stones near that - the Moon holds every stone ever placed, and almost all
 * of them are somewhere else (로드맵 A절 2-라).
 *
 * **Where a visit begins is the server's to say.** The page does not choose
 * it and cannot ask twice for a different one: the answer's `here` is the
 * place and the stone at its feet.
 */
export const STONE_URL = "/api/shared/stones";
/** How often the page asks what has changed. */
export const STONE_POLL_MS = 30_000;
/** How soon it asks again after a miss: a deploy or a red light is seconds. */
export const STONE_RETRY_MS = 5_000;

/** Where this browser is standing, and the stone placed at its feet. */
export interface StonePlace {
  lat: number;
  lon: number;
  /** The stone's number, or null when none was placed for this visit. */
  stone: number | null;
}

export interface StoneReply {
  clock: number;
  now: number;
  whole: boolean;
  /** How many stones have ever been placed: the newest stone's number. */
  placed: number;
  stones: MoonStone[];
  gone: number[];
  here: StonePlace | null;
}

export interface StoneState {
  clock: number;
  placed: number;
  /** Standing, oldest first, so a list does not shuffle as replies arrive. */
  stones: readonly MoonStone[];
  /** Where this browser is standing, once the server has said. */
  here: StonePlace | null;
}

export const NO_STONES: StoneState = { clock: 0, placed: 0, stones: [], here: null };

/** One reply, or null if the server sent something that is not one. */
export function readStoneReply(value: unknown): StoneReply | null {
  if (!value || typeof value !== "object") return null;
  const reply = value as Record<string, unknown>;
  if (!Number.isFinite(reply.clock) || !Number.isFinite(reply.now)) return null;
  if (!Array.isArray(reply.stones) || !Array.isArray(reply.gone)) return null;
  const here = reply.here as Record<string, unknown> | null | undefined;
  return {
    clock: Number(reply.clock),
    now: Number(reply.now),
    whole: reply.whole === true,
    placed: Math.max(0, Math.floor(Number(reply.placed) || 0)),
    stones: reply.stones.map(readStone).filter((one): one is MoonStone => one !== null),
    gone: reply.gone.filter((n): n is number => Number.isSafeInteger(n)),
    here: here && Number.isFinite(here.lat) && Number.isFinite(here.lon)
      ? {
        lat: Number(here.lat),
        lon: Number(here.lon),
        stone: Number.isSafeInteger(here.stone) ? Number(here.stone) : null,
      }
      : null,
  };
}

/**
 * What the page knows after a reply.
 *
 * A whole reply replaces what is near; a partial one is a patch - the stones
 * in it are new, the ones it names as gone have been taken, and everything
 * it does not mention stands exactly where it was. The place is kept once
 * the server has given one: a later answer without one does not move it.
 */
export function applyStones(state: StoneState, reply: StoneReply): StoneState {
  const held = new Map(reply.whole ? [] : state.stones.map(one => [one.n, one]));
  for (const one of reply.stones) held.set(one.n, one);
  for (const n of reply.gone) held.delete(n);
  return {
    clock: reply.clock,
    placed: Math.max(state.placed, reply.placed),
    stones: [...held.values()].sort((a, b) => a.n - b.n),
    here: reply.here ?? state.here,
  };
}

export class StoneRoom {
  private state: StoneState = NO_STONES;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private missed = false;
  /** The server's clock less this browser's, in milliseconds. */
  private skew = 0;
  private heard = false;
  private changed: (state: StoneState) => void;
  private clock: () => number;
  /** Where the page is looking, so a first answer can be cut down to it. */
  private view: { lat: number; lon: number } | null = null;

  constructor(changed: (state: StoneState) => void, clock: () => number = Date.now) {
    this.changed = changed;
    this.clock = clock;
  }

  get known(): StoneState { return this.state; }
  /** Whether the room has ever answered. */
  get online(): boolean { return this.heard; }
  /** The server's time, as near as this page can tell. */
  now(): number { return this.clock() + this.skew; }

  /** Where the page is looking now. Told as the view moves, not every frame. */
  look(at: { lat: number; lon: number } | null) { this.view = at; }

  start() { void this.poll(); }

  stop() {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Asks for everything near again: what a page does when it has moved far. */
  refresh() {
    this.state = { ...this.state, clock: 0 };
    void this.poll();
  }

  private async poll() {
    if (this.stopped) return;
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    try {
      const where = this.view
        ? `&lat=${this.view.lat.toFixed(4)}&lon=${this.view.lon.toFixed(4)}`
        : "";
      const response = await fetch(`${STONE_URL}?since=${this.state.clock}${where}`, {
        headers: {
          accept: "application/json",
          // Our own page asking, which is what a visit is. A crawler and
          // another site cannot set this, and are given no place.
          "x-jelly-action": "stones",
        },
      });
      // A build with no register answers 404, and there is nothing to ask again.
      if (response.status === 404) { this.stop(); return; }
      const reply = response.ok ? readStoneReply(await response.json()) : null;
      if (!reply) throw new Error("no reply");
      this.skew = reply.now - this.clock();
      this.state = applyStones(this.state, reply);
      this.heard = true;
      this.missed = false;
      this.changed(this.state);
    } catch {
      this.missed = true;
    }
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.poll(), this.missed ? STONE_RETRY_MS : STONE_POLL_MS);
  }
}
