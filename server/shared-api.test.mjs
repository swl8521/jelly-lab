import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { createSharedApi } from "./shared-api.mjs";
import { createPlayers } from "./players.mjs";
import { SPEED_STEPS, SharedWorld } from "../src/shared/SharedWorld";
import { MAX_JELLY_SCALE } from "../src/physics/JellyGrowth";
import { createWorldBounds } from "../src/physics/WorldBounds";
import { MOON_SPHERE_RADIUS } from "../src/world/moon";
import { above } from "../src/shared/roundTesting";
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

it("rests only the connected owner's jelly and requires the rest action header", async () => {
  const base = await start();
  const events = await fetch(`${base}/api/shared/events`);
  const cookie = cookieOf(events);
  const reader = events.body.getReader();
  await readSnapshot(reader, (s) => s.you !== undefined);
  const rest = (headers) => fetch(`${base}/api/shared/rest`, { method: "POST", headers });
  expect((await rest({ cookie, "x-jelly-action": "rest" })).status).toBe(409);
  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });
  expect((await rest({ cookie })).status).toBe(403);
  expect((await rest({ cookie, "x-jelly-action": "rest" })).status).toBe(204);
  await reader.cancel();
});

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

  // One each, so the room stays usable. It says which no it is: a page that
  // has just reloaded asks before its first snapshot has told it what it
  // owns, and being told "you have one" is not something to put on screen.
  const again = await add();
  expect(again.status).toBe(409);
  expect(await again.json()).toEqual({ why: "yours" });

  const remove = await fetch(`${base}/api/shared/jelly`, {
    method: "DELETE", headers: { cookie, "x-jelly-action": "jelly" },
  });
  expect(remove.status).toBe(204);

  await readSnapshot(reader, (s) => s.bodies.length === 0);
  await reader.cancel();
}, 10000);

it("says a full room is full, apart from saying you already have one", async () => {
  // The page tells the two apart: only this one is worth reading.
  const world = new SharedWorld();
  Object.defineProperty(world, "addJelly", { value: () => null });
  Object.defineProperty(world, "countOwnedBy", { value: () => 0 });
  const base = await start(undefined, world);
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  const refused = await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });

  expect(refused.status).toBe(409);
  expect(await refused.json()).toEqual({ why: "full" });
});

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

  // While a jelly is held, a pointer that has reached past the wall still
  // means to drag it: the reach is held to the world rather than thrown
  // away along with the part of the message that was inside.
  expect((await pull({ ...point, x: 1e6 })).status).toBe(204);
  // A body the server could not read at all is a different answer.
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

  // With nothing held, the same point is a click a thousand rooms away, and
  // there is nothing there to take hold of.
  expect((await pull({ ...point, x: 1e6 })).status).toBe(409);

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
  const world = new SharedWorld();
  const base = await start(undefined, world);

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

it("sends a client the region its camera is in, not the one its jelly is in", async () => {
  // Wide enough to have somewhere else to be, and a sight short enough that
  // somewhere else is out of it.
  const base = await start(undefined, new SharedWorld({
    bounds: createWorldBounds(400, { interestRadius: 10 }),
  }));

  const owner = await fetch(`${base}/api/shared/events`);
  const cookie = cookieOf(owner);
  const reader = owner.body.getReader();
  await readSnapshot(reader, (s) => s.you !== undefined);

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });
  await readSnapshot(reader, (s) => s.bodies.length === 1);

  const look = (body) => fetch(`${base}/api/shared/view`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "view", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  expect((await look({ x: 300, z: 0 })).status).toBe(204);
  // Outside the world is refused rather than clamped: a view at infinity
  // would say nowhere is watched and stop the world.
  expect((await look({ x: 1e9, z: 0 })).status).toBe(409);
  expect((await look({ x: "away", z: 0 })).status).toBe(400);

  // The jelly stayed where it was standing, so the region the camera went to
  // does not have it.
  await readSnapshot(reader, (s) => s.bodies.length === 0);

  await reader.cancel();
}, 10000);

it("jumps and chooses only for the client that asks", async () => {
  const base = await start();
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  const ask = (path, action, body) => fetch(`${base}/api/shared/${path}`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": action, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  // Nothing of this client's to move yet.
  expect((await ask("jump", "jump")).status).toBe(409);
  expect((await ask("choose", "choose", { id: "nobody's" })).status).toBe(409);

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });

  // A jelly is dropped in, and in the air it cannot jump. Once it has
  // landed it can, which is the whole of the rule.
  let jumped = 0;
  for (let tries = 0; tries < 60 && jumped !== 204; tries++) {
    jumped = (await ask("jump", "jump")).status;
    if (jumped !== 204) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect(jumped).toBe(204);


  // A request dressed as something else, or from another page, is refused
  // before the room hears about it.
  expect((await ask("jump", "push")).status).toBe(403);
  expect((await ask("choose", "choose", { id: 7 })).status).toBe(400);
});

