import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { createSharedApi } from "./shared-api.mjs";
import { SharedWorld } from "../src/shared/SharedWorld";

let server;
let api;
afterEach(async () => {
  api?.close();
  if (server) await new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
});

it("streams the same world to two clients and resets it once for both", async () => {
  api = createSharedApi(new SharedWorld());
  server = createServer((req, res) => { if (!api.handle(req, res)) res.writeHead(404).end(); });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing address");
  const base = `http://127.0.0.1:${address.port}`;
  const a = await fetch(`${base}/api/shared/events`);
  const b = await fetch(`${base}/api/shared/events`);
  const readerA = a.body.getReader();
  const readerB = b.body.getReader();
  const readSnapshot = async (reader, epoch) => {
    let text = "";
    for (let count = 0; count < 100; count++) {
      const result = await reader.read();
      text += new TextDecoder().decode(result.value);
      const parts = text.split("\n\n");
      text = parts.pop();
      for (const part of parts) {
        const data = part.split("\n").find((line) => line.startsWith("data: "));
        if (data) { const snapshot = JSON.parse(data.slice(6)); if (snapshot.epoch === epoch) return snapshot; }
      }
    }
    throw new Error("No matching snapshot");
  };
  expect((await fetch(`${base}/api/shared/reset`, { method: "POST" })).status).toBe(403);
  expect((await fetch(`${base}/api/shared/reset`, { method: "POST", headers: { "x-jelly-action": "reset" } })).status).toBe(204);
  const [sa, sb] = await Promise.all([readSnapshot(readerA, 1), readSnapshot(readerB, 1)]);
  expect(sa.positions).toEqual(sb.positions);
  expect(sa.step).toBe(sb.step);
  expect((await fetch(`${base}/api/shared/reset`, { method: "POST", headers: { "x-jelly-action": "reset" } })).status).toBe(429);
  await Promise.all([readerA.cancel(), readerB.cancel()]);
}, 10000);
