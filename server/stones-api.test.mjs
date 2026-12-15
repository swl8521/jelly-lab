import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSharedApi } from "./shared-api.mjs";
import { createStones } from "./stones.mjs";

let server, api, stones, folder;

afterEach(async () => {
  api?.close(); stones?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
  if (server) await new Promise(done => { server.close(() => done()); server.closeAllConnections(); });
  server = undefined; folder = undefined;
});

async function start() {
  folder = mkdtempSync(join(tmpdir(), "stones-api-"));
  stones = createStones({ file: join(folder, "stones.jsonl") });
  api = createSharedApi({ stones });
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
