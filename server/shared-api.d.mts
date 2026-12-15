import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * What this server holds for the page: the creatures, and the stones that
 * are placed where a person lands.
 *
 * Each register is optional. Without one its routes answer 404 and the page
 * plays on alone.
 */
export function createSharedApi(
  options?: {
    adminToken?: string;
    /**
     * The Moon's creatures, read off this server's own traffic. Without it
     * the creature route answers 404 and the page draws none.
     */
    creatures?: import("./creatures.d.mts").CreatureRegister;
    /**
     * The stones. Without it a visit has nowhere of its own to begin and
     * nothing at its feet.
     */
    stones?: import("./stones.d.mts").StonesRegister;
    /** For tests: the counter that holds one browser to a rate. */
    limiter?: { allow(name: string, most: number, overMs: number): boolean };
  },
): {
  handle(request: IncomingMessage, response: ServerResponse): boolean;
  close(): void;
};
