import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSharedApi } from "./shared-api.mjs";
import { createStones, VISIT_MS } from "./stones.mjs";
import { createCreatures } from "./creatures.mjs";
import { botKeyOf } from "./botClass.mjs";

let server, api, stones, creatures, folder;

afterEach(async () => {
  api?.close(); creatures?.close(); creatures = undefined; stones?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
  if (server) await new Promise(done => { server.close(() => done()); server.closeAllConnections(); });
  server = undefined; folder = undefined;
});

async function start(options = {}, creatureOptions = null) {
  folder = mkdtempSync(join(tmpdir(), "stones-api-"));
  stones = createStones({ file: join(folder, "stones.jsonl"), ...options });
  if (creatureOptions) creatures = createCreatures({
    file: join(folder, "creatures.jsonl"), timer: false,
    standingStones: () => stones.map().stones,
    takeStone: (n, by, at) => stones.take(n, by, at), ...creatureOptions,
  });
  api = createSharedApi({ stones, creatures });
  server = createServer((request, response) => { if (!api.handle(request, response)) response.writeHead(404).end(); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${server.address().port}`;
}

/** What the page sends: its own header, and the cookie it was given. */
function asPage(cookie) {
  const headers = { "x-jelly-action": "stones", "sec-fetch-site": "same-origin" };
  if (cookie) headers.cookie = cookie;
  return { headers };
}

it("hands a browser its cookie, its place and its stone in one answer", async () => {
  const base = await start();

  // The first ask arrives with no cookie: it is given one, and no visit yet.
  const first = await fetch(`${base}/api/shared/stones?since=0`, asPage());
  expect(first.status).toBe(200);
  const cookie = first.headers.get("set-cookie");
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("Max-Age=34560000");
  expect((await first.json()).here).toBe(null);

  // The next ask carries it, and that is where this browser stands.
  const token = cookie.split(";")[0];
  const answer = await (await fetch(`${base}/api/shared/stones?since=0`, asPage(token))).json();
  expect(answer.here.stone).toBe(1);
  expect(Math.abs(answer.here.lat)).toBeLessThanOrEqual(90);
  expect(Math.abs(answer.here.lon)).toBeLessThanOrEqual(180);
  // The stone it was given is in the same answer, so a visit needs no second ask.
  expect(answer.stones.map(one => one.n)).toEqual([1]);
  expect(answer.placed).toBe(1);
  // And it is right at the visitor's feet.
  expect(answer.stones[0].lat).toBeCloseTo(answer.here.lat, 3);
});

it("includes the visitor's stone beyond the initial view on arrival and after 30 minutes", async () => {
  let at = 1_700_000_000_000;
  const rolls = [0.5, 0.75, 0.5, 0.25];
  let roll = 0;
  const base = await start({ now: () => at, random: () => rolls[roll++ % rolls.length] });
  const url = `${base}/api/shared/stones?since=0&lat=0&lon=0`;
  const token = (await fetch(url, asPage())).headers.get("set-cookie").split(";")[0];
  for (const n of [1, 2]) {
    const answer = await (await fetch(url, asPage(token))).json();
    expect(answer.here.stone).toBe(n);
    expect(Math.abs(answer.here.lon)).toBe(90);
    expect(answer.stones).toContainEqual(expect.objectContaining({
      n, lat: answer.here.lat, lon: answer.here.lon,
    }));
    // Once collected, the visitor's stone must not be restored by this rule.
    stones.take(n, "c1", at);
    const taken = await (await fetch(url, asPage(token))).json();
    expect(taken.stones.some(one => one.n === n)).toBe(false);
    at += VISIT_MS + 1;
  }
});

it("maps all standing stones without creating a visit and removes collected stones", async () => {
  const base = await start();
  const empty = await fetch(`${base}/api/shared/stones/map`);
  expect(empty.headers.get("set-cookie")).toBe(null);
  expect((await empty.json()).stones).toEqual([]);
  // More than the nearby endpoint's 2,000-row limit, spread across the Moon.
  for (let n = 1; n <= 2001; n++) stones.visit(`map-${n}`);
  const read = async () => (await fetch(`${base}/api/shared/stones/map?lat=90&lon=180`)).json();
  const all = await read();
  expect(all.stones).toHaveLength(2001);
  expect(all.here).toBe(null);
  expect(all.placed).toBe(2001);
  stones.take(2001, "c2");
  const after = await read();
  expect(after.stones).toHaveLength(2000);
  expect(after.stones.some(one => one.n === 2001)).toBe(false);
  expect(after.placed).toBe(2001);
});

it.each(["/api/shared/stones?since=0", "/api/shared/stones/map"])(
  "resolves arrivals before answering %s without a creature query or reload", async path => {
    let at = 1_700_000_000_000;
    const base = await start({ now: () => at, random: () => 0.5 }, { now: () => at, secret: "test-contact-secret" });
    stones.visit("owner");
    creatures.hatch({ userAgent: "ExampleBot/1.0", lat: 0, lon: 1 });
    await creatures.flush();
    const one = creatures.peek(botKeyOf("test-contact-secret", "127.0.0.1", "ExampleBot/1.0"));
    one.leg = { fromLat: 0, fromLon: -2, toLat: 0, toLon: 2,
      startedAt: at, arriveAt: at + 40_000, stone: null };
    one.next = null;
    one.sweptAt = at;
    const arrival = at + 40_000;
    const read = async () => (await fetch(`${base}${path}`)).json();
    expect((await read()).stones.map(one => one.n)).toEqual([1]);
    at = arrival;
    expect((await read()).stones).toEqual([]);
    expect(creatures.history().find(one => one.what === "took").at).toBeLessThan(arrival);
  },
);

it("places nothing for another site or for a crawler", async () => {
  const base = await start();
  const token = (await fetch(`${base}/api/shared/stones?since=0`, asPage()))
    .headers.get("set-cookie").split(";")[0];

  // A crawler reads the Moon without our own header; another site cannot set it.
  const plain = await fetch(`${base}/api/shared/stones?since=0`, { headers: { cookie: token } });
  const across = await fetch(`${base}/api/shared/stones?since=0`, {
    headers: { cookie: token, "x-jelly-action": "stones", "sec-fetch-site": "cross-site" },
  });
  const read = await plain.json();
  expect(read.here).toBe(null);
  expect((await across.json()).here).toBe(null);
  expect(stones.size()).toBe(0);
  // Reading is still allowed: the Moon is nobody's secret.
  expect(plain.status).toBe(200);
  expect(Array.isArray(read.stones)).toBe(true);
});

it("answers 404 where no stones are wired in", async () => {
  folder = mkdtempSync(join(tmpdir(), "stones-api-"));
  api = createSharedApi({});
  server = createServer((request, response) => { if (!api.handle(request, response)) response.writeHead(404).end(); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  expect((await fetch(`${base}/api/shared/stones?since=0`, asPage())).status).toBe(404);
});

/** A stone this visit puts down, as the page asks for it. */
function putting(cookie, body) {
  return {
    method: "POST",
    headers: {
      ...asPage(cookie).headers,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  };
}

it("lets a visit leave three stones where it says it is standing", async () => {
  const base = await start();
  const cookie = (await fetch(`${base}/api/shared/stones?since=0`, asPage()))
    .headers.get("set-cookie").split(";")[0];
  const first = await (await fetch(`${base}/api/shared/stones?since=0`, asPage(cookie))).json();
  expect(first.here.stone).toBe(1);
  expect(first.left).toBe(3);

  const put = await fetch(`${base}/api/shared/stones`, putting(cookie, { lat: -12.5, lon: 44.25 }));
  expect(put.status).toBe(201);
  const made = await put.json();
  expect(made.stone.n).toBe(2);
  expect(made.stone.lat).toBeCloseTo(-12.5, 4);
  expect(made.left).toBe(2);

  // The reading sees it standing there, and counts down with it.
  const after = await (await fetch(
    `${base}/api/shared/stones?since=0&lat=-12.5&lon=44.25`, asPage(cookie))).json();
  expect(after.stones.some(one => one.n === 2)).toBe(true);
  expect(after.left).toBe(2);

  await fetch(`${base}/api/shared/stones`, putting(cookie, { lat: 0, lon: 0 }));
  await fetch(`${base}/api/shared/stones`, putting(cookie, { lat: 1, lon: 1 }));
  const spent = await fetch(`${base}/api/shared/stones`, putting(cookie, { lat: 2, lon: 2 }));
  expect(spent.status).toBe(409);
  expect(await spent.json()).toMatchObject({ stone: null, left: 0, why: "spent" });
});

it("places nothing for another site, a crawler, or a browser with no cookie", async () => {
  const base = await start();
  const cookie = (await fetch(`${base}/api/shared/stones?since=0`, asPage()))
    .headers.get("set-cookie").split(";")[0];
  await fetch(`${base}/api/shared/stones?since=0`, asPage(cookie));

  // No cookie at all: nothing is standing anywhere to place a stone beside.
  const nobody = await fetch(`${base}/api/shared/stones`, putting(undefined, { lat: 1, lon: 1 }));
  expect(nobody.status).toBe(403);

  // The right cookie, but a form from another site. `x-jelly-action` is a
  // header a form cannot set, and `sec-fetch-site` says where this came from.
  const across = await fetch(`${base}/api/shared/stones`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, "sec-fetch-site": "cross-site" },
    body: JSON.stringify({ lat: 1, lon: 1 }),
  });
  expect(across.status).toBe(403);

  // Nothing was placed by either of them: only the landing stone stands.
  expect(stones.size()).toBe(1);
});

it("answers a body that is not a place without spending one", async () => {
  const base = await start();
  const cookie = (await fetch(`${base}/api/shared/stones?since=0`, asPage()))
    .headers.get("set-cookie").split(";")[0];
  await fetch(`${base}/api/shared/stones?since=0`, asPage(cookie));

  const nowhere = await fetch(`${base}/api/shared/stones`, putting(cookie, { lat: "north" }));
  expect(nowhere.status).toBe(409);
  expect(await nowhere.json()).toMatchObject({ stone: null, left: 3, why: "nowhere" });
  expect(stones.size()).toBe(1);
});
