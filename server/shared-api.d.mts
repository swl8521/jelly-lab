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
    ownerNumber(token: string): number;
    addJelly(token: string): string | null;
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
    push(token: string, x: number, z: number): boolean;
  },
  options?: {
    adminToken?: string;
    /** Turns a snapshot into bytes. Without it there is no socket transport. */
    encodeSnapshot?: (snapshot: never) => Uint8Array;
  },
): {
  handle(request: IncomingMessage, response: ServerResponse): boolean;
  /** Takes over a socket handshake for this room, and says whether it did. */
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean;
  close(): void;
};