it("lets go of a client that has sent nothing for long enough", async () => {
  // Five minutes in service; half a second here, so the test does not sit
  // through it - but not a tenth, which this used to use: with a hundred
  // workers on the machine the client was sometimes let go before the line
  // below could see its jelly at all.
  const base = await start({ abandonMs: 500 });
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });
  expect((await (await fetch(`${base}/api/shared/rooms`)).json()).jellies).toBe(1);

  // Watching sends nothing, which is exactly what being idle is.
  //
  // Five seconds of asking for a sweep that runs every 50ms, because the
  // whole suite runs a hundred workers at once and the room's timer waits
  // its turn with everyone else's: a budget of two seconds failed here on a
  // loaded machine without anything being wrong.
  let jellies = 1;
  for (let tries = 0; tries < 100 && jellies !== 0; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    jellies = (await (await fetch(`${base}/api/shared/rooms`)).json()).jellies;
  }

  expect(jellies).toBe(0);
});

it("tells a client where its dials stand, and tells a stranger nothing", async () => {
  const base = await start();
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  const dials = async () => (await fetch(`${base}/api/shared/wallet`, { headers: { cookie } })).json();

  // Both dials start where a new jelly does: the size it was grown at and
  // the walk the room's tunes are paced for. Nothing is earned for either -
  // the range is simply open.
  expect(await dials()).toEqual({
    speedSteps: SPEED_STEPS, speedUsing: 0, size: 1, sizeLimit: MAX_JELLY_SCALE,
    form: "jelly",
  });

  // Nothing is sold here any more, so the route that sold it is gone.
  expect((await fetch(`${base}/api/shared/buy`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "buy", "content-type": "application/json" },
    body: JSON.stringify({ what: "size" }),
  })).status).toBe(404);

  // A stranger with no cookie is told about an empty room, not somebody
  // else's jelly.
  expect(await (await fetch(`${base}/api/shared/wallet`)).json())
    .toEqual({ speedSteps: 0, speedUsing: 0, size: 1, sizeLimit: 1, form: "jelly" });
});

/** A record store that keeps nothing on disk, for the routes' sake. */
function records() {
  return createPlayers({ file: `${tmpdir()}/jelly-players-${randomUUID()}.json`, saveAfterMs: 50_000 });
}

it("takes a client's id, and keeps nothing for a room that keeps no records", async () => {
  const plain = await start();
  const cookie = cookieOf(await fetch(`${plain}/api/shared/events`));

  // A room without a store is the room as it was: nobody has an id.
  expect(await (await fetch(`${plain}/api/shared/me`, { headers: { cookie } })).json())
    .toEqual({ keeps: false, player: null, likes: {}, taken: false });
  expect((await fetch(`${plain}/api/shared/me`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "me", "content-type": "application/json" },
    body: JSON.stringify({ id: "mina" }),
  })).status).toBe(503);
});

it("remembers a player by the id they typed, and lets them rename themselves", async () => {
  const players = records();
  const base = await start({ players });
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  const claim = (id, action = "me") => fetch(`${base}/api/shared/me`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": action, "content-type": "application/json" },
    body: JSON.stringify({ id }),
  });

  expect(await (await fetch(`${base}/api/shared/me`, { headers: { cookie } })).json())
    .toEqual({ keeps: true, player: null, likes: {}, taken: false });

  const first = await (await claim("Mina")).json();

  // The nickname starts as the id, and the id is the id however it was typed.
  expect(first.player).toMatchObject({ id: "mina", name: "mina", visits: 1 });
  expect(first.back).toBeNull();

  // Said once, and the room knows it for as long as this client is connected.
  expect((await (await fetch(`${base}/api/shared/me`, { headers: { cookie } })).json()).player)
    .toMatchObject({ id: "mina" });

  const named = await (await fetch(`${base}/api/shared/name`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "name", "content-type": "application/json" },
    body: JSON.stringify({ name: "젤리 왕" }),
  })).json();

  expect(named.player).toMatchObject({ id: "mina", name: "젤리 왕" });

  // An id that is not one, and a request from somebody else's page.
  expect((await claim("mi na")).status).toBe(400);
  expect((await claim("mina", "nope")).status).toBe(403);

  // Putting the id down leaves the records where they are.
  expect((await fetch(`${base}/api/shared/me`, {
    method: "DELETE",
    headers: { cookie },
  })).status).toBe(204);
  expect((await (await fetch(`${base}/api/shared/me`, { headers: { cookie } })).json()).player)
    .toBeNull();
  expect(players.read("mina")).toMatchObject({ name: "젤리 왕", visits: 1 });
});

