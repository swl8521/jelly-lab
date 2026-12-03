import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { createSharedApi } from "./shared-api.mjs";
import { SharedWorld } from "../src/shared/SharedWorld";
import { createWorldBounds } from "../src/physics/WorldBounds";
import { cellKeyOf } from "../src/shared/aoi";

let server;
let api;

afterEach(async () => {
  api?.close();
  if (server) {
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
});

async function start(options, world = new SharedWorld()) {
  api = createSharedApi(world, options);
  server = createServer((req, res) => { if (!api.handle(req, res)) res.writeHead(404).end(); });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing address");
  return `http://127.0.0.1:${address.port}`;
}

/** Reads events until one satisfies `match`. */
async function readSnapshot(reader, match) {
  let text = "";
  for (let count = 0; count < 200; count++) {
    const result = await reader.read();
    text += new TextDecoder().decode(result.value);
    const parts = text.split("\n\n");
    text = parts.pop();
    for (const part of parts) {
      const data = part.split("\n").find((line) => line.startsWith("data: "));
      if (!data) continue;
      const snapshot = JSON.parse(data.slice(6));
      if (match(snapshot)) return snapshot;
    }
  }
  throw new Error("No matching snapshot");
}

function cookieOf(response) {
  const header = response.headers.get("set-cookie");
  if (!header) throw new Error("No cookie issued");
  return header.split(";")[0];
}

it("streams one world to two clients and tells each only its own number", async () => {
  const base = await start();

  const a = await fetch(`${base}/api/shared/events`);
  const b = await fetch(`${base}/api/shared/events`);
  const cookieA = cookieOf(a);
  const cookieB = cookieOf(b);

  expect(cookieA).not.toBe(cookieB);
  // The token must never be reachable from a script.
  expect(a.headers.get("set-cookie")).toContain("HttpOnly");
  expect(a.headers.get("set-cookie")).toContain("SameSite=Strict");

  const readerA = a.body.getReader();
  const readerB = b.body.getReader();

  const first = await readSnapshot(readerA, (s) => s.you !== undefined);
  const firstB = await readSnapshot(readerB, (s) => s.you !== undefined);

  expect(first.you).not.toBe(firstB.you);

  const [sa, sb] = await Promise.all([
    readSnapshot(readerA, (s) => s.you === undefined),
    readSnapshot(readerB, (s) => s.you === undefined),
  ]);

  // Everyone past the handshake receives exactly the same payload.
  expect(sa.bodies.length).toBe(sb.bodies.length);
  expect(sb.you).toBeUndefined();

  await Promise.all([readerA.cancel(), readerB.cancel()]);
}, 10000);

it("lets a client add and take back its own jelly", async () => {
  const base = await start();

  const stream = await fetch(`${base}/api/shared/events`);
  const cookie = cookieOf(stream);
  const reader = stream.body.getReader();
  const hello = await readSnapshot(reader, (s) => s.you !== undefined);

  const add = () => fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });

  expect((await add()).status).toBe(204);

  // The room starts empty, so this is the only jelly in it.
  const withMine = await readSnapshot(reader, (s) => s.bodies.length === 1);
  expect(withMine.bodies[0].owner).toBe(hello.you);

  // One each, so the room stays usable.
  expect((await add()).status).toBe(409);

  const remove = await fetch(`${base}/api/shared/jelly`, {
    method: "DELETE", headers: { cookie, "x-jelly-action": "jelly" },
  });
  expect(remove.status).toBe(204);

  await readSnapshot(reader, (s) => s.bodies.length === 0);
  await reader.cancel();
}, 10000);

it("refuses jelly changes without a token or from another site", async () => {
  const base = await start();
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  const noToken = await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { "x-jelly-action": "jelly" },
  });
  expect(noToken.status).toBe(403);

  const noHeader = await fetch(`${base}/api/shared/jelly`, { method: "POST", headers: { cookie } });
  expect(noHeader.status).toBe(403);

  const crossSite = await fetch(`${base}/api/shared/jelly`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "jelly", "sec-fetch-site": "cross-site" },
  });
  expect(crossSite.status).toBe(403);
});

it("ignores a made-up cookie value", async () => {
  const base = await start();

  const response = await fetch(`${base}/api/shared/jelly`, {
    method: "POST",
    headers: { cookie: "jelly_client=not a real token", "x-jelly-action": "jelly" },
  });

  expect(response.status).toBe(403);
});

