import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * What the Moon shares between browsers: the rare rocks, the country board
 * and the creatures.
 *
 * Each register is optional. Without one its routes answer 404 and the page
 * plays on alone.
 */
export function createSharedApi(
  options?: {
    adminToken?: string;
    /**
     * Who took which rare rock. Without it the Moon is every browser's own:
     * the shared-rock routes answer 404 and the page plays on alone.
     */
    rocks?: import("./rocks.d.mts").RockRegister;
    /** The country board. Without it the Moon keeps no score. */
    nations?: import("./nations.d.mts").NationRegister;
    /**
     * The Moon's creatures, read off this server's own traffic. Without it
     * the creature route answers 404 and the page draws none.
     */
    creatures?: import("./creatures.d.mts").CreatureRegister;
    /**
     * The analysis lab. Without it the page can mine but cannot find out
     * what it has mined.
     */
    lab?: import("./lab.d.mts").LabRegister;
    /** Who says what a rock is. Shared with every register. */
    judge?: import("./judge.d.mts").Judge;
    /** For tests: the counter that holds back a flood of code tries. */
    limiter?: { allow(name: string, most: number, overMs: number): boolean };
  },
): {
  handle(request: IncomingMessage, response: ServerResponse): boolean;
  close(): void;
};
