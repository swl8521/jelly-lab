import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCreatures, levelOf, LEVELS, MOST_EVENTS, SPEED_UNITS_S, waypoint, WITHIN, WALK_MS,
} from "./creatures.mjs";
import { apart, placeOf } from "./moonGeo.mjs";
import { creatureAt } from "../src/shared/creatureMotion.mjs";
import { botKeyOf } from "./botClass.mjs";

const GOOGLE = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const AHREFS = "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Google's own DNS, as far as these tests are concerned. */
const GOOGLE_DNS = {
  reverse: async ip => [`crawl-${ip.replaceAll(".", "-")}.googlebot.com`],
  resolve4: async name => [name.slice("crawl-".length, -".googlebot.com".length).replaceAll("-", ".")],
};
/** A DNS that confirms nothing: what a faked name gets. */
const NO_DNS = { reverse: async () => { throw new Error("NXDOMAIN"); } };

let register, folder;
let clock = 1_700_000_000_000;
beforeEach(() => { clock = 1_700_000_000_000; });

afterEach(() => {
  register?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
  register = undefined; folder = undefined;
});

function start(options = {}) {
  folder ??= mkdtempSync(join(tmpdir(), "creatures-"));
  clock = options.clock ?? 1_700_000_000_000;
  let seeded = 0;
  register = createCreatures({
    file: join(folder, "creatures.jsonl"),
    now: () => clock,
    // Steady numbers, so a spawn is a place rather than a surprise.
    random: () => { seeded += 0.37; return seeded % 1; },
    saveAfterMs: 1,
    timer: false,
    lookup: NO_DNS,
    secret: "a-key-for-the-tests-only-0123456789",
    ...options,
  });
  return register;
}

/** One request, as the server hands them over. */
const hit = (ua, options = {}) => ({
  method: options.method ?? "GET",
  url: options.url ?? "/",
  headers: { "user-agent": ua, "cf-connecting-ip": options.ip ?? "66.249.66.1" },
  socket: { remoteAddress: "127.0.0.1" },
});

async function call(ua, options) {
  register.note(hit(ua, options));
  await register.flush();
}

it("hatches one creature for a crawler, and nothing for a person", async () => {
  start();
  await call(AHREFS);
  expect(register.size()).toBe(1);
  const [one] = register.all().creatures;
  expect(one).toMatchObject({ botType: "other", verified: false, level: 1, totalRequests: 1 });
  expect(Math.abs(one.spawnLat)).toBeLessThanOrEqual(90);
  expect(Math.abs(one.spawnLon)).toBeLessThanOrEqual(180);

  await call(CHROME);
  expect(register.size()).toBe(1);
});

it("sets a stored creature from before the legs walking from where it stood", async () => {
  folder ??= mkdtempSync(join(tmpdir(), "creatures-"));
  const file = join(folder, "creatures.json");
  const born = 1_700_000_000_000;
  writeFileSync(file, JSON.stringify({
    format: 1, clock: 4, counter: 1, secret: "a-key-for-the-tests-only-0123456789",
    creatures: [{
      id: "c1", botKey: "googlebot", botType: "googlebot", verified: true, claimed: false,
      seed: 7, spawnLat: 10, spawnLon: 20, spawnedAt: born, firstSeen: born,
      lastSeen: born + 90 * 60_000, totalRequests: 3, effectiveVisits: 2,
      lastGrowthAt: born, revision: 4,
    }],
  }));
  start({ file, clock: born + 90 * 60_000 });

  // No leg in the file: it sets out from where it was standing, now.
  const [one] = register.all().creatures;
  expect(one.leg.fromLat).toBe(10);
  expect(one.leg.fromLon).toBe(20);
  expect(one.leg.startedAt).toBe(born + 90 * 60_000);
  expect(one.leg.arriveAt).toBeGreaterThan(one.leg.startedAt);
});

it("counts only what a crawler reads, not what the page loads", async () => {
  start();
  for (const url of ["/assets/index-a1.js", "/api/shared/creatures", "/healthz", "/favicon.svg"]) {
    await call(AHREFS, { url });
  }
  expect(register.size()).toBe(0);
  // robots.txt is read by crawlers and by nothing else: the clearest signal.
  await call(AHREFS, { url: "/robots.txt" });
  expect(register.size()).toBe(1);
});

