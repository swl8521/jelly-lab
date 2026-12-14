import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSharedApi } from "./shared-api.mjs";
import { createLab, FIRST_MS, MOST_SLOTS } from "./lab.mjs";
import { readLabState } from "../src/shared/labRoom";

let server, api, lab, folder;
let clock = 1_700_000_000_000;

afterEach(async () => {
  api?.close(); lab?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
  if (server) await new Promise(done => { server.close(() => done()); server.closeAllConnections(); });
  server = undefined; folder = undefined;
});

async function start(options = {}) {
  folder = mkdtempSync(join(tmpdir(), "lab-api-"));
  clock = 1_700_000_000_000;
  lab = createLab({
    file: join(folder, "lab.json"), saveAfterMs: 1, now: () => clock,
    secret: "a-key-for-the-tests-only-0123456789",
  });
  api = createSharedApi({ lab, ...options });
  server = createServer((request, response) => { if (!api.handle(request, response)) response.writeHead(404).end(); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${server.address().port}`;
}

const COOKIE = "jelly_client=abcdefghijklmnopqrstuv";
const MINE = { "content-type": "application/json", "x-jelly-action": "lab", cookie: COOKIE };

it("hands a browser with no token a lab of its own, and a cookie to keep it with", async () => {
  const base = await start();
  const answer = await fetch(`${base}/api/shared/lab`);
  expect(answer.status).toBe(200);
  expect(answer.headers.get("set-cookie")).toMatch(/^jelly_client=/);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  const state = readLabState(await answer.json());
  expect(state).toMatchObject({ held: 0, running: [], done: [] });
  // Asking without a token left nothing behind to remember.
  expect(lab.size()).toBe(0);
});

it("keeps the cookie alive for four hundred days, and marks it secure only behind https", async () => {
  const base = await start();
  const first = (await fetch(`${base}/api/shared/lab`)).headers.get("set-cookie");
  expect(first).toContain("Max-Age=34560000");
  expect(first).toContain("HttpOnly");
  expect(first).toContain("SameSite=Strict");
  expect(first).toContain("Path=/api/shared");
  // Plain http, as a hand test on this machine is: a secure cookie there is
  // one the browser throws away.
  expect(first).not.toContain("Secure");

  // The term starts again on every ask, and the value does not move.
  const cookie = first.split(";")[0];
  const again = (await fetch(`${base}/api/shared/lab`, { headers: { cookie } })).headers.get("set-cookie");
  expect(again.split(";")[0]).toBe(cookie);
  expect(again).toContain("Max-Age=34560000");

  // Behind the tunnel it is https, whatever the socket here is.
  const tunnelled = await fetch(`${base}/api/shared/lab`, {
    headers: { cookie, "x-forwarded-proto": "https" },
  });
  expect(tunnelled.headers.get("set-cookie")).toContain("Secure");
});

it("takes what was mined, runs it, and gives the grade back once", async () => {
  const base = await start();
  const put = await fetch(`${base}/api/shared/lab`, {
    method: "POST", headers: MINE, body: JSON.stringify({ ids: ["17:0/3"] }),
  });
  expect(put.status).toBe(200);
  const started = await put.json();
  expect(started.taken).toEqual(["17:0/3"]);
  // Nothing in the answer says what the rock is.
  expect(JSON.stringify(started.running)).not.toContain("grade");

  clock += FIRST_MS;
  const ready = readLabState(await (await fetch(`${base}/api/shared/lab`, { headers: { cookie: COOKIE } })).json());
  expect(ready.done).toHaveLength(1);

  const taken = await (await fetch(`${base}/api/shared/lab/collect`, {
    method: "POST", headers: MINE, body: JSON.stringify({ all: true }),
  })).json();
  expect(taken.collected).toHaveLength(1);
  expect(taken.collected[0].grade).toBe("common");
  // Handed over once: asking again collects nothing.
  const again = await (await fetch(`${base}/api/shared/lab/collect`, {
    method: "POST", headers: MINE, body: JSON.stringify({ all: true }),
  })).json();
  expect(again.collected).toEqual([]);
});

it("refuses a deposit without a token or without the page's own header", async () => {
  const base = await start();
  const noToken = await fetch(`${base}/api/shared/lab`, {
    method: "POST", headers: { "content-type": "application/json", "x-jelly-action": "lab" },
    body: JSON.stringify({ ids: ["17:0/3"] }),
  });
  expect(noToken.status).toBe(403);

  const crossSite = await fetch(`${base}/api/shared/lab`, {
    method: "POST", headers: { "content-type": "application/json", cookie: COOKIE },
    body: JSON.stringify({ ids: ["17:0/3"] }),
  });
  expect(crossSite.status).toBe(403);

  const nonsense = await fetch(`${base}/api/shared/lab`, {
    method: "POST", headers: MINE, body: JSON.stringify({ rocks: 9 }),
  });
  expect(nonsense.status).toBe(400);
});

it("clamps the upgrades the page says it has bought", async () => {
  const base = await start();
  const ids = Array.from({ length: 30 }, (_, index) => `17:0/${index}`);
  const put = await (await fetch(`${base}/api/shared/lab?slots=900&speed=0`, {
    method: "POST", headers: MINE, body: JSON.stringify({ ids }),
  })).json();
  expect(put.slots).toBe(MOST_SLOTS);
  expect(put.running).toHaveLength(MOST_SLOTS);
  // Speed zero would be an instant analysis; the floor holds.
  for (const sample of put.running) expect(sample.endsAt).toBeGreaterThan(sample.startedAt);
});

it("answers 404 for a build with no lab, so the page knows there is none", async () => {
  folder = mkdtempSync(join(tmpdir(), "lab-api-"));
  api = createSharedApi({});
  server = createServer((request, response) => { if (!api.handle(request, response)) response.writeHead(404).end(); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  expect((await fetch(`${base}/api/shared/lab`)).status).toBe(404);
});