it("remembers which tunes a player has played, liked and starred", async () => {
  const players = records();
  const base = await start({ players });
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  const claimed = await fetch(`${base}/api/shared/me`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "me", "content-type": "application/json" },
    body: JSON.stringify({ id: "mina" }),
  });
  expect(claimed.status).toBe(200);

  // Laying a tune out is playing it, counted for that tune as well as in all.
  await fetch(`${base}/api/shared/notes`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "notes", "content-type": "application/json" },
    body: JSON.stringify({ lay: "ode" }),
  });

  const mark = (body, action = "tune") => fetch(`${base}/api/shared/tune`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": action, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  const liked = await mark({ tune: "ode", what: "liked", want: true });
  expect(liked.status).toBe(200);
  const said = await liked.json();

  expect(said.player).toMatchObject({ tunes: 1, played: { ode: 1 }, liked: ["ode"] });
  // How many players like each tune comes back with it: that is what the
  // list on screen puts beside the heart.
  expect(said.likes).toEqual({ ode: 1 });

  expect((await (await mark({ tune: "ode", what: "starred", want: true })).json()).player)
    .toMatchObject({ starred: ["ode"] });
  expect((await (await mark({ tune: "ode", what: "liked", want: false })).json()).likes)
    .toEqual({});

  // A tune the room cannot play is not stored, and a mark that is not one
  // is not a mark.
  expect((await mark({ tune: "no-such-tune", what: "liked", want: true })).status).toBe(404);
  expect((await mark({ tune: "ode", what: "loved", want: true })).status).toBe(400);
  expect((await mark({ tune: "ode", what: "liked" })).status).toBe(400);
  expect((await mark({ tune: "ode", what: "liked", want: true }, "nope")).status).toBe(403);
});

it("gives an id to the last place that claims it, and throws the other out", async () => {
  const players = records();
  const world = new SharedWorld();
  const base = await start({ players, abandonMs: 60_000 }, world);

  const one = cookieOf(await fetch(`${base}/api/shared/events`));
  const two = cookieOf(await fetch(`${base}/api/shared/events`));
  expect(one).not.toBe(two);
  const tokenOne = one.slice(one.indexOf("=") + 1);
  const tokenTwo = two.slice(two.indexOf("=") + 1);

  const claim = (cookie) => fetch(`${base}/api/shared/me`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "me", "content-type": "application/json" },
    body: JSON.stringify({ id: "mina" }),
  });

  expect((await claim(one)).status).toBe(200);
  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie: one, "x-jelly-action": "jelly" },
  });
  expect(world.countOwnedBy(tokenOne)).toBe(1);

  // The same id from somewhere else takes it (the user's call), rather
  // than putting a second jelly in the room under one name.
  expect((await claim(two)).status).toBe(200);
  expect(world.nameOf(tokenTwo)).toBe("mina");

  // The place that held it is nobody now, and its jellies have gone with
  // the id: a name was drawn over them, and the name is not theirs.
  expect(world.nameOf(tokenOne)).toBeNull();
  expect(world.countOwnedBy(tokenOne)).toBe(0);
  // Which is how its page finds out: it asks who it is and is told nobody.
  expect((await (await fetch(`${base}/api/shared/me`, { headers: { cookie: one } })).json()).player)
    .toBeNull();

  // And it does not get another one by asking: a page finds out it has
  // been thrown out when it next asks who it is, and in between it would
  // notice its jelly gone and ask for a new one - which is a second jelly
  // in the room for one player (the user's report).
  const refused = await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie: one, "x-jelly-action": "jelly" },
  });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toEqual({ why: "taken" });
  expect(world.countOwnedBy(tokenOne)).toBe(0);
  // The room says so outright, so the page need not work it out.
  expect(await (await fetch(`${base}/api/shared/me`, { headers: { cookie: one } })).json())
    .toMatchObject({ player: null, taken: true });

  // Saying who they are puts them back in - another id, or this one again.
  await fetch(`${base}/api/shared/me`, {
    method: "POST",
    headers: { cookie: one, "x-jelly-action": "me", "content-type": "application/json" },
    body: JSON.stringify({ id: "jun" }),
  });
  expect((await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie: one, "x-jelly-action": "jelly" },
  })).status).toBe(204);

  // Asking again from the place that holds it is not a conflict with
  // itself: that is what a reloaded page does.
  expect((await claim(two)).status).toBe(200);
  expect(world.nameOf(tokenTwo)).toBe("mina");
});