it("keeps one creature however often the same robot calls", async () => {
  start();
  await call(AHREFS);
  for (let again = 0; again < 20; again++) await call(AHREFS);
  expect(register.size()).toBe(1);
  const [one] = register.all().creatures;
  expect(one.totalRequests).toBe(21);
  // Twenty-one requests in the same second is one visit that counts: growth
  // measures coming back, not coming back fast.
  expect(one.effectiveVisits).toBe(1);
  expect(one.level).toBe(1);
});

it("grows a robot that keeps coming back, a minute apart", async () => {
  start();
  await call(AHREFS);
  for (let again = 0; again < LEVELS[2]; again++) {
    clock += 60_000;
    await call(AHREFS);
  }
  const [one] = register.all().creatures;
  expect(one.effectiveVisits).toBe(LEVELS[2] + 1);
  expect(one.level).toBe(3);
  expect(levelOf(one.effectiveVisits)).toBe(3);
});

it("is one creature for a confirmed crawler whatever address it calls from", async () => {
  start({ lookup: GOOGLE_DNS });
  await call(GOOGLE, { ip: "66.249.66.1" });
  await call(GOOGLE, { ip: "66.249.70.9" });
  expect(register.size()).toBe(1);
  const [one] = register.all().creatures;
  expect(one).toMatchObject({ botType: "googlebot", verified: true, totalRequests: 2 });
  expect(register.peek("googlebot")).toBeTruthy();
});

it("refuses a name it cannot confirm, rather than handing over Google's", async () => {
  start({ lookup: NO_DNS });
  await call(GOOGLE, { ip: "203.0.113.7" });
  const [one] = register.all().creatures;
  // The claim failed, so this is an unknown robot - and keyed as one, so it
  // cannot join the real Googlebot's creature later.
  expect(one).toMatchObject({ botType: "other", verified: false });
  expect(register.peek("googlebot")).toBeUndefined();
});

it("takes OpenAI and Anthropic at their word, and says so", async () => {
  start();
  await call("Mozilla/5.0 AppleWebKit/537.36 (compatible; GPTBot/1.2; +https://openai.com/gptbot)");
  const [one] = register.all().creatures;
  // They publish address lists, not reverse DNS: there is nothing here to
  // check, so the creature is a claim and never says it was confirmed.
  expect(one).toMatchObject({ botType: "gptbot", verified: false, claimed: true });
});

it("pushes nobody off the Moon, and takes a whole scanner network as one", async () => {
  // There is no ceiling any more (2026-12-15 사용자 결정), so nothing has to
  // make room. What used to protect Googlebot is now the `/24`: a scanner on
  // a hundred addresses in one network is one creature, not a hundred.
  start({ lookup: GOOGLE_DNS });
  await call(GOOGLE);
  for (let scanner = 0; scanner < 100; scanner++) {
    clock += 1_000;
    await call(AHREFS, { ip: `198.51.100.${scanner}` });
  }
  expect(register.size()).toBe(2);
  expect(register.peek("googlebot")).toBeTruthy();
  // A second network is a second creature.
  clock += 1_000;
  await call(AHREFS, { ip: "203.0.113.9" });
  expect(register.size()).toBe(3);
});

it("sends only what has changed when nobody says where they are looking", async () => {
  start();
  await call(AHREFS, { ip: "198.51.100.1" });
  const first = register.all();
  expect(first.whole).toBe(true);
  expect(first.creatures).toHaveLength(1);
  expect(first.alive).toBe(1);
  // Nothing has happened since: nothing to send.
  expect(register.since(first.clock).creatures).toHaveLength(0);

  clock += 1_000;
  await call(AHREFS, { ip: "203.0.113.2" });
  const next = register.since(first.clock);
  expect(next.creatures).toHaveLength(1);
  expect(next.now).toBe(clock);
  expect(next.gone).toHaveLength(0);

  // A week of silence, and both are still standing: nothing expires.
  clock += 8 * 24 * 60 * 60_000;
  const after = register.since(next.clock);
  expect(after.gone).toEqual([]);
  expect(after.alive).toBe(2);
  expect(register.size()).toBe(2);
});

it("gives away neither the identifier nor the address", async () => {
  start();
  await call(AHREFS, { ip: "203.0.113.7" });
  const body = JSON.stringify(register.all());
  expect(body).not.toContain("203.0.113.7");
  expect(body).not.toContain("botKey");
  expect(body).not.toContain("userAgent");
  expect(body).not.toContain("Ahrefs");
});

