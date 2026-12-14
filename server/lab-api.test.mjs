import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSharedApi } from "./shared-api.mjs";
import { createLab, FIRST_MS, LAB_SLOT_TIERS, MOST_SLOTS } from "./lab.mjs";
import { CODE_LENGTH, codeGroups } from "./explorerCode.mjs";
import { createJudge } from "./judge.mjs";

const judge = createJudge({ secret: "a-key-for-the-tests-only-0123456789" });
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
    secret: "a-key-for-the-tests-only-0123456789", judge,
  });
  api = createSharedApi({ lab, judge, ...options });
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

it("takes the upgrades from the record rather than from the query", async () => {
  const base = await start();
  const ids = Array.from({ length: 30 }, (_, index) => `17:0/${index}`);
  // A page asking for twelve slots and an instant analysis gets neither:
  // the query is not read any more, and the record says five at full time.
  const put = await (await fetch(`${base}/api/shared/lab?slots=900&speed=0`, {
    method: "POST", headers: MINE, body: JSON.stringify({ ids }),
  })).json();
  expect(put.slots).toBe(5);
  expect(put.running).toHaveLength(5);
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

/** The record's own routes: buying a rung, taking a code, using one. */
const POST = (base, path, body, cookie = COOKIE) => fetch(`${base}/api/shared/lab${path}`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-jelly-action": "lab", cookie },
  body: JSON.stringify(body),
});

it("buys a rung over the wire, with the rocks the record holds", async () => {
  const base = await start();
  lab.seed("abcdefghijklmnopqrstuv", { rocks: LAB_SLOT_TIERS[0].cost, lifetime: LAB_SLOT_TIERS[0].cost });
  const bought = await (await POST(base, "/upgrade", { which: "slots" })).json();
  expect(bought.bought).toBe(true);
  expect(bought.slots).toBe(LAB_SLOT_TIERS[0].slots);
  expect(bought.record.rocks).toBe(0);
  // Nothing left: the same ask is refused, and the record is unchanged.
  expect((await (await POST(base, "/upgrade", { which: "slots" })).json()).bought).toBe(false);
  // A browser with no token, or without the page's own header, is refused.
  expect((await POST(base, "/upgrade", { which: "slots" }, "")).status).toBe(403);
});

it("hands over a code, then hands the record to another browser that types it", async () => {
  const base = await start();
  await (await fetch(`${base}/api/shared/lab`, {
    method: "POST", headers: MINE, body: JSON.stringify({ ids: ["17:0/3"] }),
  })).json();

  const { code, has } = await (await POST(base, "/code", {})).json();
  expect(has).toBe(true);
  expect(code).toHaveLength(CODE_LENGTH);
  // Asking again gives no code: the one written down has to go on working.
  expect(await (await POST(base, "/code", {})).json()).toEqual({ code: null, has: true });

  // A second browser, with a store of its own and nothing in it.
  const other = "vutsrqponmlkjihgfedcba";
  expect((await (await fetch(`${base}/api/shared/lab`, { headers: { cookie: `jelly_client=${other}` } })).json()).held)
    .toBe(0);
  const moved = await (await POST(base, "/restore", { code: codeGroups(code).toLowerCase() },
    `jelly_client=${other}`)).json();
  expect(moved.ok).toBe(true);
  // And from now on the plain ask answers with the record it took up.
  const after = await (await fetch(`${base}/api/shared/lab`, { headers: { cookie: `jelly_client=${other}` } })).json();
  expect(after.held).toBe(1);
  expect(after.named).toBe(true);
});

it("says no to a wrong code the same way it says no to a made-up one", async () => {
  const base = await start();
  for (const wrong of ["ZZZZ-ZZZZ-ZZZZ-ZZZZ", "not a code", ""]) {
    const answer = await POST(base, "/restore", { code: wrong });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ok: false });
  }
});

it("stops a machine working through codes, without saying anything about them", async () => {
  // Five a minute, so the sixth is held back. A person restoring a record
  // types one code; this is for whatever is not a person.
  const base = await start();
  for (let tries = 0; tries < 5; tries++) {
    expect((await POST(base, "/restore", { code: "ZZZZ-ZZZZ-ZZZZ-ZZZZ" })).status).toBe(200);
  }
  const held = await POST(base, "/restore", { code: "ZZZZ-ZZZZ-ZZZZ-ZZZZ" });
  expect(held.status).toBe(429);
  expect(await held.json()).toEqual({ ok: false });
});
