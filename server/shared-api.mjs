/** SSE transport for the single prototype room. No per-client physics. */
export function createSharedApi(world) {
  const clients = new Set();
  let previous = performance.now();
  let lastReset = -Infinity;
  const timer = setInterval(() => {
    const now = performance.now();
    world.advance(Math.min((now - previous) / 1000, 0.1));
    previous = now;
    const message = `data: ${JSON.stringify(world.snapshot())}\n\n`;
    for (const client of clients) {
      if (!client.write(message)) { clients.delete(client); client.destroy(); }
    }
  }, 50);
  timer.unref();
  return {
    handle(request, response) {
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      if (!path.startsWith("/api/shared/")) return false;
      if (path === "/api/shared/events" && request.method === "GET") {
        if (clients.size >= 32) { response.writeHead(503).end(); return true; }
        response.writeHead(200, {
          "content-type": "text/event-stream", "cache-control": "no-store, no-transform",
          "connection": "keep-alive", "x-accel-buffering": "no",
        });
        response.write(`retry: 1000\ndata: ${JSON.stringify(world.snapshot())}\n\n`);
        clients.add(response);
        response.on("close", () => clients.delete(response));
        return true;
      }
      if (path === "/api/shared/reset" && request.method === "POST") {
        // Require a same-origin custom-header fetch; cross-origin forms cannot reset the room.
        if (request.headers["x-jelly-action"] !== "reset" || request.headers["sec-fetch-site"] === "cross-site") {
          response.writeHead(403).end(); return true;
        }
        if (performance.now() - lastReset < 1000) { response.writeHead(429).end(); return true; }
        lastReset = performance.now();
        world.reset();
        response.writeHead(204, { "cache-control": "no-store" }).end();
        return true;
      }
      response.writeHead(404).end();
      return true;
    },
    close() {
      clearInterval(timer);
      for (const client of clients) client.end();
      clients.clear();
    },
  };
}
