import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSharedApi } from "./shared-api.mjs";
import { createRocks } from "./rocks.mjs";
import { createJudge } from "./judge.mjs";
import { rockSites } from "../src/shared/mining";

// Which rocks the room shares is the judge's to say, under this test's key.
const judge = createJudge({ secret: "a-key-for-the-tests-only-0123456789" });
const ids = ["17:0", "17:1", "17:2"].flatMap(key => rockSites(key)).map(site => site.id);
const prized = ids.filter(id => judge.isPrized(id));
const plain = ids.find(id => !judge.isPrized(id));

let server, api, rocks, folder;

afterEach(async () => {
  api?.close(); rocks?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
  if (server) await new Promise(done => { server.close(() => done()); server.closeAllConnections(); });
  server = undefined; folder = undefined;
});

async function start(options = {}) {
  folder = mkdtempSync(join(tmpdir(), "rocks-api-"));
  rocks = createRocks({ file: join(folder, "rocks.json"), saveAfterMs: 1, judge, ...options });
  api = createSharedApi({ rocks, judge });
  server = createServer((request, response) => { if (!api.handle(request, response)) response.writeHead(404).end(); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${server.address().port}`;
}

const claim = (base, ids, cookie) => fetch(`${base}/api/shared/rocks`, {
  method: "POST", body: JSON.stringify({ ids }),
  headers: { "content-type": "application/json", "x-jelly-action": "rocks", cookie },
});

it("hands a visitor a token, the register, and the pile that is standing", async () => {
  const base = await start({ seed: () => 7 });
  const first = await fetch(`${base}/api/shared/rocks`);
  expect(first.status).toBe(200);
  expect(first.headers.get("set-cookie")).toContain("HttpOnly");
  const body = await first.json();
  expect(body).toMatchObject({ full: true, taken: [] });
  expect(body.events[0].seed).toBe(7);
  // A client that already has a token keeps it: the same value comes back,
  // with its four hundred days in front of it again.
  const cookie = first.headers.get("set-cookie").split(";")[0];
  const again = (await fetch(`${base}/api/shared/rocks`, { headers: { cookie } })).headers.get("set-cookie");
  expect(again.split(";")[0]).toBe(cookie);
  expect(again).toContain("Max-Age=34560000");
});

it("gives a rare rock to the first claim and refuses the second", async () => {
  const base = await start();
  const ada = (await fetch(`${base}/api/shared/rocks`)).headers.get("set-cookie").split(";")[0];
  const bob = (await fetch(`${base}/api/shared/rocks`)).headers.get("set-cookie").split(";")[0];
  expect(await (await claim(base, [prized[0], plain], ada)).json())
    .toMatchObject({ granted: [prized[0]], denied: [] });
  expect(await (await claim(base, [prized[0]], bob)).json())
    .toMatchObject({ granted: [], denied: [prized[0]] });
  // Everyone else is told it is gone.
  const seen = await (await fetch(`${base}/api/shared/rocks`, { headers: { cookie: bob } })).json();
  expect(seen.taken).toEqual([prized[0]]);
});

it("refuses a claim without a token or without the room's own header", async () => {
  const base = await start();
  const cookie = (await fetch(`${base}/api/shared/rocks`)).headers.get("set-cookie").split(";")[0];
  expect((await claim(base, [prized[0]], "")).status).toBe(403);
  expect((await fetch(`${base}/api/shared/rocks`, {
    method: "POST", body: JSON.stringify({ ids: [prized[0]] }), headers: { cookie },
  })).status).toBe(403);
  expect((await fetch(`${base}/api/shared/rocks`, {
    method: "POST", body: "{}", headers: { "x-jelly-action": "rocks", cookie },
  })).status).toBe(400);
});

it("is not there at all in a build that keeps no register", async () => {
  api = createSharedApi({});
  server = createServer((request, response) => { if (!api.handle(request, response)) response.writeHead(404).end(); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  expect((await fetch(`${base}/api/shared/rocks`)).status).toBe(404);
});
