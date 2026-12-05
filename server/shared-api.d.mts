import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";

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
    /** What this client has to spend. Optional: an older room has no coins. */
    wallet?(token: string): {
      coins: number;
      speed: number;
      speedUsing: number;
      size: number;
      sizeGrown: number;
    };
    goTo?(token: string, code: string): boolean;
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
    /** Takes the test away and lets the rooms grow their floors again. */
    endTest?(): number;
    /** Which test is laid out, or null for a room playing as usual. */
    readonly testLaid?: string | null;
    /** Whether what is laid was laid back to front. */
    readonly testLaidBack?: boolean;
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
    /** Spends coins on a bigger or faster jelly. Optional, as above. */
    buy?(token: string, what: "size" | "speed"): boolean;
    /**
     * Lets go of a silent client entirely, purse included. Optional: an
     * older room is given up on with `clearView` and `removeJellies`.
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
  },
): {
  handle(request: IncomingMessage, response: ServerResponse): boolean;
  /** Takes over a socket handshake for this room, and says whether it did. */
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean;
  close(): void;
};