it("keeps its creatures, and its key, across a restart", async () => {
  start();
  await call(AHREFS, { ip: "203.0.113.7" });
  clock += 60_000;
  await call(AHREFS, { ip: "203.0.113.7" });
  const before = register.all().creatures[0];
  register.close();

  const again = createCreatures({
    file: join(folder, "creatures.jsonl"), now: () => clock, timer: false, lookup: NO_DNS,
    secret: "a-key-for-the-tests-only-0123456789", saveAfterMs: 1,
  });
  register = again;
  const after = again.all().creatures[0];
  expect(after).toMatchObject({
    id: before.id, botType: before.botType,
    effectiveVisits: 2, totalRequests: 2,
    spawnLat: before.spawnLat, spawnLon: before.spawnLon, seed: before.seed,
  });
  // The same robot comes back to the same creature, which is only possible
  // if the key the hash is made with survived too.
  clock += 60_000;
  again.note(hit(AHREFS, { ip: "203.0.113.7" }));
  await again.flush();
  expect(again.size()).toBe(1);
  expect(again.all().creatures[0].effectiveVisits).toBe(3);
});

it("writes a key of its own when it is given none", async () => {
  folder = mkdtempSync(join(tmpdir(), "creatures-"));
  const file = join(folder, "creatures.jsonl");
  register = createCreatures({ file, now: () => clock, timer: false, lookup: NO_DNS, saveAfterMs: 1 });
  await call(AHREFS);
  register.close();
  const rows = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
  const meta = rows.filter(row => row.t === "m").at(-1);
  expect(meta.secret).toHaveLength(64);
  expect(rows.filter(row => row.t === "c")).toHaveLength(1);
  // Without this the register would hatch every scanner afresh on every
  // restart, because the hash it recognises them by would be a new one.
  expect(readFileSync(file, "utf8")).not.toContain("66.249.66.1");
});

it("drops a flood rather than holding it in memory", async () => {
  start();
  for (let again = 0; again < 900; again++) register.note(hit(AHREFS, { ip: `198.51.100.${again % 250}` }));
  await register.flush();
  // Whatever got in, the queue did not grow without end. There is no limit
  // on the register itself any more; the networks are the limit.
  expect(register.size()).toBeGreaterThan(0);
  expect(register.size()).toBeLessThanOrEqual(2);
});

it("survives a file it did not write", async () => {
  folder = mkdtempSync(join(tmpdir(), "creatures-"));
  const file = join(folder, "creatures.json");
  const { writeFileSync } = await import("node:fs");
  writeFileSync(file, JSON.stringify({
    format: 1, clock: "soon", counter: -4,
    creatures: [
      {}, { id: "c1" },
        { id: "c3", botKey: "old", botType: "other", spawnLat: 0, spawnLon: 0 },
      { id: "c2", botKey: "k", botType: "other", spawnLat: 800, spawnLon: 0, effectiveVisits: -3, lastSeen: 1_700_000_000_000 },
    ],
    past: [{ botType: "other", creatures: "many" }],
  }), "utf8");
  register = createCreatures({ file, now: () => clock, timer: false, lookup: NO_DNS, secret: "k".repeat(40) });
  const kept = register.all().creatures;
  // Both rows that have the fields a creature needs are kept, however old
  // their last visit: nothing expires any more. The two that have not are
  // dropped, and a nonsense latitude is folded onto the pole.
  expect(kept.map(one => one.id).sort()).toEqual(["c2", "c3"]);
  expect(kept.find(one => one.id === "c2"))
    .toMatchObject({ spawnLat: 90, effectiveVisits: 1, level: 1 });
});

it("writes down a birth, a level and a waking, and nothing else", async () => {
  start();
  await call(AHREFS);
  expect(register.history().map(one => one.what)).toEqual(["born"]);

  // Visits inside the growth gap are counted but are not an event: a robot
  // that calls fifty times an hour has not done fifty things worth reading.
  clock += 1_000;
  await call(AHREFS);
  expect(register.history()).toHaveLength(1);

  // The visit that takes it to the next level is.
  for (let again = 0; again < LEVELS[1]; again++) {
    clock += 60_000;
    await call(AHREFS);
  }
  const grew = register.history().filter(one => one.what === "grew");
  expect(grew).toHaveLength(1);
  expect(grew[0].level).toBe(2);

  // Nothing else is ever written down: there is no waking to write (로드맵
  // A절 3-바), so a day of calling adds no events but the levels.
  const kinds = new Set(register.history().map(one => one.what));
  expect([...kinds].sort()).toEqual(["born", "grew"]);
});

