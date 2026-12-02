import type { IncomingMessage, ServerResponse } from "node:http";

export function createSharedApi(
  world: {
    advance(seconds: number): void;
    snapshot(you?: number): unknown;
    reset(): void;
    ownerNumber(token: string): number;
    addJelly(token: string): string | null;
    removeJellies(token: string): number;
  },
  options?: { adminToken?: string },
): {
  handle(request: IncomingMessage, response: ServerResponse): boolean;
  close(): void;
};
