import { eventAt, type RockEvent } from "./miningEvents";

/**
 * The room's side of the Moon: which rare rocks are already somebody's, and
 * where the pile of the moment is standing.
 *
 * Plain material never comes here - a common rock belongs to the browser that
 * mined it. Rare and above exists once, so the server decides who got there
 * first and this is how the page asks. A page that cannot reach the room keeps
 * playing: it mines common rocks as before and is told, once, that the rare
 * ones are out of reach until the room answers again.
 */
export const ROOM_URL = "/api/shared/rocks";
/** How often the page asks what has changed. A pile stands for ten minutes. */
export const ROOM_POLL_MS = 10_000;
/**
 * How soon the page asks again after a miss.
 *
 * A deploy restarts the server and a phone loses its signal at a red light:
 * both are over in a second or two. Waiting a full round to find that out
 * leaves the page looking broken for ten seconds.
 */
export const ROOM_RETRY_MS = 3_000;
/** The server takes this many ids in one claim, so a long list goes in parts. */
export const CLAIM_CHUNK = 200;

export interface RoomReply {
  version: number;
  full: boolean;
  taken: string[];
  events: { seed: number; endsAt: number }[];
}

export interface RoomState {
  version: number;
  taken: ReadonlySet<string>;
  events: RockEvent[];
}

export const EMPTY_ROOM: RoomState = { version: 0, taken: new Set(), events: [] };

/** A reply only if it is one: anything else leaves the page as it was. */
export function readReply(value: unknown): RoomReply | null {
  if (!value || typeof value !== "object") return null;
  const reply = value as Partial<RoomReply>;
  if (!Number.isSafeInteger(reply.version) || !Array.isArray(reply.taken) || !Array.isArray(reply.events)) return null;
  return {
    version: reply.version as number,
    full: reply.full === true,
    taken: reply.taken.filter((id): id is string => typeof id === "string"),
    events: reply.events.filter(event => Number.isSafeInteger(event?.seed) && Number.isFinite(event?.endsAt))
      .map(event => ({ seed: event.seed, endsAt: event.endsAt })),
  };
}

/**
 * What the page knows after a reply.
 *
 * A full reply replaces the register; a partial one adds to it. The piles are
 * built from their seeds, so two pages that hear the same seed dig the same
 * thirty rocks out of the same patch of ground.
 */
export function applyReply(state: RoomState, reply: RoomReply): RoomState {
  const taken = reply.full ? new Set(reply.taken) : new Set([...state.taken, ...reply.taken]);
  const standing = new Map(state.events.map(event => [event.seed, event]));
  return {
    version: reply.version,
    taken,
    events: reply.events.map(event => {
      const known = standing.get(event.seed);
      return known && known.endsAt === event.endsAt ? known : eventAt(event.seed, event.endsAt);
    }),
  };
}

/** Keeps a page in step with the room, and asks for the rocks it has taken. */
export class MiningRoom {
  private state: RoomState = EMPTY_ROOM;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private reachable = true;
  private missed = false;
  private changed: (state: RoomState, reachable: boolean) => void;

  constructor(changed: (state: RoomState, reachable: boolean) => void) { this.changed = changed; }

  get known(): RoomState { return this.state; }
  get online(): boolean { return this.reachable; }

  /** Asks for everything, then keeps asking for what is new. */
  start() {
    void this.poll();
  }

  stop() {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private async poll() {
    if (this.stopped) return;
    try {
      const response = await fetch(`${ROOM_URL}?since=${this.state.version}`, { headers: { accept: "application/json" } });
      const reply = response.ok ? readReply(await response.json()) : null;
      if (!reply) throw new Error("no reply");
      this.state = applyReply(this.state, reply);
      this.settle(true);
      this.missed = false;
    } catch {
      this.settle(false);
      this.missed = true;
    }
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.poll(), this.missed ? ROOM_RETRY_MS : ROOM_POLL_MS);
  }

  private settle(reachable: boolean) {
    const was = this.reachable;
    this.reachable = reachable;
    if (reachable || was) this.changed(this.state, reachable);
  }

  /**
   * Asks for the rare rocks this page has just taken, and answers with the
   * ones that are now its own. An unreachable room grants nothing, which is
   * the point: two players never end up holding the same rock.
   *
   * **The page no longer calls this** (2026-12-14, 4-b단계): the wallet is
   * the server's, so the collecting route asks the room itself, in the same
   * step that pays. Kept because the route is still there and still tested,
   * and because step 5 of the plan takes the whole register out.
   */
  async claim(ids: readonly string[]): Promise<string[]> {
    const wanted = [...new Set(ids)].filter(id => !this.state.taken.has(id));
    const granted: string[] = [];
    for (let start = 0; start < wanted.length; start += CLAIM_CHUNK) {
      const part = wanted.slice(start, start + CLAIM_CHUNK);
      try {
        const response = await fetch(ROOM_URL, {
          method: "POST",
          headers: { "content-type": "application/json", "x-jelly-action": "rocks" },
          body: JSON.stringify({ ids: part }),
        });
        if (!response.ok) throw new Error(String(response.status));
        const reply = await response.json();
        const mine = Array.isArray(reply?.granted) ? reply.granted.filter((id: unknown) => typeof id === "string") : [];
        const theirs = Array.isArray(reply?.denied) ? reply.denied.filter((id: unknown) => typeof id === "string") : [];
        granted.push(...mine);
        if (theirs.length) this.state = { ...this.state, taken: new Set([...this.state.taken, ...theirs]) };
        this.settle(true);
      } catch {
        this.settle(false);
      }
    }
    if (granted.length) this.changed(this.state, this.reachable);
    return granted;
  }
}
