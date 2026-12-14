import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * What this server holds for the page: the creatures, each browser's own
 * record, and the analysis that says what a rock was.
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
     * The analysis lab. Without it the page can mine but cannot find out
     * what it has mined.
     */
    lab?: import("./lab.d.mts").LabRegister;
    /** For tests: the counter that holds back a flood of code tries. */
    limiter?: { allow(name: string, most: number, overMs: number): boolean };
  },
): {
  handle(request: IncomingMessage, response: ServerResponse): boolean;
  close(): void;
};
