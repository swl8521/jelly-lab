import { randomBytes } from "node:crypto";

const COOKIE = "jelly_client";
/** A client that has been gone this long loses the jelly it was holding. */
const ABANDON_MS = 120_000;
/** A blocked socket may recover; disconnect only when it has not drained for this long. */
const DRAIN_TIMEOUT_MS = 10_000;

/** Reads a small JSON body. Anything larger than a point is refused. */
async function readBody(request) {
  let size = 0;
  const chunks = [];

  for await (const chunk of request) {
    size += chunk.length;
    if (size > 256) return null;
    chunks.push(chunk);
  }

  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

/**
 * The name of one pull, from the click to the release.
 *
 * Only our own client sends it, and its shape is fixed, so anything else is
 * a client that should be fixed rather than guessed at.
 */
function asDrag(value) {
  if (value === undefined || value === null) return undefined;
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(value) ? value : null;
}

function asPoint(value) {
  if (!value) return null;
  const { x, y, z } = value;
  if (![x, y, z].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  return { x, y, z };
}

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
  /** Which client holds which token, so each is sent the part of the world it is in. */
  const tokenByClient = new Map();
  /** When a client's socket first refused more data, so a stall can be told from a pause. */
  const blockedSince = new Map();
  const lastSeen = new Map();
  let previous = performance.now();

  const timer = setInterval(() => {
    const now = performance.now();
    world.advance(Math.min((now - previous) / 1000, 0.1));
    previous = now;

    // Which part of the world each client is in. Clients in the same cell
    // share one payload, so the work of encoding does not grow with the
    // number of people watching.
    const cellByClient = new Map();
    for (const client of clients) {
      cellByClient.set(client, world.cellKeyOf(tokenByClient.get(client) ?? ""));
    }

    const messages = new Map();
    for (const [key, snapshot] of world.snapshotsByCell(cellByClient.values())) {
      messages.set(key, `data: ${JSON.stringify(snapshot)}\n\n`);
    }

    for (const client of clients) {
      const blockedAt = blockedSince.get(client);
      if (blockedAt !== undefined) {
        // A false write means the current frame WAS accepted, but more should
        // wait. Keeping no backlog is the point: once the socket drains, the
        // next tick sends only the newest snapshot.
        if (now - blockedAt > DRAIN_TIMEOUT_MS) client.destroy();
        continue;
      }

      const message = messages.get(cellByClient.get(client));
      if (message !== undefined) send(client, message, now);
    }

    // Jellies whose owner has been away too long are released, or the room
    // would fill up with abandoned ones.
    for (const [token, seen] of lastSeen) {
      if (now - seen < ABANDON_MS) continue;
      lastSeen.delete(token);
      world.endGrab(token);
      world.removeJellies(token);
    }
  }, 50);
  timer.unref();

  function sameOrigin(request, action) {
    return request.headers["x-jelly-action"] === action
      && request.headers["sec-fetch-site"] !== "cross-site";
  }

  function send(response, message, now = performance.now()) {
    if (!response.write(message)) blockedSince.set(response, now);
  }

  function touch(token) {
    lastSeen.set(token, performance.now());
  }

  return {
    handle(request, response) {
      const url = new URL(request.url ?? "/", "http://localhost");
      const path = url.pathname;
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
        clients.add(response);
        tokenByClient.set(response, token);
        response.on("drain", () => blockedSince.delete(response));
        response.on("close", () => {
          clients.delete(response);
          tokenByClient.delete(response);
          blockedSince.delete(response);
        });
        // Only this client is told its own number, and only the part of the
        // world it is standing in.
        const first = world.snapshot(world.ownerNumber(token), world.cellKeyOf(token));
        send(response, `retry: 1000\ndata: ${JSON.stringify(first)}\n\n`);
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

      if (path === "/api/shared/color" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "color")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          const color = value?.color;

          if (typeof color !== "number") {
            response.writeHead(400).end();
            return;
          }

          const painted = world.setColor(token, color);
          response.writeHead(painted ? 204 : 409, { "cache-control": "no-store" }).end();
        });

        return true;
      }

      if (path === "/api/shared/push" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "push")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          const x = value?.x;
          const z = value?.z;

          if (typeof x !== "number" || typeof z !== "number") {
            response.writeHead(400).end();
            return;
          }

          const pushed = world.push(token, x, z);
          response.writeHead(pushed ? 204 : 409, { "cache-control": "no-store" }).end();
        });

        return true;
      }

      if (path === "/api/shared/grab") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "grab")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        if (request.method === "DELETE") {
          // In the query rather than a body, so the release can still be sent
          // with keepalive as the page goes away.
          const drag = asDrag(url.searchParams.get("drag"));

          if (drag === null) {
            response.writeHead(400).end();
            return true;
          }

          world.endGrab(token, drag);
          response.writeHead(204, { "cache-control": "no-store" }).end();
          return true;
        }

        if (request.method !== "POST") {
          response.writeHead(405).end();
          return true;
        }

        readBody(request).then((value) => {
          const point = asPoint(value);
          const drag = asDrag(value?.drag);

          if (!point || drag === null) {
            response.writeHead(400).end();
            return;
          }

          // Moving an existing hold is the common case; the first call takes
          // hold. Either way the server decides whether this client may, and
          // the drag name keeps a late message from starting a pull nobody
          // asked for.
          const held = world.moveGrab(token, point, drag) || world.beginGrab(token, point, drag);
          response.writeHead(held ? 204 : 409, { "cache-control": "no-store" }).end();
        });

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
      tokenByClient.clear();
      blockedSince.clear();
      lastSeen.clear();
    },
  };
}