it("passes a pull through and refuses one without a token", async () => {
  const base = await start();
  const stream = await fetch(`${base}/api/shared/events`);
  const cookie = cookieOf(stream);
  const reader = stream.body.getReader();
  await readSnapshot(reader, (s) => s.you !== undefined);

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });
  const placed = await readSnapshot(reader, (s) => s.bodies.length === 1);
  const point = {
    x: placed.bodies[0].positions[0],
    y: placed.bodies[0].positions[1],
    z: placed.bodies[0].positions[2],
  };

  const pull = (body, headers = {}) => fetch(`${base}/api/shared/grab`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "grab", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

  expect((await pull(point)).status).toBe(204);
  expect((await pull({ ...point, y: point.y + 0.4 })).status).toBe(204);

  // Refused rather than clamped silently, and told apart from a body the
  // server could not read at all.
  expect((await pull({ ...point, x: 1e6 })).status).toBe(409);
  expect((await pull({ x: "up" })).status).toBe(400);

  const noToken = await fetch(`${base}/api/shared/grab`, {
    method: "POST",
    headers: { "x-jelly-action": "grab", "content-type": "application/json" },
    body: JSON.stringify(point),
  });
  expect(noToken.status).toBe(403);

  const release = await fetch(`${base}/api/shared/grab`, {
    method: "DELETE", headers: { cookie, "x-jelly-action": "grab" },
  });
  expect(release.status).toBe(204);

  await reader.cancel();
}, 10000);

it("lets go of a named pull and refuses a name it cannot read", async () => {
  const base = await start();
  const stream = await fetch(`${base}/api/shared/events`);
  const cookie = cookieOf(stream);
  const reader = stream.body.getReader();
  await readSnapshot(reader, (s) => s.you !== undefined);

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });
  const placed = await readSnapshot(reader, (s) => s.bodies.length === 1);
  const point = {
    x: placed.bodies[0].positions[0],
    y: placed.bodies[0].positions[1],
    z: placed.bodies[0].positions[2],
  };

  const pull = (body) => fetch(`${base}/api/shared/grab`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "grab", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  expect((await pull({ ...point, drag: "pull-1" })).status).toBe(204);

  const release = await fetch(`${base}/api/shared/grab?drag=pull-1`, {
    method: "DELETE", headers: { cookie, "x-jelly-action": "grab" },
  });
  expect(release.status).toBe(204);

  // The move the client sent just before letting go, arriving just after it:
  // refused rather than taken as the start of a new pull.
  expect((await pull({ ...point, drag: "pull-1" })).status).toBe(409);
  // A new pull is not affected.
  expect((await pull({ ...point, drag: "pull-2" })).status).toBe(204);

  expect((await pull({ ...point, drag: "no spaces allowed" })).status).toBe(400);
  const badRelease = await fetch(`${base}/api/shared/grab?drag=${"x".repeat(40)}`, {
    method: "DELETE", headers: { cookie, "x-jelly-action": "grab" },
  });
  expect(badRelease.status).toBe(400);

  await reader.cancel();
}, 10000);

it("will not let one client pull another client's jelly", async () => {
  const base = await start();

  const owner = await fetch(`${base}/api/shared/events`);
  const ownerCookie = cookieOf(owner);
  const ownerReader = owner.body.getReader();
  await readSnapshot(ownerReader, (s) => s.you !== undefined);

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie: ownerCookie, "x-jelly-action": "jelly" },
  });
  const placed = await readSnapshot(ownerReader, (s) => s.bodies.length === 1);
  const point = {
    x: placed.bodies[0].positions[0],
    y: placed.bodies[0].positions[1],
    z: placed.bodies[0].positions[2],
  };

  const stranger = await fetch(`${base}/api/shared/events`);
  const strangerCookie = cookieOf(stranger);
  const strangerReader = stranger.body.getReader();

  const attempt = await fetch(`${base}/api/shared/grab`, {
    method: "POST",
    headers: {
      cookie: strangerCookie, "x-jelly-action": "grab", "content-type": "application/json",
    },
    body: JSON.stringify(point),
  });

  // Holding a token only speaks for that client's own jelly.
  expect(attempt.status).toBe(409);

  await Promise.all([ownerReader.cancel(), strangerReader.cancel()]);
}, 10000);

it("paints only the caller's own jelly", async () => {
  const base = await start();

  const owner = await fetch(`${base}/api/shared/events`);
  const ownerCookie = cookieOf(owner);
  const ownerReader = owner.body.getReader();
  await readSnapshot(ownerReader, (s) => s.you !== undefined);

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie: ownerCookie, "x-jelly-action": "jelly" },
  });
  await readSnapshot(ownerReader, (s) => s.bodies.length === 1);

  const paint = (cookie, body) => fetch(`${base}/api/shared/color`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "color", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  expect((await paint(ownerCookie, { color: 0x112233 })).status).toBe(204);
  const painted = await readSnapshot(ownerReader, (s) => s.bodies[0]?.color === 0x112233);
  expect(painted.bodies[0].color).toBe(0x112233);

  expect((await paint(ownerCookie, { color: "red" })).status).toBe(400);
  expect((await paint(ownerCookie, { color: -5 })).status).toBe(409);

  const stranger = await fetch(`${base}/api/shared/events`);
  const strangerCookie = cookieOf(stranger);
  const strangerReader = stranger.body.getReader();

  // Having a token speaks for that client's own jelly and no other.
  expect((await paint(strangerCookie, { color: 0x445566 })).status).toBe(409);

  await Promise.all([ownerReader.cancel(), strangerReader.cancel()]);
}, 10000);

