import { expect, it } from "vitest";
import { createServer } from "vite";
import { resolve } from "node:path";

/**
 * The dev server answers the shared routes itself, with no backend proxy.
 *
 * Every other test of the API builds the registers by hand and wires them to
 * a bare `node:http` server. This one asks the real dev server, which is the
 * only place the plugin's own wiring can be wrong.
 */
it("serves the shared routes directly from the dev server, without a backend proxy", async () => {
  const server = await createServer({ server: { port: 0, host: "127.0.0.1" } });
  try {
    await server.listen();
    const base = `http://127.0.0.1:${server.httpServer.address().port}`;

    const creatures = await fetch(`${base}/api/shared/creatures?since=0`);
    expect(creatures.status).toBe(200);
    const seen = await creatures.json();
    expect(seen).toMatchObject({ whole: true });
    expect(Array.isArray(seen.creatures)).toBe(true);
    // The page works every creature's position out from this, never from the
    // browser's own clock.
    expect(seen.clock).toBeTypeOf("number");

    // Nothing answers the analysis routes any more (2026-12-15, 1-b).
    const lab = await fetch(`${base}/api/shared/lab`);
    expect(lab.status).toBe(404);

    // The dev server places stones and issues the same anonymous token as
    // production, so a visit can be watched on localhost.
    const stones = await fetch(`${base}/api/shared/stones?since=0`, {
      headers: { "x-jelly-action": "stones", "sec-fetch-site": "same-origin" },
    });
    expect(stones.status).toBe(200);
    expect(stones.headers.get("set-cookie")).toContain("HttpOnly");
    expect(await stones.json()).toMatchObject({ whole: true });

    // Hatching a creature by hand is for the operator, and development
    // configures no token, so there is no way in.
    const made = await fetch(`${base}/api/shared/creatures`, {
      method: "POST", body: JSON.stringify({ userAgent: "Googlebot" }),
      headers: { "content-type": "application/json" },
    });
    expect(made.status).toBe(403);

    const page = await fetch(`${base}/`);
    expect(page.status).toBe(200);
  } finally {
    await server.close();
  }
}, 60000);

/**
 * The API closure holds the registers it was made with, so a change to the
 * API file alone would leave the old ones answering. The plugin restarts the
 * whole server instead.
 */
it("replaces the cached API when the shared API code changes", async () => {
  const server = await createServer({ server: { port: 0, host: "127.0.0.1" } });
  try {
    await server.listen();
    const oldHttp = server.httpServer;
    // Simulate the file-watch event without modifying the repository or the
    // user's running server.
    server.watcher.emit("change", resolve("server/shared-api.mjs"));
    await expect
      .poll(() => server.httpServer !== oldHttp && server.httpServer.listening,
        { timeout: 40000, interval: 50 })
      .toBe(true);

    const next = `http://127.0.0.1:${server.httpServer.address().port}`;
    const creatures = await fetch(`${next}/api/shared/creatures?since=0`);
    expect(creatures.status).toBe(200);
  } finally {
    await server.close();
  }
}, 60000);
