import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSharedApi } from "./shared-api.mjs";
import { createCreatures, LEVELS, SPEED_UNITS_S, WITHIN } from "./creatures.mjs";
import { apart } from "./moonGeo.mjs";
import { readCreatureReply } from "../src/shared/creatureRoom";
import { creatureAt } from "../src/shared/creatures";
import { CREATURE_WITHIN } from "../src/shared/creatureRoom";
import { latLonOf } from "../src/world/moon";

const AHREFS = "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)";
const NO_DNS = { reverse: async () => { throw new Error("NXDOMAIN"); } };

let server, api, creatures, folder;

afterEach(async () => {
  api?.close(); creatures?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
  if (server) await new Promise(done => { server.close(() => done()); server.closeAllConnections(); });
  server = undefined; folder = undefined;
});

async function start(options = {}) {
  folder = mkdtempSync(join(tmpdir(), "creatures-api-"));
  creatures = createCreatures({
    file: join(folder, "creatures.jsonl"), saveAfterMs: 1, timer: false, lookup: NO_DNS,
    secret: "a-key-for-the-tests-only-0123456789",
  });
  api = createSharedApi({ creatures, ...options });
  server = createServer((request, response) => { if (!api.handle(request, response)) response.writeHead(404).end(); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${server.address().port}`;
}

/** A crawler reading the page, as the server would see it. */
async function crawl(ua = AHREFS, ip = "198.51.100.4") {
  creatures.note({
    method: "GET", url: "/", headers: { "user-agent": ua, "cf-connecting-ip": ip },
    socket: { remoteAddress: "127.0.0.1" },
  });
  await creatures.flush();
}

it("hands over the creatures and the server's own clock", async () => {
  const base = await start();
  await crawl();

  const answer = await fetch(`${base}/api/shared/creatures`);
  expect(answer.status).toBe(200);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  const body = await answer.json();
  expect(body.whole).toBe(true);
  expect(body.creatures).toHaveLength(1);
  // Every position is worked out from this, so it has to come from here: a
  // browser's own clock cannot be trusted to agree with anybody else's.
  expect(body.now).toBeGreaterThan(1_600_000_000_000);
  expect(body.clock).toBeGreaterThan(0);

  // Asking again with what it now holds brings back nothing.
  const again = await (await fetch(`${base}/api/shared/creatures?since=${body.clock}`)).json();
  expect(again.creatures).toHaveLength(0);
  expect(again.whole).toBe(false);
});

it("tells nobody the address a creature came from", async () => {
  const base = await start();
  await crawl(AHREFS, "203.0.113.7");
  const body = await (await fetch(`${base}/api/shared/creatures`)).text();
  expect(body).not.toContain("203.0.113.7");
  expect(body).not.toContain("botKey");
  expect(body).not.toContain("Ahrefs");
});

it("offers no way in for anyone but whoever runs the Moon", async () => {
  const base = await start({ adminToken: "s3cret" });
  // The creature is meant to be evidence of a real crawler, so there is no
  // public way to make one.
  expect((await fetch(`${base}/api/shared/creatures`, {
    method: "POST", body: JSON.stringify({ userAgent: AHREFS }),
  })).status).toBe(403);
  expect((await fetch(`${base}/api/shared/creatures`, {
    method: "POST", body: JSON.stringify({ userAgent: AHREFS }),
    headers: { "x-jelly-admin": "guess" },
  })).status).toBe(403);
  expect(creatures.size()).toBe(0);

  const made = await fetch(`${base}/api/shared/creatures`, {
    method: "POST", body: JSON.stringify({ userAgent: AHREFS, ip: "198.51.100.9" }),
    headers: { "x-jelly-admin": "s3cret" },
  });
  expect(made.status).toBe(200);
  expect((await made.json()).creatures).toHaveLength(1);
  expect((await fetch(`${base}/api/shared/creatures`, {
    method: "POST", body: JSON.stringify({}), headers: { "x-jelly-admin": "s3cret" },
  })).status).toBe(400);
});

it("hatches where the operator asks, so a birth can be watched", async () => {
  // A real creature goes anywhere on the Moon, and the odds of that being
  // within sight of somebody are about three in a hundred. This is the only
  // way to stand in front of one as it rises.
  const base = await start({ adminToken: "s3cret" });
  const made = await fetch(`${base}/api/shared/creatures`, {
    method: "POST",
    body: JSON.stringify({ userAgent: AHREFS, lat: -8.25, lon: 142.5 }),
    headers: { "x-jelly-admin": "s3cret" },
  });

  expect(made.status).toBe(200);
  const [one] = (await made.json()).creatures;
  expect(one.spawnLat).toBeCloseTo(-8.25, 6);
  expect(one.spawnLon).toBeCloseTo(142.5, 6);
  // Freshly born, so the page knows to draw it rising.
  expect(one.spawnedAt).toBe(one.firstSeen);
});

it("will not be talked off the Moon by a place that is not one", async () => {
  const base = await start({ adminToken: "s3cret" });
  const made = await fetch(`${base}/api/shared/creatures`, {
    method: "POST",
    body: JSON.stringify({ userAgent: AHREFS, lat: 999, lon: -999 }),
    headers: { "x-jelly-admin": "s3cret" },
  });

  const [one] = (await made.json()).creatures;
  expect(one.spawnLat).toBe(90);
  expect(one.spawnLon).toBe(-180);
});

it("is shut even to the admin when no token is configured", async () => {
  const base = await start({ adminToken: "" });
  expect((await fetch(`${base}/api/shared/creatures`, {
    method: "POST", body: JSON.stringify({ userAgent: AHREFS }),
    headers: { "x-jelly-admin": "" },
  })).status).toBe(403);
});

/**
 * The two halves of one creature, held to each other.
 *
 * The server decides what a creature is and the page decides what it looks
 * like, and between them is a wire. A field renamed on one side alone would
 * leave the page drawing nothing, with nothing to say why - so the register's
 * own answer is put through the page's own reader here.
 */
it("sends a creature the page can read, field for field", async () => {
  const base = await start();
  await crawl();
  const body = await (await fetch(`${base}/api/shared/creatures`)).json();
  const reply = readCreatureReply(body);
  expect(reply).not.toBeNull();
  // The reader drops a creature that is missing anything it needs, so one
  // out means the two sides agree on every field.
  expect(reply.creatures).toHaveLength(body.creatures.length);
  expect(reply.creatures[0].id).toBe(body.creatures[0].id);
  expect(reply.now).toBe(body.now);
});

it("agrees with the page about how far an answer reaches", () => {
  // The page asks for a circle and the server cuts to one. If the server's
  // were the smaller, a page would draw a hole around itself and call it an
  // empty Moon.
  expect(CREATURE_WITHIN).toBe(WITHIN);
  expect(LEVELS).toHaveLength(5);
});

it("stands exactly on the stone at the moment the server takes it", () => {
  // The one place the two sides must agree to the metre. The server takes
  // the stone away at `arriveAt`; the page draws the creature from the same
  // leg. If the sway did not die away at the end, the stone would vanish
  // from under a creature standing eight kilometres off.
  const stone = { n: 9, lat: -37.5, lon: 141.25 };
  const from = { lat: 18, lon: -22 };
  const away = apart(from, stone);
  const startedAt = 1_700_000_000_000;
  const leg = {
    fromLat: from.lat, fromLon: from.lon, toLat: stone.lat, toLon: stone.lon,
    startedAt,
    arriveAt: startedAt + Math.round((away / SPEED_UNITS_S) * 1000),
    stone: stone.n,
  };
  const one = {
    id: "c1", botType: "other", verified: false, claimed: false,
    level: 1, seed: 424_242, speed: 0.04,
    spawnLat: from.lat, spawnLon: from.lon,
    spawnedAt: startedAt, firstSeen: startedAt, lastSeen: startedAt,
    totalRequests: 1, effectiveVisits: 1, motion: 0, leg, next: null, revision: 1,
  };
  const where = creatureAt(one, leg.arriveAt);
  const place = latLonOf(where.x, where.y, where.z);
  expect(apart(place, stone)).toBeLessThan(0.001);
});

it("is not there at all in a build that watches no traffic", async () => {
  api = createSharedApi({});
  server = createServer((request, response) => { if (!api.handle(request, response)) response.writeHead(404).end(); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  expect((await fetch(`${base}/api/shared/creatures`)).status).toBe(404);
});

it("answers with the circle a page says it is standing in", async () => {
  const base = await start();
  await crawl(AHREFS, "198.51.100.4");
  await crawl("Mozilla/5.0 (compatible; TestBot/1.0; +http://example.test/bot)", "203.0.113.9");

  const all = await (await fetch(`${base}/api/shared/creatures`)).json();
  expect(all.creatures).toHaveLength(2);
  expect(all.alive).toBe(2);

  // Standing on one of them, with a circle a kilometre wide. On a Moon this
  // empty the nearest few come anyway - otherwise there would be nothing to
  // draw and nothing to watch - but they come nearest first, and nothing is
  // ever called gone.
  const one = all.creatures[0];
  const near = await (await fetch(
    `${base}/api/shared/creatures?since=0&lat=${one.leg.fromLat}&lon=${one.leg.fromLon}&within=1`,
  )).json();
  expect(near.creatures[0].id).toBe(one.id);
  expect(near.gone).toEqual([]);
  expect(near.alive).toBe(2);
  expect(near.whole).toBe(true);
  // The board's own numbers come with it, because the near list cannot say
  // what the whole Moon holds.
  expect(near.kinds.reduce((sum, kind) => sum + kind.alive, 0)).toBe(2);

  // A page that sends no view is not read as looking at 0°, 0°.
  const bare = await (await fetch(`${base}/api/shared/creatures?since=0`)).json();
  expect(bare.creatures).toHaveLength(2);
});