it("hands a page only the events it has not been told of", async () => {
  start();
  await call(AHREFS);
  const first = register.all();
  expect(first.events).toHaveLength(1);
  expect(first.events[0].what).toBe("born");

  // Nothing new: the same page asking again is told about nothing at all.
  expect(register.since(first.clock).events).toEqual([]);

  // The visits that take it up a level are the next thing it is told.
  for (let again = 0; again < LEVELS[1]; again++) {
    clock += 60_000;
    await call(AHREFS);
  }
  const next = register.since(first.clock);
  expect(next.events.map(one => one.what)).toEqual(["grew"]);
});

it("remembers the last so many events and no more", async () => {
  start();
  // A birth apiece: enough robots that the oldest entries fall off the end.
  for (let again = 0; again < MOST_EVENTS + 20; again++) {
    clock += 60_000;
    // A network apiece, because a whole `/24` is one creature now.
    await call(`Mozilla/5.0 (compatible; TestBot/${again}; +http://example.test/bot)`, {
      ip: `198.51.${again % 256}.4`,
    });
  }
  const history = register.history();
  expect(history).toHaveLength(MOST_EVENTS);
  expect(history.at(-1).at).toBe(clock);
});

it("does not hand out an event with a revision a page already holds", async () => {
  folder = mkdtempSync(join(tmpdir(), "creatures-"));
  const file = join(folder, "creatures.json");
  start({ file });
  await call(AHREFS);
  register.close();

  // A register that comes back up carries on above the saved clock, or the
  // next thing to happen would take a number pages have been told they hold.
  register = createCreatures({ file, now: () => clock, timer: false, lookup: NO_DNS, saveAfterMs: 1 });
  const held = register.all().clock;
  for (let again = 0; again < LEVELS[1]; again++) {
    clock += 60_000;
    await call(AHREFS);
  }
  for (const one of register.since(held).events) expect(one.clock).toBeGreaterThan(held);
});

it("hands the board the totals the near list cannot give it", async () => {
  start({ lookup: GOOGLE_DNS });
  await call(GOOGLE);
  clock += 1_000;
  await call(GOOGLE);
  clock += 1_000;
  await call(AHREFS, { ip: "203.0.113.9" });
  const all = register.all();
  expect(all.alive).toBe(2);
  expect(all.kinds).toEqual([
    { botType: "googlebot", alive: 1, requests: 2 },
    { botType: "other", alive: 1, requests: 1 },
  ]);
  // What left before 3-c is carried forward and never added to again.
  expect(all.past).toEqual([]);
});

/** A stand-in for the stones' register: a few places, and taking them away. */
function someStones(rows) {
  const standing = new Map(rows.map(row => [row.n, row]));
  const taken = [];
  return {
    standing,
    taken,
    standingStones: () => [...standing.values()],
    takeStone(n, by, at) {
      if (!standing.has(n)) return null;
      standing.delete(n);
      taken.push({ n, by, at });
      return { n };
    },
  };
}

/** A controlled free route; no destination refers to a stone. */
function route(fromLon, toLon, startedAt, arriveAt) {
  return { fromLat: 0, fromLon, toLat: 0, toLon, startedAt, arriveAt, stone: null };
}
async function walker(ip = "10.1.1.1") {
  await call(AHREFS, { ip });
  return register.peek(botKeyOf("a-key-for-the-tests-only-0123456789", ip, AHREFS));
}
function setRoute(one, leg) {
  one.leg = leg;
  one.next = route(leg.toLon, leg.toLon + 10, leg.arriveAt, leg.arriveAt + 100_000);
  one.sweptAt = leg.startedAt;
}

it("never aims its current or next route at stones, including newly placed ones", async () => {
  const stones = someStones([]);
  start({ ...stones });
  const one = await walker();
  const before = structuredClone(register.all().creatures[0]);
  stones.standing.set(1, { n: 1, lat: 60, lon: -120, at: clock });
  stones.standing.set(2, { n: 2, lat: -60, lon: 120, at: clock });
  clock += 30_000;
  const after = register.all().creatures[0];
  expect(after.leg).toEqual(before.leg);
  expect(after.next).toEqual(before.next);
  expect(after.leg.stone).toBeNull();
  expect(after.next.stone).toBeNull();
  expect(stones.taken).toEqual([]);
  expect(one.stones).toBe(0);
});

