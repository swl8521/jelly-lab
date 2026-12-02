import { expect, it } from "vitest";
import { createServer } from "vite";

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
    const page = await fetch(`${base}/?shared=1`);
    expect(page.status).toBe(200);
  } finally {
    controller.abort();
    await server.close();
  }
}, 20000);