it("paints a returning player's jelly the colour they had", async () => {
  const players = records();
  const world = new SharedWorld();
  const base = await start({ players }, world);
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));
  const token = cookie.slice(cookie.indexOf("=") + 1);

  players.claim("mina");
  players.record("mina", { at: above(20, 40, 1), color: 0xea86ad });

  await fetch(`${base}/api/shared/me`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "me", "content-type": "application/json" },
    body: JSON.stringify({ id: "mina" }),
  });

  // The room put the jelly back and painted it before anybody saw it: an
  // unpainted jelly follows the owner number, which is a different colour
  // every visit (the user's report).
  expect(world.snapshot().bodies[0].color).toBe(0xea86ad);
  expect(world.countOwnedBy(token)).toBe(1);

  // And a colour picked while playing goes on the record.
  await fetch(`${base}/api/shared/color`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "color", "content-type": "application/json" },
    body: JSON.stringify({ color: 0x7fc8d8 }),
  });
  expect(players.read("mina").color).toBe(0x7fc8d8);
});

it("draws the name over the jelly of whoever has said who they are", async () => {
  const players = records();
  const world = new SharedWorld();
  const base = await start({ players }, world);
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));
  const token = cookie.slice(cookie.indexOf("=") + 1);

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });

  // Nameless until they say: the room keeps no records of its own.
  expect(world.snapshot().bodies[0].name).toBeUndefined();

  await fetch(`${base}/api/shared/me`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "me", "content-type": "application/json" },
    body: JSON.stringify({ id: "mina" }),
  });
  expect(world.nameOf(token)).toBe("mina");
  expect(world.snapshot().bodies[0].name).toBe("mina");

  // Renaming moves the label; putting the id down takes it off.
  await fetch(`${base}/api/shared/name`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "name", "content-type": "application/json" },
    body: JSON.stringify({ name: "젤리 왕" }),
  });
  expect(world.snapshot().bodies[0].name).toBe("젤리 왕");

  await fetch(`${base}/api/shared/me`, { method: "DELETE", headers: { cookie } });
  expect(world.snapshot().bodies[0].name).toBeUndefined();
});

it("puts a returning player's jelly back where they left it", async () => {
  const players = records();
  const world = new SharedWorld();
  const base = await start({ players }, world);
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  // Somebody who was here before, with a place on record.
  players.claim("mina");
  // Somewhere nobody lands by accident: well off the middle of the near side.
  const left = above(20, 40, 1);
  players.record("mina", { at: left });

  const back = await (await fetch(`${base}/api/shared/me`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "me", "content-type": "application/json" },
    body: JSON.stringify({ id: "mina" }),
  })).json();

  expect(back.back).not.toBeNull();

  // The jelly is down, and it is down near where they left off rather than
  // in the middle of the near side, where a new one lands.
  const place = world.whereIsJelly(cookie.slice(cookie.indexOf("=") + 1));
  expect(place).not.toBeNull();
  expect(Math.hypot(place.x - left.x, place.y - left.y, place.z - left.z))
    .toBeLessThan(20);
});

