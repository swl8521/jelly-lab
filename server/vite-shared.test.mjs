import { expect, it } from "vitest";
import { createServer } from "vite";

it("serves shared SSE and reset directly from the dev server without a backend proxy", async () => {
  const server = await createServer({ server: { port: 0, host: "127.0.0.1" } });
  const controller = new AbortController();
  try {
    await server.listen();
    const base = `http://127.0.0.1:${server.httpServer.address().port}`;
    const response = await fetch(`${base}/api/shared/events`, { signal: controller.signal });
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const frame = new TextDecoder().decode((await response.body.getReader().read()).value);
    expect(frame).toContain('"positions":');
    const reset = await fetch(`${base}/api/shared/reset`, { method: "POST", headers: { "x-jelly-action": "reset" } });
    expect(reset.status).toBe(204);
    const page = await fetch(`${base}/?shared=1`);
    expect(page.status).toBe(200);
  } finally {
    controller.abort();
    await server.close();
  }
}, 20000);
