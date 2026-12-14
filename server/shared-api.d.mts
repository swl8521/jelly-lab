import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";

/** What the room remembers about one player. */
export interface PlayerRecord {
  id: string;
  name: string;
  firstSeen: number;
  lastSeen: number;
  visits: number;
  seconds: number;
  tunes: number;
  morsels: number;
  rooms: number;
  at: { x: number; y: number; z: number } | null;
  code: string | null;
  /** The colour their jelly is painted, so it is the same tomorrow. */
  color: number | null;
  /** How many times this player has played each tune, by its name. */
  played: Record<string, number>;
  /** Tunes they said they like. Counted across everybody. */
  liked: string[];
  /** Tunes they keep to hand. Theirs alone. */
  starred: string[];
}

export function createSharedApi(
  world: {
    advance(seconds: number): void;
    snapshot(you?: number, cell?: string): unknown;
    /** Which interest cell a client is in, so it is sent the world near it. */
    cellKeyOf(token: string): string;
    /**
     * One payload per cell, shared by everyone standing in that cell.
     * `nearOnly` leaves out the far ring, which goes in every fourth message.
     */
    snapshotsByCell(cells: Iterable<string>, nearOnly?: boolean): Map<string, unknown>;
    /**
     * Where the watchers are, so the rest of the world can stop. Optional:
     * a room from before this does not stop, which is how it behaved.
     */
    setWatchedCells?(cells: Iterable<string>): void;
    reset(): void;
    /** How many rooms the world is made of. Optional: an older room has none. */
    readonly roomCount?: number;
    readonly jellyCount?: number;
    ownerNumber(token: string): number;
    addJelly(token: string): string | null;
    /**
     * How many jellies this token owns, anywhere in the world.
     *
     * Only to tell a refused `addJelly` apart: a client that already has one
     * is the usual refusal, and a full room is the one worth saying.
     */
    countOwnedBy?(token: string): number;
    /**
     * How many morsels this client's jellies have taken between them.
     * Optional: a room without it keeps nobody's tally.
     */
    fedBy?(token: string): number;
    /**
     * Says what to call this client, for the name drawn over its jellies.
     * An empty name forgets it. Optional: an older room draws no names.
     */
    setName?(token: string, name: string): boolean;
    /** Whether this room knows a layout by this name. Optional, as above. */
    knowsTest?(what: string): boolean;
    removeJellies(token: string): number;
    beginGrab(
      token: string,
      point: { x: number; y: number; z: number },
      drag?: string,
    ): boolean;
    moveGrab(
      token: string,
      point: { x: number; y: number; z: number },
      drag?: string,
    ): boolean;
    endGrab(token: string, drag?: string): boolean;
    setColor(token: string, color: number): boolean;
    /** Jumps the jelly this client is moving. Optional: an older room cannot. */
    jump?(token: string): boolean;
    /** Says which of this client's jellies it is moving. Optional, as above. */
    choose?(token: string, body: string): boolean;
    /** Where this client's dials stand. Optional: an older room has none. */
    wallet?(token: string): {
      speedSteps: number;
      speedUsing: number;
      size: number;
      sizeLimit: number;
      form?: "jelly" | "blob";
    };
    /** Turns this client's jelly into a blob, or back. Optional, as above. */
    setForm?(token: string, form: "jelly" | "blob"): boolean;
    goTo?(token: string, code: string): boolean;
    rest?(token: string): boolean;
    setSeedRoom?(token: string, key: string | null): boolean;
    /**
     * Where this client's jelly is. All three coordinates: the page points
     * its camera at it, and on a ball no pair of them says where that is.
     */
    whereIsJelly?(token: string): { x: number; y: number; z: number } | null;
    /**
     * Lays a test on the floor beside this client - the whole keyboard, or
     * a tune - and says how many morsels, or -1 for a layout it does not
     * know. Optional: only a room that knows the piano has notes to lay.
     */
    layTest?(token: string, what: string, back?: boolean): number;
    /**
     * Takes this client's test away and lets those rooms grow their floors
     * again. Told nothing, every test there is.
     */
    endTest?(token?: string): number;
    /** Whether any test is laid anywhere, which is what offers the button. */
    readonly testLaid?: string | null;
    /**
     * What is laid where this client is standing, or null for a room
     * playing as usual. Optional: an older room lays for everybody.
     */
    testLaidFor?(token: string): { what: string; back: boolean } | null;
    visitedPage?(
      token: string,
      from: number,
      count: number,
    ): { rooms: { code: string; at: number }[]; total: number };
    /**
     * Turns speed or size down, or back up to what has been bought. Costs
     * nothing: a dial over what is already paid for.
     */
    setSpeed?(token: string, steps: number): boolean;
    setSize?(token: string, scale: number): boolean;
    /**
     * Lets go of a silent client entirely. Optional: an older room is
     * given up on with `clearView` and `removeJellies`.
     */
    forget?(token: string): number;
    push(token: string, x: number, z: number): boolean;
    /**
     * Where this client is looking, which is the region it is in. A watcher
     * and its jelly need not be in the same place.
     */
    setView(token: string, point: { x: number; y?: number; z: number }): boolean;
    /** Forgets a gone client's view. Optional: an older room has none. */
    clearView?(token: string): void;
  },
  options?: {
    adminToken?: string;
    /**
     * How long a client may send nothing before its jellies are let go.
     * Defaults to five minutes; a test may shorten it.
     */
    abandonMs?: number;
    /** Turns a snapshot into bytes. Without it there is no socket transport. */
    encodeSnapshot?: (snapshot: never) => Uint8Array;
    /**
     * Who took which rare rock. Without it the Moon is every browser's own:
     * the shared-rock routes answer 404 and the page plays on alone.
     */
    rocks?: import("./rocks.d.mts").RockRegister;
    /** The country board. Without it the room keeps no score. */
    nations?: import("./nations.d.mts").NationRegister;
    /**
     * The Moon's creatures, read off this server's own traffic. Without it
     * the creature route answers 404 and the page draws none.
     */
    creatures?: import("./creatures.d.mts").CreatureRegister;
    /**
     * Where personal records are kept. Without it nobody has an id and the
     * room keeps nothing: that is a room from before this, and it still runs.
     */
    players?: {
      read(id: unknown): PlayerRecord | null;
      claim(id: unknown): PlayerRecord | null;
      rename(id: unknown, to: unknown): PlayerRecord | null;
      record(id: unknown, patch: {
        secondsMore?: number;
        tunesMore?: number;
        morselsMore?: number;
        rooms?: number;
        at?: { x: number; y: number; z: number } | null;
        code?: string;
        /** The colour their jelly is painted. */
        color?: number;
        /** Which tune was played, counted for that tune as well as in all. */
        played?: string;
      }): PlayerRecord | null;
      mark(
        id: unknown,
        tune: unknown,
        what: "liked" | "starred",
        want: boolean,
      ): PlayerRecord | null;
      likes(): Record<string, number>;
    };
  },
): {
  handle(request: IncomingMessage, response: ServerResponse): boolean;
  /** Takes over a socket handshake for this room, and says whether it did. */
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean;
  close(): void;
};