it("takes a stone while passing within 10km and keeps both routes unchanged", async () => {
  const stones = someStones([{ n: 1, lat: 0, lon: 0, at: clock }]);
  start({ ...stones });
  const one = await walker();
  const startAt = clock;
  setRoute(one, route(-2, 2, clock, clock + 40_000));
  const before = structuredClone(one.leg);
  const next = structuredClone(one.next);
  clock += 20_000;
  const shown = register.all().creatures[0];
  expect(stones.taken).toHaveLength(1);
  const when = stones.taken[0].at;
  expect(when).toBeGreaterThan(startAt);
  expect(when).toBeLessThan(clock);
  const position = creatureAt(shown, when);
  expect(apart(placeOf(position.x, position.y, position.z), { lat: 0, lon: 0 })).toBeLessThanOrEqual(1.001);
  const earlier = creatureAt(shown, when - 100);
  expect(apart(placeOf(earlier.x, earlier.y, earlier.z), { lat: 0, lon: 0 })).toBeGreaterThan(1);
  expect(one.leg).toEqual(before);
  expect(one.next).toEqual(next);
  expect(one.stones).toBe(1);
  expect(register.history().find(row => row.what === "took").at).toBe(when);
});

it("awards a contested crossing to the first contact, not the first registered creature", async () => {
  const stones = someStones([{ n: 1, lat: 0, lon: 0, at: clock }]);
  start({ ...stones });
  const first = await walker();
  const second = await walker("10.2.1.1");
  setRoute(first, route(-4, 4, clock, clock + 80_000));
  setRoute(second, route(-2, 2, clock, clock + 40_000));
  const startAt = clock;
  clock += 31 * 60_000;
  register.all();
  expect(stones.taken).toHaveLength(1);
  expect(stones.taken[0].by).toBe(second.id);
  expect(stones.taken[0].at).toBeLessThan(startAt + 20_000);
  expect(first.stones).toBe(0);
  register.close();
  const saved = readFileSync(join(folder, "creatures.jsonl"), "utf8")
    .trim().split("\n").map(line => JSON.parse(line));
  expect(saved.find(row => row.t === "e" && row.what === "took").at).toBe(stones.taken[0].at);
});

it("orders contacts across subsequent segments of different creatures", async () => {
  const stones = someStones([
    { n: 1, lat: 0, lon: 0, at: clock },
    { n: 2, lat: 0, lon: 2, at: clock },
  ]);
  start({ ...stones });
  const first = await walker();
  const second = await walker("10.2.1.1");
  setRoute(first, route(-2, 0, clock, clock + 20_000));
  first.next = route(0, 4, clock + 20_000, clock + 60_000);
  setRoute(second, route(4, 0, clock, clock + 30_000));
  clock += 90_000;
  register.all();
  expect(stones.taken.find(row => row.n === 2).by).toBe(second.id);
  expect(stones.taken.map(row => row.at)).toEqual(stones.taken.map(row => row.at).sort((a, b) => a - b));
});

it("does not collect stones beyond 10km or before they were placed", async () => {
  const stones = someStones([
    { n: 1, lat: 1, lon: 0, at: clock },
    { n: 2, lat: 0, lon: 0, at: clock + 35_000 },
  ]);
  start({ ...stones });
  const one = await walker();
  setRoute(one, route(-2, 2, clock, clock + 40_000));
  clock += 40_000;
  register.all();
  expect(stones.taken).toEqual([]);
});

it("replaces legacy stone targets with free routes without awarding the target", async () => {
  const stones = someStones([{ n: 1, lat: 0, lon: 0, at: clock }]);
  start({ ...stones });
  const one = await walker();
  setRoute(one, { ...route(-2, 0, clock, clock + 40_000), stone: 1 });
  clock += 10_000;
  register.all();
  expect(one.leg.stone).toBeNull();
  expect(one.next.stone).toBeNull();
  expect(one.leg.startedAt).toBe(clock);
  expect(Number.isFinite(one.leg.arriveAt)).toBe(true);
  expect(stones.taken).toEqual([]);
});

