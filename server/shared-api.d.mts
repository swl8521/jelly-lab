import type { IncomingMessage, ServerResponse } from "node:http";

export function createSharedApi(
  world: {
    advance(seconds: number): void;
    snapshot(you?: number): unknown;
    reset(): void;
    ownerNumber(token: string): number;
    addJelly(token: string): string | null;
    removeJellies(token: string): number;
    beginGrab(token: string, point: { x: number; y: number; z: number }): boolean;
    moveGrab(token: string, point: { x: number; y: number; z: number }): boolean;
    endGrab(token: string): boolean;
    setColor(token: string, color: number): boolean;
    push(token: string, x: number, z: number): boolean;
  },
  options?: { adminToken?: string },
): {
  handle(request: IncomingMessage, response: ServerResponse): boolean;
  close(): void;
};
