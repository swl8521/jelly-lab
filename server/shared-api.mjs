import { randomBytes } from "node:crypto";

const COOKIE = "jelly_client";
/** A client that has been gone this long loses the jelly it was holding. */
const ABANDON_MS = 120_000;

function readToken(request) {
  const header = request.headers.cookie;
  if (!header) return null;

  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== COOKIE) continue;

    const value = rest.join("=");
    // Only our own shape is accepted, so a hand-written cookie cannot be used
    // to probe for other tokens.
    return /^[A-Za-z0-9_-]{22}$/.test(value) ? value : null;
  }

  return null;
}

/**
 * SSE transport for the single prototype room.
 *
 * A client is recognised by an opaque token the server issues in a cookie:
 * no sign-in, and nothing about the person is read or stored. The cookie is
 * HttpOnly, so a script cannot take it; clients learn only their own owner
 * number, and tokens are never broadcast.
 */
export function createSharedApi(world, options = {}) {
  const adminToken = options.adminToken ?? process.env.JELLY_ADMIN_TOKEN ?? "";
  const clients = new Set();
  const lastSeen = new Map();
  let previous = performance.now();

  const timer = setInterval(() => {
    const now = performance.now();
    world.advance(Math.min((now - previous) / 1000, 0.1));
    previous = now;

    const message = `data: ${JSON.stringify(world.snapshot())}\n\n`;

    for (const client of clients) {
      if (!client.write(message)) {
        clients.delete(client);
        client.destroy();
      }
    }

    // Jellies whose owner has been away too long are released, or the room
    // would fill up with abandoned ones.
    for (const [token, seen] of lastSeen) {
      if (now - seen < ABANDON_MS) continue;
      lastSeen.delete(token);
      world.removeJellies(token);
    }
  }, 50);
  timer.unref();

  function sameOrigin(request, action) {
    return request.headers["x-jelly-action"] === action
      && request.headers["sec-fetch-site"] !== "cross-site";
  }

  function touch(token) {
    lastSeen.set(token, performance.now());
  }

  return {
    handle(request, response) {
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      if (!path.startsWith("/api/shared/")) return false;

      if (path === "/api/shared/events" && request.method === "GET") {
        if (clients.size >= 32) {
          response.writeHead(503).end();
          return true;
        }

        let token = readToken(request);
        const headers = {
          "content-type": "text/event-stream",
          "cache-control": "no-store, no-transform",
          "connection": "keep-alive",
          "x-accel-buffering": "no",
        };

        if (!token) {
          token = randomBytes(16).toString("base64url");
          // HttpOnly so no script can read or lend it; Strict so another site
          // cannot act as this client.
          headers["set-cookie"] =
            `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api/shared; Max-Age=86400`;
        }

        touch(token);
        response.writeHead(200, headers);
        // Only this client is told its own number.
        response.write(
          `retry: 1000\ndata: ${JSON.stringify(world.snapshot(world.ownerNumber(token)))}\n\n`,
        );
        clients.add(response);
        response.on("close", () => clients.delete(response));
        return true;
      }

      if (path === "/api/shared/jelly") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "jelly")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        if (request.method === "POST") {
          const added = world.addJelly(token);
          response.writeHead(added ? 204 : 409, { "cache-control": "no-store" }).end();
          return true;
        }

        if (request.method === "DELETE") {
          const removed = world.removeJellies(token);
          response.writeHead(removed > 0 ? 204 : 404, { "cache-control": "no-store" }).end();
          return true;
        }

        response.writeHead(405).end();
        return true;
      }

      if (path === "/api/shared/reset" && request.method === "POST") {
        // Starting the room over is for whoever runs it. Without a configured
        // token there is no way in at all.
        if (!adminToken || request.headers["x-jelly-admin"] !== adminToken) {
          response.writeHead(403).end();
          return true;
        }

        world.reset();
        lastSeen.clear();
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
      lastSeen.clear();
    },
  };
}