it("walks and collects in the background without any page query, and stops its timer on close", async () => {
  vi.useFakeTimers();
  try {
    const stones = someStones([{ n: 1, lat: 0, lon: 0, at: clock }]);
    start({ ...stones, timer: undefined, saveAfterMs: 5000 });
    const one = await walker();
    setRoute(one, route(-2, 2, clock, clock + 40_000));
    const before = one.leg;
    clock += 50_000;
    // No all(), since(), advance() or HTTP request after hatching.
    await vi.advanceTimersByTimeAsync(WALK_MS);
    expect(stones.taken).toHaveLength(1);
    expect(one.stones).toBe(1);
    expect(one.leg.startedAt).toBe(before.arriveAt);
    register.close();
    expect(vi.getTimerCount()).toBe(0);
    const saved = structuredClone(one.leg);
    clock += 1_000_000;
    await vi.advanceTimersByTimeAsync(WALK_MS * 2);
    expect(one.leg).toEqual(saved);
  } finally {
    register?.close();
    vi.useRealTimers();
  }
});

it("replays every leg on restart and collects beyond the old eight-leg limit without requests", async () => {
  start();
  await walker();
  register.close();
  const checkpoint = readFileSync(join(folder, "creatures.jsonl"), "utf8");
  const probeFile = join(folder, "probe.jsonl");
  writeFileSync(probeFile, checkpoint);
  const probe = createCreatures({ file: probeFile, now: () => clock, timer: false });
  let resumed;
  try {
    // A frequently updated reference walks twelve complete legs.
    for (let step = 0; step < 12; step++) {
      clock = probe.all().creatures[0].leg.arriveAt;
      probe.advance();
    }
    const reference = probe.all().creatures[0];
    const leg = reference.leg;
    clock = Math.floor((leg.startedAt + leg.arriveAt) / 2);
    const point = creatureAt(reference, clock);
    const stones = someStones([{ n: 1, ...placeOf(point.x, point.y, point.z), at: leg.startedAt }]);
    probe.advance();
    const expected = probe.all().creatures[0];
    const resumedFile = join(folder, "resumed.jsonl");
    writeFileSync(resumedFile, checkpoint);
    // Startup itself catches up; no public read or advance triggers collection.
    resumed = createCreatures({ file: resumedFile, now: () => clock, ...stones });
    expect(stones.taken).toHaveLength(1);
    expect(stones.taken[0].at).toBeGreaterThanOrEqual(leg.startedAt);
    expect(stones.taken[0].at).toBeLessThanOrEqual(clock);
    const actual = resumed.all().creatures[0];
    expect(actual.leg).toEqual(expected.leg);
    expect(actual.next).toEqual(expected.next);
    expect(actual.stones).toBe(1);
    resumed.close();
    const again = createCreatures({ file: resumedFile, now: () => clock, timer: false, ...stones });
    try { expect(again.all().creatures[0].stones).toBe(1); }
    finally { again.close(); }
    expect(stones.taken).toHaveLength(1);
  } finally {
    probe.close(); resumed?.close();
  }
});

it("keeps walking when there is no stone anywhere on the Moon", async () => {
  start();
  await call(AHREFS);
  const [born] = register.all().creatures;
  expect(born.leg.stone).toBeNull();

  // A day later it is still on a leg, and on a different one.
  clock = born.leg.startedAt + 24 * 60 * 60_000;
  const [after] = register.all().creatures;
  expect(after.leg.stone).toBeNull();
  expect(after.leg.arriveAt).toBeGreaterThan(clock);
  expect(after.leg.startedAt).toBeGreaterThan(born.leg.startedAt);
  expect(apart(
    { lat: born.leg.toLat, lon: born.leg.toLon },
    { lat: after.leg.toLat, lon: after.leg.toLon },
  )).toBeGreaterThan(1);
});

it("draws its waypoints evenly over the whole Moon", () => {
  // Uniform on the sphere, not on the latitude: the three bands below are of
  // equal area, so a third of the waypoints belongs in each.
  const bands = [0, 0, 0];
  const total = 6_000;
  for (let index = 0; index < total; index++) {
    const spot = waypoint(index * 7 + 1, (index % 50) * 2);
    const share = Math.sin((spot.lat * Math.PI) / 180);
    bands[share < -1 / 3 ? 0 : share < 1 / 3 ? 1 : 2] += 1;
    expect(Math.abs(spot.lat)).toBeLessThanOrEqual(90);
    expect(Math.abs(spot.lon)).toBeLessThanOrEqual(180);
  }
  for (const band of bands) expect(band / total).toBeGreaterThan(0.3);
  for (const band of bands) expect(band / total).toBeLessThan(0.37);
});