it("turns size or speed down and back up again", async () => {
  // A dial, and the whole range is open: there is nothing to earn first
  // and nothing to refund.
  const base = await start();
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  const dial = (body, action = "dial") => fetch(`${base}/api/shared/dial`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": action, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  // Down to a standstill's worth, which is what a slow tune is walked at.
  expect((await dial({ what: "speed", to: 0 })).status).toBe(204);

  // The room has three dials and no others, and the two that are levels
  // need a number while the one that is a shape needs a shape.
  expect((await dial({ what: "wings", to: 1 })).status).toBe(400);
  expect((await dial({ what: "speed", to: "fast" })).status).toBe(400);
  expect((await dial({ what: "form", to: 1 })).status).toBe(400);
  expect((await dial({ what: "form", to: "jam" })).status).toBe(400);

  // What they are made of is theirs whether or not they have a jelly in the
  // room: it is remembered for the one they ask for next.
  expect((await dial({ what: "form", to: "blob" })).status).toBe(204);
  expect((await (await fetch(`${base}/api/shared/wallet`, { headers: { cookie } })).json()).form)
    .toBe("blob");
  expect((await dial({ what: "form", to: "jelly" })).status).toBe(204);

  // Size belongs to a jelly, and this client has none in the room yet.
  expect((await dial({ what: "size", to: 1 })).status).toBe(409);

  // A request dressed as something else, or from no page at all, is refused
  // before the room hears it.
  expect((await dial({ what: "speed", to: 0 }, "push")).status).toBe(403);
  expect((await fetch(`${base}/api/shared/dial`, {
    method: "POST",
    headers: { "x-jelly-action": "dial", "content-type": "application/json" },
    body: JSON.stringify({ what: "speed", to: 0 }),
  })).status).toBe(403);
});

it("hands out the rooms a client has been in, a page at a time", async () => {
  const base = await start();
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  // Three rooms of the Moon, by the longitude of the place being looked at.
  const look = (lon) => fetch(`${base}/api/shared/view`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "view", "content-type": "application/json" },
    body: JSON.stringify(above(0, lon, 2)),
  });
  const page = async (query = "") => (await fetch(
    `${base}/api/shared/visited${query}`,
    { headers: { cookie } },
  )).json();

  // Three rooms along the equator, made as the client looks into them.
  expect((await look(0)).status).toBe(204);
  expect((await look(6)).status).toBe(204);
  expect((await look(-6)).status).toBe(204);

  const first = await page();
  expect(first.total).toBe(3);
  expect(first.rooms).toHaveLength(3);
  for (const room of first.rooms) {
    expect(room.code).toMatch(/^[A-Z0-9]{5}$/);
    expect(typeof room.at).toBe("number");
  }

  // Newest first, and a page carries on where the last one stopped.
  const second = await page("?from=1&count=1");
  expect(second.rooms.map((room) => room.code)).toEqual([first.rooms[1].code]);
  expect(second.total).toBe(3);

  // A stranger with no cookie is told about an empty walk, not somebody
  // else's.
  expect(await (await fetch(`${base}/api/shared/visited`)).json())
    .toEqual({ rooms: [], total: 0 });
});

it("takes a jelly to a room it has been in, and refuses a room it has not", async () => {
  const base = await start();
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });

  // The room next door, which this client has now been in.
  await fetch(`${base}/api/shared/view`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "view", "content-type": "application/json" },
    body: JSON.stringify({ x: 16, z: 0 }),
  });
  const { rooms } = await (await fetch(`${base}/api/shared/visited`, { headers: { cookie } })).json();
  expect(rooms.length).toBeGreaterThan(0);

  const go = (body, action = "go") => fetch(`${base}/api/shared/go`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": action, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  // Free, and to somewhere it has been. A code of the wrong shape never
  // reaches the room; a well-formed code of a room nobody has walked to is
  // the room's own no; and a request dressed as something else is refused
  // before it does.
  expect((await go({ code: rooms[0].code })).status).toBe(204);
  expect((await go({ code: "abc" })).status).toBe(400);
  expect((await go({ code: 5 })).status).toBe(400);
  expect((await go({ code: "ZZZZZ" })).status).toBe(409);
  expect((await go({ code: rooms[0].code }, "push")).status).toBe(403);
});

it("tells a client where its own jelly is, for when it has lost it", async () => {
  const base = await start();
  const cookie = cookieOf(await fetch(`${base}/api/shared/events`));
  const mine = async (headers = { cookie }) => (await fetch(
    `${base}/api/shared/mine`,
    { headers },
  )).json();

  // Nothing of its own yet, which is not an error.
  expect(await mine()).toEqual({});

  await fetch(`${base}/api/shared/jelly`, {
    method: "POST", headers: { cookie, "x-jelly-action": "jelly" },
  });

  const place = await mine();
  expect(typeof place.x).toBe("number");
  expect(typeof place.z).toBe("number");

  // A stranger is told about its own nothing, not about somebody else's
  // jelly: where a jelly is, is how you find it.
  expect(await (await fetch(`${base}/api/shared/mine`)).json()).toEqual({});
});

