import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import WebSocket from "ws";
import { createSharedApi } from "./shared-api.mjs";
import { SharedWorld } from "../src/shared/SharedWorld";
import { decodeSnapshot, encodeSnapshot } from "../src/shared/snapshotCodec";
import { isSharedSnapshot } from "../src/shared/SharedWorld";

let server;
let api;
const open = new Set();

afterEach(async () => {
  for (const socket of open) socket.close();
  open.clear();
  api?.close();
  if (server) {
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
  server = undefined;
  api = undefined;
});

/** A room on a real server, reached over a real socket. */
async function start(options = {}, world = new SharedWorld()) {
  api = createSharedApi(world, { encodeSnapshot, ...options });
  server = createServer((request, response) => {
    if (!api.handle(request, response)) response.writeHead(404).end();
  });
  server.on("upgrade", (request, socket, head) => {
    if (!api.upgrade(request, socket, head)) socket.destroy();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `ws://127.0.0.1:${server.address().port}`;
}

function connect(base, headers = {}) {
  const socket = new WebSocket(`${base}/api/shared/socket`, { headers });
  open.add(socket);
  return socket;
}

/**
 * Connects, and starts listening before anything can arrive.
 *
 * The first message and the handshake headers both land as soon as the socket
 * opens, so a test that awaits one of them before asking for the other can
 * miss what came first.
 */
function arrive(base, headers = {}) {
  const socket = connect(base, headers);
  const handshake = new Promise((resolve) => {
    socket.once("upgrade", (response) => resolve(response.headers));
  });

  return {
    socket,
    handshake,
    cookie: handshake.then((all) => all["set-cookie"]?.[0].split(";")[0] ?? ""),
    hello: nextSnapshot(socket),
  };
}

/** The next message, as the viewer would read it. */
function nextSnapshot(socket, accept = () => true) {
  return new Promise((resolve, reject) => {
    const onMessage = (data, isBinary) => {
      expect(isBinary).toBe(true);
      const snapshot = decodeSnapshot(new Uint8Array(data));
      if (snapshot === null || !accept(snapshot)) return;
      socket.off("message", onMessage);
      resolve(snapshot);
    };
    socket.on("message", onMessage);
    socket.once("error", reject);
    socket.once("close", () => reject(new Error("socket closed")));
  });
}

function upgradeFailure(socket) {
  return new Promise((resolve) => {
    socket.once("unexpected-response", (_request, response) => resolve(response.statusCode));
    socket.once("error", () => resolve(0));
  });
}

it("sends the room as bytes a viewer can read", async () => {
  const base = await start();
  const { socket, hello } = arrive(base);

  const first = await hello;

  expect(isSharedSnapshot(first)).toBe(true);
  // Only this client is told its own number, as on the event stream.
  expect(first.you).toBe(1);

  const later = await nextSnapshot(socket, (s) => s.sequence > first.sequence);
  expect(later.step).toBeGreaterThanOrEqual(first.step);
  expect(later.you).toBeUndefined();
});

it("hands a new client the cookie it will act with", async () => {
  const base = await start();

  const headers = await arrive(base).handshake;

  expect(headers["set-cookie"]?.join(" ")).toMatch(/jelly_client=[A-Za-z0-9_-]{22}/);
  expect(headers["set-cookie"]?.join(" ")).toMatch(/HttpOnly/);
});

it("knows a returning client by the cookie it already has", async () => {
  const base = await start();

  const me = arrive(base);
  const mine = await me.hello;
  const cookie = await me.cookie;
  me.socket.close();

  const back = await arrive(base, { cookie }).hello;

  expect(mine.you).toBe(1);
  expect(back.you).toBe(mine.you);
});

it("shows the jelly a client added over the ordinary request", async () => {
  const base = await start();
  const { socket, cookie: issued } = arrive(base);
  const cookie = await issued;

  const http = base.replace("ws://", "http://");
  const added = await fetch(`${http}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });
  expect(added.status).toBe(204);

  const withJelly = await nextSnapshot(socket, (s) => s.bodies.length > 0);
  expect(withJelly.bodies[0].owner).toBe(1);
  expect(withJelly.bodies[0].positions).toHaveLength(192);
});

it("leaves an upgrade for anything else alone", async () => {
  await start();
  const other = api.upgrade(
    { url: "/vite-hmr", headers: {} },
    { destroy: () => {}, end: () => {} },
    Buffer.alloc(0),
  );

  expect(other).toBe(false);
});

it("refuses the socket when this build cannot encode, so text still works", async () => {
  const base = await start({ encodeSnapshot: undefined });

  expect(await upgradeFailure(connect(base))).toBe(503);

  const http = base.replace("ws://", "http://");
  const stream = await fetch(`${http}/api/shared/events`);
  expect(stream.status).toBe(200);
  expect(stream.headers.get("content-type")).toBe("text/event-stream");
  await stream.body.cancel();
});

it("sends the same bytes to everyone in one cell and nothing extra", async () => {
  const base = await start();
  const watchers = [connect(base), connect(base), connect(base)];

  const payloads = await Promise.all(
    watchers.map((socket) => new Promise((resolve) => {
      let seen = 0;
      socket.on("message", (data) => {
        // The first message is this client's own, with its number in it.
        if (seen++ === 0) return;
        resolve(Buffer.from(data));
      });
    })),
  );

  expect(payloads[1].equals(payloads[0]) || payloads[2].equals(payloads[0])).toBe(true);
  for (const payload of payloads) expect(decodeSnapshot(new Uint8Array(payload)).you).toBeUndefined();
});

it("tells the room where its watchers are, so the rest of it can stop", async () => {
  const watched = [];
  const world = new SharedWorld();
  const setWatchedCells = (cells) => watched.push([...cells]);
  const base = await start({}, Object.assign(world, { setWatchedCells }));

  // Nothing is being looked at until somebody connects.
  await new Promise((resolve) => setTimeout(resolve, 120));
  expect(watched.at(-1)).toEqual([]);

  const { socket, hello } = arrive(base);
  await hello;
  const seen = watched.length;
  await new Promise((resolve) => setTimeout(resolve, 120));

  const since = watched.slice(seen);
  expect(since.length).toBeGreaterThan(0);
  for (const cells of since) expect(cells).toEqual([world.cellKeyOf("")]);

  socket.close();
});