it("counts passing collections, preserves the last five and does not collect twice", async () => {
  const stones = someStones(Array.from({ length: 7 }, (_, index) => ({
    n: index + 1, lat: 0, lon: -1.5 + index * 0.5, at: clock,
  })));
  start({ ...stones });
  const one = await walker();
  setRoute(one, route(-2, 2, clock, clock + 40_000));
  clock += 40_000;
  register.all();
  expect(one.stones).toBe(7);
  expect(one.recent).toEqual(stones.taken.slice(-5).map(row => row.n));
  register.all();
  expect(one.stones).toBe(7);
  expect(register.history().filter(row => row.what === "took")).toHaveLength(7);
});

it("reads an old file with a kind of event it has never heard of", () => {
  folder ??= mkdtempSync(join(tmpdir(), "creatures-"));
  const file = join(folder, "creatures.json");
  const born = 1_700_000_000_000;
  writeFileSync(file, JSON.stringify({
    format: 1, clock: 9, counter: 1, secret: "a-key-for-the-tests-only-0123456789",
    creatures: [],
    // One from a newer server, one from an older one. Neither throws, and
    // the one this register knows nothing about is simply not kept.
    events: [
      { id: "c1", botType: "other", what: "danced", level: 1, at: born, clock: 7 },
      { id: "c1", botType: "other", what: "took", level: 1, at: born, clock: 8, stone: 42 },
      { id: "c1", botType: "other", what: "woke", level: 1, at: born, clock: 9 },
    ],
  }));
  start({ file, clock: born });
  const kept = register.history();
  expect(kept.map(one => one.what)).toEqual(["took", "woke"]);
  expect(kept[0].stone).toBe(42);
});

it("moves the whole-file register of before into lines, and keeps everything", () => {
  folder ??= mkdtempSync(join(tmpdir(), "creatures-"));
  const before = join(folder, "creatures.json");
  const file = join(folder, "creatures.jsonl");
  const born = 1_700_000_000_000;
  writeFileSync(before, JSON.stringify({
    format: 1, clock: 12, counter: 3, secret: "a-key-for-the-tests-only-0123456789",
    creatures: [{
      id: "c3", botKey: "googlebot", botType: "googlebot", verified: true, claimed: false,
      seed: 7, spawnLat: 10, spawnLon: 20, spawnedAt: born, firstSeen: born,
      lastSeen: born, totalRequests: 9, effectiveVisits: 6, lastGrowthAt: born, revision: 12,
    }],
    events: [{ id: "c3", botType: "googlebot", what: "born", level: 1, at: born, clock: 5 }],
    past: [{ botType: "other", creatures: 2, requests: 40 }],
  }), "utf8");

  start({ file, before, clock: born });
  const answer = register.all();
  expect(answer.creatures).toHaveLength(1);
  expect(answer.creatures[0]).toMatchObject({ id: "c3", totalRequests: 9, effectiveVisits: 6 });
  expect(answer.past).toEqual([{ botType: "other", creatures: 2, requests: 40 }]);
  expect(register.history().map(one => one.what)).toEqual(["born"]);
  // The old file is left where it was - it is the way back - and the new one
  // is lines.
  expect(JSON.parse(readFileSync(before, "utf8")).format).toBe(1);
  const rows = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
  expect(rows[0].t).toBe("m");
  expect(rows.filter(row => row.t === "c")).toHaveLength(1);
  expect(rows.filter(row => row.t === "e")).toHaveLength(1);
});