it("says how many rooms the world is made of", async () => {
  const base = await start();

  const told = await (await fetch(`${base}/api/shared/rooms`)).json();

  // None to begin with: the floor is the whole Moon, and a room is made when
  // somebody looks into it. See docs/SPHERE_MOON.md.
  expect(told.rooms).toBe(0);
  expect(told.halfExtent).toBeGreaterThan(MOON_SPHERE_RADIUS);
  expect(told.jellies).toBe(0);
});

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

  // Food is stocked wherever somebody is, so the far client is not sent an
  // empty floor - it is sent its own ground, and none of the other's.
  const ours = new Set(mine.pieces.map((piece) => piece.id));
  expect(theirs.pieces.some((piece) => ours.has(piece.id))).toBe(false);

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

it("lays out chosen notes in any room, and takes them away", async () => {
  // For hearing chosen notes: a morsel's note comes from its id, so a floor
  // the room grew offers whatever notes it happened to offer, and a note
  // that never sounds cannot be told from one that never came up.
  const base = await start();

  const asked = await fetch(`${base}/api/shared/notes`);
  expect(await asked.json()).toEqual({ allowed: true, laid: null, back: false });

  const stream = await fetch(`${base}/api/shared/events`);
  const cookie = cookieOf(stream);
  const ask = (body) => fetch(`${base}/api/shared/notes`, {
    method: "POST",
    headers: { cookie, "x-jelly-action": "notes", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  const keys = await ask({ lay: "keys" });
  expect(keys.status).toBe(200);
  expect(await keys.json()).toEqual({ laid: 88, test: "keys", back: false });

  // A page opened now is told what is already on the floor **where it is
  // standing**: a tune is laid in a place, so a client somewhere else - or
  // one the room has never heard of - is in a room playing as usual.
  expect(await (await fetch(`${base}/api/shared/notes`, { headers: { cookie } })).json())
    .toEqual({ allowed: true, laid: "keys", back: false });
  expect(await (await fetch(`${base}/api/shared/notes`)).json())
    .toEqual({ allowed: true, laid: null, back: false });

  const tune = await ask({ lay: "ode" });
  expect(tune.status).toBe(200);
  // Ninety-four notes, forty-eight of them with a bass note beside them.
  expect(await tune.json()).toEqual({ laid: 142, test: "ode", back: false });

  // The same layout the other way round: the room remembers which way, so a
  // page opened later knows what it is looking at.
  const backwards = await ask({ lay: "ode", back: true });
  expect(backwards.status).toBe(200);
  expect(await backwards.json()).toEqual({ laid: 142, test: "ode", back: true });
  expect(await (await fetch(`${base}/api/shared/notes`, { headers: { cookie } })).json())
    .toEqual({ allowed: true, laid: "ode", back: true });

  // Which way is a yes or a no, not a number.
  expect((await ask({ lay: "ode", back: 1 })).status).toBe(400);

  // A name the room does not know is not a refusal: the asking was allowed.
  const unknown = await ask({ lay: "no-such-tune" });
  expect(unknown.status).toBe(404);

  // Nothing to lay takes the test away, which is how the mode goes off.
  const off = await ask({});
  expect(off.status).toBe(200);
  expect(await off.json()).toEqual({ laid: 0, cleared: 142, test: null });
  expect(await (await fetch(`${base}/api/shared/notes`, { headers: { cookie } })).json())
    .toEqual({ allowed: true, laid: null, back: false });

  // Not from somebody else's page, like every other action.
  const forged = await fetch(`${base}/api/shared/notes`, {
    method: "POST",
    headers: { cookie },
    body: JSON.stringify({ lay: "keys" }),
  });
  expect(forged.status).toBe(403);

  await stream.body.cancel();
});

it("says no only where the room cannot lay notes at all", async () => {
  // Play mode is something a player turns on, so no room refuses it. What a
  // room can still say is that it has no way to lay a note - an older or
  // narrower world than this one. The page asks first, so that it does not
  // offer a button whose only answer is no.
  const world = new SharedWorld();
  // Shadowed rather than deleted: they are the class's own methods, so an
  // own property of the one room is what makes this room the narrower one.
  Object.defineProperty(world, "layTest", { value: undefined });
  Object.defineProperty(world, "endTest", { value: undefined });
  const base = await start(undefined, world);

  const asked = await fetch(`${base}/api/shared/notes`);
  expect(await asked.json()).toEqual({ allowed: false, laid: null, back: false });

  const stream = await fetch(`${base}/api/shared/events`);
  const refused = await fetch(`${base}/api/shared/notes`, {
    method: "POST",
    headers: { cookie: cookieOf(stream), "x-jelly-action": "notes" },
  });

  expect(refused.status).toBe(403);

  await stream.body.cancel();
});
