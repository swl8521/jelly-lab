import { afterEach, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSharedApi } from "./shared-api.mjs";
import { createNations } from "./nations.mjs";
import { createRocks } from "./rocks.mjs";
import { createJudge } from "./judge.mjs";
import { seasonEnd, seasonOf } from "./season.mjs";
import { rockSites } from "../src/shared/mining";

// Several cells, because one holds a few dozen rocks and a hero is one in
// two hundred.
const sites = ["17:0", "17:1", "17:2", "17:3", "17:4", "17:5", "17:6", "17:7", "17:8", "17:9",
  "16:0", "16:1", "16:2", "16:3", "16:4", "18:0", "18:1", "18:2", "18:3", "18:4"].flatMap(key => rockSites(key));
// What a rock is worth is the judge's to say, under this test's own key.
const judge = createJudge({ secret: "a-key-for-the-tests-only-0123456789" });
const hero = sites.map(site => site.id).find(id => judge.gradeOf(id) === "hero");
const rare = sites.map(site => site.id).find(id => judge.gradeOf(id) === "rare");

let server, api, nations, rocks, folder;

afterEach(async () => {
  api?.close(); nations?.close(); rocks?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
  if (server) await new Promise(done => { server.close(() => done()); server.closeAllConnections(); });
  server = undefined; folder = undefined;
});

async function start() {
  folder = mkdtempSync(join(tmpdir(), "nations-api-"));
  nations = createNations({ file: join(folder, "nations.json"), saveAfterMs: 1 });
  rocks = createRocks({ file: join(folder, "rocks.json"), saveAfterMs: 1, seed: () => 7, judge });
  api = createSharedApi({ nations, rocks, judge });
  server = createServer((request, response) => { if (!api.handle(request, response)) response.writeHead(404).end(); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${server.address().port}`;
}

const pick = (base, code, cookie) => fetch(`${base}/api/shared/nations`, {
  method: "POST", body: JSON.stringify({ code }),
  headers: { "content-type": "application/json", "x-jelly-action": "nations", cookie },
});

it("hands a visitor a token and an empty board, then takes their country", async () => {
  const base = await start();
  const first = await fetch(`${base}/api/shared/nations`);
  expect(first.status).toBe(200);
  const cookie = first.headers.get("set-cookie").split(";")[0];
  const season = seasonOf(Date.now());
  expect(await first.json()).toEqual({
    mine: null, board: [], season, endsAt: seasonEnd(season), last: { season: 0, rows: [] }, finds: [],
  });

  const joined = await pick(base, "kr", cookie);
  expect(await joined.json()).toEqual({
    mine: "KR", board: [{ code: "KR", score: 0, miners: 1, players: 1, wins: 0 }],
    season, endsAt: seasonEnd(season), last: { season: 0, rows: [] }, finds: [],
  });
  // The choice is remembered for this browser, cookie and all.
  const again = await fetch(`${base}/api/shared/nations`, { headers: { cookie } });
  expect((await again.json()).mine).toBe("KR");
});

it("turns the rocks it grants into points for that browser's country", async () => {
  const base = await start();
  const first = await fetch(`${base}/api/shared/nations`);
  const cookie = first.headers.get("set-cookie").split(";")[0];
  await pick(base, "KR", cookie);

  const claimed = await fetch(`${base}/api/shared/rocks`, {
    method: "POST", body: JSON.stringify({ ids: [rare, hero] }),
    headers: { "content-type": "application/json", "x-jelly-action": "rocks", cookie },
  });
  expect((await claimed.json()).granted.sort()).toEqual([rare, hero].sort());
  // 희귀 1 + 영웅 5, worked out from the ids rather than sent in.
  const board = await fetch(`${base}/api/shared/nations`, { headers: { cookie } });
  expect((await board.json()).board).toEqual([{ code: "KR", score: 6, miners: 1, players: 1, wins: 0 }]);
});

it("refuses a choice without a token, without the action header, or of no country", async () => {
  const base = await start();
  const first = await fetch(`${base}/api/shared/nations`);
  const cookie = first.headers.get("set-cookie").split(";")[0];

  expect((await pick(base, "KR", undefined)).status).toBe(403);
  const noHeader = await fetch(`${base}/api/shared/nations`, {
    method: "POST", body: JSON.stringify({ code: "KR" }),
    headers: { "content-type": "application/json", cookie },
  });
  expect(noHeader.status).toBe(403);
  expect((await pick(base, "ZZ", cookie)).status).toBe(400);
  expect((await fetch(`${base}/api/shared/nations`, { headers: { cookie } }).then(answer => answer.json())).mine).toBe(null);
});

it("says there is no board at all when the room keeps no score", async () => {
  folder = mkdtempSync(join(tmpdir(), "nations-api-"));
  api = createSharedApi({});
  server = createServer((request, response) => { if (!api.handle(request, response)) response.writeHead(404).end(); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  expect((await fetch(`${base}/api/shared/nations`)).status).toBe(404);
});