it("reads back the last line a creature wrote, not the first", async () => {
  folder = mkdtempSync(join(tmpdir(), "creatures-"));
  const file = join(folder, "creatures.jsonl");
  start({ file });
  await call(AHREFS, { ip: "203.0.113.7" });
  for (let again = 0; again < 5; again += 1) {
    clock += 60_000;
    await call(AHREFS, { ip: "203.0.113.7" });
  }
  const before = register.all().creatures[0];
  expect(before.totalRequests).toBe(6);
  register.close();
  // Six visits, so several lines for the one creature. The folding keeps the
  // last of them.
  const rows = readFileSync(file, "utf8").trim().split("\n");
  expect(rows.length).toBeGreaterThan(2);

  register = createCreatures({
    file, now: () => clock, timer: false, lookup: NO_DNS,
    secret: "a-key-for-the-tests-only-0123456789",
  });
  const after = register.all().creatures;
  expect(after).toHaveLength(1);
  expect(after[0]).toMatchObject({
    id: before.id, totalRequests: 6, effectiveVisits: before.effectiveVisits,
    stones: before.stones, revision: before.revision,
  });
});

it("answers with what is near, which is not the same as what is left", async () => {
  start();
  // Twenty of them, so there are more than the handful that come whether or
  // not they are near.
  for (let again = 0; again < 20; again += 1) {
    clock += 1_000;
    await call(`Mozilla/5.0 (compatible; TestBot/${again}; +http://example.test/bot)`, {
      ip: `198.51.${again}.4`,
    });
  }
  expect(register.size()).toBe(20);

  const [one] = register.all().creatures;
  const here = { lat: one.leg.fromLat, lon: one.leg.fromLon };
  const near = register.since(0, { ...here, within: 1 });
  // A circle a kilometre wide: what comes is the nearest few, nearest first,
  // and the one being stood on is the first of them.
  expect(near.creatures).toHaveLength(12);
  expect(near.creatures[0].id).toBe(one.id);
  // And the rest are not "gone" - they are not near. Nothing has left.
  expect(near.gone).toEqual([]);
  expect(near.alive).toBe(20);
  expect(near.whole).toBe(true);
  expect(register.size()).toBe(20);

  // A circle big enough for the whole Moon holds every one of them.
  const all = register.since(0, { ...here, within: 600 });
  expect(all.creatures).toHaveLength(20);
  expect(WITHIN).toBeGreaterThan(60);
});

it("folds a file of ten thousand lines quickly enough to serve a page", () => {
  folder = mkdtempSync(join(tmpdir(), "creatures-"));
  const file = join(folder, "creatures.jsonl");
  const born = 1_700_000_000_000;
  const rows = [JSON.stringify({ t: "m", clock: 1, counter: 0, secret: "k".repeat(40) })];
  for (let index = 0; index < 10_000; index += 1) {
    rows.push(JSON.stringify({
      t: "c",
      id: `c${index}`, botKey: `k${index}`, botType: "other", verified: false, claimed: false,
      seed: index + 1, spawnLat: (index % 180) - 90, spawnLon: (index % 360) - 180,
      spawnedAt: born, firstSeen: born, lastSeen: born, totalRequests: 1, effectiveVisits: 1,
      lastGrowthAt: born, stones: 0, recent: [], legs: 0, leg: null, next: null,
      revision: index + 2,
    }));
  }
  writeFileSync(file, `${rows.join("\n")}\n`, "utf8");

  const began = performance.now();
  register = createCreatures({
    file, now: () => born, timer: false, lookup: NO_DNS, secret: "k".repeat(40),
  });
  const took = performance.now() - began;
  expect(register.size()).toBe(10_000);
  // Reading is once, at startup, and it is not allowed to be a minute of it.
  expect(took).toBeLessThan(3_000);

  // And answering from ten thousand is still an answer: one circle's worth,
  // not the lot.
  const near = register.since(0, { lat: 0, lon: 0, within: 60 });
  expect(near.alive).toBe(10_000);
  expect(near.creatures.length).toBeLessThan(10_000);
});

it("always has somebody near enough to watch, however empty the Moon is", async () => {
  // Five creatures on a Moon 1,091 units round: the circle a page asks about
  // is usually empty, and an empty answer is a board with nothing to watch.
  start();
  for (let again = 0; again < 5; again += 1) {
    clock += 1_000;
    await call(`Mozilla/5.0 (compatible; TestBot/${again}; +http://example.test/bot)`, {
      ip: `198.51.${again}.4`,
    });
  }
  expect(register.size()).toBe(5);
  const near = register.since(0, { lat: 0, lon: 0, within: 1 });
  expect(near.creatures).toHaveLength(5);
  // And the history is still only what the page has not been told of.
  expect(near.wholeEvents).toBe(true);
  expect(register.since(near.clock, { lat: 0, lon: 0, within: 1 }).wholeEvents).toBe(false);
});