it("pushes only the caller's own jelly", async () => {
  const base = await start();

  const owner = await fetch(`${base}/api/shared/events`);
  const ownerCookie = cookieOf(owner);
  const ownerReader = owner.body.getReader();
  await readSnapshot(ownerReader, (s) => s.you !== undefined);

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie: ownerCookie, "x-jelly-action": "jelly" },
  });
  await readSnapshot(ownerReader, (s) => s.bodies.length === 1);

  const shove = (cookie, body) => fetch(`${base}/api/shared/push`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "push", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  expect((await shove(ownerCookie, { x: 1, z: 0 })).status).toBe(204);
  expect((await shove(ownerCookie, { x: 0, z: 0 })).status).toBe(409);
  expect((await shove(ownerCookie, { x: "left", z: 0 })).status).toBe(400);

  const stranger = await fetch(`${base}/api/shared/events`);
  const strangerCookie = cookieOf(stranger);
  const strangerReader = stranger.body.getReader();

  expect((await shove(strangerCookie, { x: 1, z: 0 })).status).toBe(409);

  await Promise.all([ownerReader.cancel(), strangerReader.cancel()]);
}, 10000);

it("only lets the operator start the room over", async () => {
  const base = await start({ adminToken: "s3cret" });
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  // A visitor cannot, however the request is dressed up.
  const asVisitor = await fetch(`${base}/api/shared/reset`, {
    method: "POST", headers: { cookie, "x-jelly-action": "reset" },
  });
  expect(asVisitor.status).toBe(403);

  const wrongToken = await fetch(`${base}/api/shared/reset`, {
    method: "POST", headers: { "x-jelly-admin": "guess" },
  });
  expect(wrongToken.status).toBe(403);

  const asOperator = await fetch(`${base}/api/shared/reset`, {
    method: "POST", headers: { "x-jelly-admin": "s3cret" },
  });
  expect(asOperator.status).toBe(204);
});

it("closes the door entirely when no operator token is configured", async () => {
  const base = await start({ adminToken: "" });

  const response = await fetch(`${base}/api/shared/reset`, {
    method: "POST", headers: { "x-jelly-admin": "" },
  });

  expect(response.status).toBe(403);
});

/**
 * A world where the second client to arrive stands far away from the jellies.
 *
 * Both jellies are placed near the middle, within a jelly width of each other,
 * so where the clients stand is what decides here rather than the spawn - which
 * part of the world each client is sent is the point. Whether a given distance
 * is near enough is measured in src/shared/interestArea.test.ts instead.
 */
class RoomWithSomebodyFarAway extends SharedWorld {
  #arrivals = new Map();

  cellKeyOf(token) {
    if (!this.#arrivals.has(token)) this.#arrivals.set(token, this.#arrivals.size);
    return this.#arrivals.get(token) === 0 ? super.cellKeyOf(token) : cellKeyOf(300, 0);
  }
}

it("sends each client the part of the world it is standing in", async () => {
  const base = await start(
    undefined,
    new RoomWithSomebodyFarAway({ bounds: createWorldBounds(400, { interestRadius: 1 }) }),
  );

  const first = await fetch(`${base}/api/shared/events`);
  const firstCookie = cookieOf(first);
  const firstReader = first.body.getReader();
  await readSnapshot(firstReader, (s) => s.you !== undefined);

  const second = await fetch(`${base}/api/shared/events`);
  const secondCookie = cookieOf(second);
  const secondReader = second.body.getReader();
  await readSnapshot(secondReader, (s) => s.you !== undefined);

  for (const cookie of [firstCookie, secondCookie]) {
    await fetch(`${base}/api/shared/jelly`, {
      method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
    });
  }

  // The client standing among them is sent both jellies; the one far away is
  // sent none of them, out of the same room on the same tick.
  const mine = await readSnapshot(firstReader, (s) => s.bodies.length === 2);
  const theirs = await readSnapshot(secondReader, (s) => s.sequence >= mine.sequence);

  expect(mine.bodies.map((body) => body.owner).sort()).toEqual([1, 2]);
  expect(theirs.bodies).toHaveLength(0);
  expect(theirs.pieces).toHaveLength(0);

  await firstReader.cancel();
  await secondReader.cancel();
}, 10000);

it("sends everyone in the default room the same whole world", async () => {
  const base = await start();

  const first = await fetch(`${base}/api/shared/events`);
  const firstCookie = cookieOf(first);
  const firstReader = first.body.getReader();
  await readSnapshot(firstReader, (s) => s.you !== undefined);

  const second = await fetch(`${base}/api/shared/events`);
  const secondCookie = cookieOf(second);
  const secondReader = second.body.getReader();
  await readSnapshot(secondReader, (s) => s.you !== undefined);

  for (const cookie of [firstCookie, secondCookie]) {
    await fetch(`${base}/api/shared/jelly`, {
      method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
    });
  }

  const mine = await readSnapshot(firstReader, (s) => s.bodies.length === 2);
  const theirs = await readSnapshot(secondReader, (s) => s.bodies.length === 2);

  expect(mine.bodies.map((body) => body.owner).sort()).toEqual([1, 2]);
  expect(theirs.bodies.map((body) => body.owner).sort()).toEqual([1, 2]);

  await firstReader.cancel();
  await secondReader.cancel();
}, 10000);
