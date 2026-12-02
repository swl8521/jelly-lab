import type { IncomingMessage, ServerResponse } from "node:http";

export function createSharedApi(world: {
  advance(seconds: number): void;
  snapshot(): unknown;
  reset(): void;
}): {
  handle(request: IncomingMessage, response: ServerResponse): boolean;
  close(): void;
};
