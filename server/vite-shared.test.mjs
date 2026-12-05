import { expect, it } from "vitest";
import { createServer } from "vite";
import { resolve } from "node:path";

it("serves the shared room directly from the dev server, without a backend proxy", async () => {
  const server = await createServer({ server: { port: 0, host: "127.0.0.1" } });
  const controller = new AbortController();
  try {
    await server.listen();
    const base = `http://127.0.0.1:${server.httpServer.address().port}`;
    const response = await fetch(`${base}/api/shared/events`, { signal: controller.signal });
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const frame = new TextDecoder().decode((await response.body.getReader().read()).value);
    expect(frame).toContain('"bodies":');
    // The dev server issues the same anonymous token as production.
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    // Starting the room over is for the operator, and development configures
    // no token, so there is no way in.
    const reset = await fetch(`${base}/api/shared/reset`, { method: "POST", headers: { "x-jelly-action": "reset" } });
    expect(reset.status).toBe(403);
    const page = await fetch(`${base}/`);
    expect(page.status).toBe(200);
  } finally {
    controller.abort();
    await server.close();
  }
}, 60000);

it("replaces the cached world when shared physics code changes", async () => {
  const server = await createServer({server: {port: 0, host: "127.0.0.1"}});
  const controller = new AbortController();
  const after = new AbortController();
  try {
    await server.listen();
    const oldHttp = server.httpServer;
    const base = `http://127.0.0.1:${oldHttp.address().port}`;
    const response = await fetch(`${base}/api/shared/events`, {signal: controller.signal});
    await response.body.getReader().read();
    const cookie = response.headers.get("set-cookie").split(";")[0];
    const added = await fetch(`${base}/api/shared/jelly`, {method: "POST", headers: {cookie, "x-jelly-action": "jelly"}});
    expect(added.status).toBe(204);
    // Simulate the file-watch event without modifying the repository or the user's running server.
    server.watcher.emit("change", resolve("src/shared/SharedWorld.ts"));
    await expect.poll(() => server.httpServer !== oldHttp && server.httpServer.listening, {timeout: 40000, interval: 50}).toBe(true);
    const next = `http://127.0.0.1:${server.httpServer.address().port}`;
    const stream = await fetch(`${next}/api/shared/events`, {signal: after.signal});
    const frame = new TextDecoder().decode((await stream.body.getReader().read()).value);
    const snapshot = JSON.parse(frame.split("\n").find(line => line.startsWith("data: ")).slice(6));
    // Nothing divides a jelly any more; the growth limit is still sent.
    expect(snapshot.scaleLimit).toBe(2);
    expect(snapshot.bodies).toHaveLength(0); // A fresh world, not the old instance retained by the API closure.
  } finally {
    controller.abort();
    after.abort();
    await server.close();
  }
}, 60000);

/**
 * The one thing only the real wiring can say.
 *
 * Every test of the room builds its world by hand, and a world built by hand
 * is given a ground function that is right. The servers build theirs from the
 * height asset through `readMoonGround`, and the floor of a round room is
 * **how far the surface is from the middle of the Moon** - not how high it is
 * over a flat map, which is what the flat floor's builder answers and what
 * all three entry points were still handing over. A room floored at two and a
 * half units from the Moon's centre swallows every jelly in it: they fall a
 * hundred and seventy units, out of sight under the ground the page draws.
 *
 * So this asks the dev server for a jelly and then where it is.
 */
it("stands a jelly on the Moon's surface, not near its centre", async () => {
  const { MOON_SPHERE_RADIUS } = await import("../src/world/moon.ts");
  const server = await createServer({ server: { port: 0, host: "127.0.0.1" } });
  const controller = new AbortController();
  try {
    await server.listen();
    const base = `http://127.0.0.1:${server.httpServer.address().port}`;
    const response = await fetch(`${base}/api/shared/events`, { signal: controller.signal });
    await response.body.getReader().read();
    const cookie = response.headers.get("set-cookie").split(";")[0];

    const added = await fetch(`${base}/api/shared/jelly`, {
      method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
    });
    expect(added.status).toBe(204);

    const mine = await (await fetch(`${base}/api/shared/mine`, { headers: { cookie } })).json();
    const far = Math.hypot(mine.x, mine.y, mine.z);

    // Within the relief and a jelly's own height of the nominal radius. The
    // ground itself moves a few units up and down; the middle of the Moon is
    // a hundred and seventy away.
    expect(far).toBeGreaterThan(MOON_SPHERE_RADIUS - 8);
    expect(far).toBeLessThan(MOON_SPHERE_RADIUS + 8);
  } finally {
    controller.abort();
    await server.close();
  }
}, 60000);
