import { expect, it, vi } from "vitest";
import { applyStones, NO_STONES, readStoneReply, StoneRoom, STONE_POLL_MS, type StoneReply } from "./stoneRoom";
import { readStone, stoneName } from "./stones";

const REPLY: StoneReply = {
  clock: 4, now: 1_000, whole: true, placed: 2,
  stones: [{ n: 1, lat: 10, lon: 20, at: 100 }, { n: 2, lat: -5, lon: 170, at: 200 }],
  gone: [], here: { lat: -5, lon: 170, stone: 2 }, left: 3,
};

it("loads existing stones after moving to another visitor and refreshes the whole circle", async () => {
  vi.useFakeTimers();
  let collected = false;
  const fetcher = vi.fn(async (url: string) => ({
    ok: true, status: 200,
    json: async () => ({ ...REPLY, here: null,
      stones: !collected && url.includes("lon=90.0000") ? REPLY.stones : [],
    }),
  }));
  vi.stubGlobal("fetch", fetcher);
  const room = new StoneRoom(() => {});
  try {
    room.look({ lat: 0, lon: 0 });
    room.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(room.known.stones).toEqual([]);
    room.look({ lat: 0, lon: 90 });
    await vi.advanceTimersByTimeAsync(0);
    expect(room.known.stones).toEqual(REPLY.stones);
    collected = true;
    await vi.advanceTimersByTimeAsync(STONE_POLL_MS);
    expect(room.known.stones).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (const [url] of fetcher.mock.calls) expect(url).toContain("since=0&");
  } finally {
    room.stop(); vi.unstubAllGlobals(); vi.useRealTimers();
  }
});

it("queues the new circle when the visit moves the camera during a reply", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async (url: string) => {
    expect(url).toContain("since=0");
    return { ok: true, status: 200, json: async () => REPLY };
  });
  vi.stubGlobal("fetch", fetcher);
  const room = new StoneRoom(state => { if (state.here) room.look(state.here); });
  try {
    room.look({ lat: 0, lon: 0 });
    room.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0]).toContain("lat=-5.0000&lon=170.0000");
    expect(room.known.stones).toEqual(REPLY.stones);
  } finally {
    room.stop(); vi.unstubAllGlobals(); vi.useRealTimers();
  }
});

it("polls the map independently without placing a visitor's stone and stops on close", async () => {
  vi.useFakeTimers();
  let collected = false;
  const fetcher = vi.fn(async (url: string, options: RequestInit) => {
    expect(url).toBe("/api/shared/stones/map");
    expect(options.headers).not.toHaveProperty("x-jelly-action");
    return { ok: true, status: 200, json: async () => ({
      ...REPLY, here: null, stones: collected ? [] : REPLY.stones,
    }) };
  });
  vi.stubGlobal("fetch", fetcher);
  const room = new StoneRoom(() => {}, Date.now, true);
  try {
    room.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(room.known.stones).toEqual(REPLY.stones);
    collected = true;
    await vi.advanceTimersByTimeAsync(STONE_POLL_MS);
    expect(room.known.stones).toEqual([]);
    room.stop();
    await vi.advanceTimersByTimeAsync(STONE_POLL_MS);
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    room.stop(); vi.unstubAllGlobals(); vi.useRealTimers();
  }
});

it("removes confirmed collections immediately and ignores stale stone replies", async () => {
  vi.useFakeTimers();
  let finish: (() => void) | undefined;
  let reads = 0;
  const fetcher = vi.fn(async () => {
    if (reads++ > 0) await new Promise<void>(resolve => { finish = resolve; });
    return { ok: true, status: 200, json: async () => REPLY };
  });
  vi.stubGlobal("fetch", fetcher);
  const changed = vi.fn();
  const room = new StoneRoom(changed);
  try {
    room.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(room.known.stones).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(STONE_POLL_MS);
    room.removeCollected([1]);
    expect(room.known.stones.map(one => one.n)).toEqual([2]);
    expect(changed.mock.lastCall?.[0].stones.map((one: { n: number }) => one.n)).toEqual([2]);
    finish!();
    await vi.advanceTimersByTimeAsync(0);
    expect(room.known.stones.map(one => one.n)).toEqual([2]);
  } finally {
    room.stop(); vi.unstubAllGlobals(); vi.useRealTimers();
  }
});

it("names a stone the same in both languages, with no thousands separator", () => {
  // A proper name, not a quantity: `MoonStone 1428`, never `MoonStone 1,428`.
  expect(stoneName(1428)).toBe("MoonStone 1428");
  expect(stoneName(1)).toBe("MoonStone 1");
});

it("refuses anything that is not a stone", () => {
  expect(readStone({ n: 1, lat: 0, lon: 0, at: 5 })).toEqual({ n: 1, lat: 0, lon: 0, at: 5 });
  expect(readStone({ n: 0, lat: 0, lon: 0 })).toBe(null);
  expect(readStone({ n: 1.5, lat: 0, lon: 0 })).toBe(null);
  expect(readStone({ n: 1, lat: "north", lon: 0 })).toBe(null);
  expect(readStone(null)).toBe(null);
  // Out of the world is pulled back into it rather than thrown away.
  expect(readStone({ n: 2, lat: 120, lon: -400 })).toMatchObject({ lat: 90, lon: -180 });
});

it("reads a reply, and takes nothing from one that is not a reply", () => {
  expect(readStoneReply(REPLY)).toEqual(REPLY);
  expect(readStoneReply({ ...REPLY, stones: [{ n: 1, lat: 0, lon: 0 }, "no"] })?.stones)
    .toEqual([{ n: 1, lat: 0, lon: 0, at: 0 }]);
  // A visit with no stone placed is still a place to stand.
  expect(readStoneReply({ ...REPLY, here: { lat: 1, lon: 2, stone: null } })?.here)
    .toEqual({ lat: 1, lon: 2, stone: null });
  expect(readStoneReply({ ...REPLY, here: undefined })?.here).toBe(null);
  expect(readStoneReply({ clock: 1 })).toBe(null);
  expect(readStoneReply(null)).toBe(null);
});

it("patches what it holds, and keeps the place it was given", () => {
  const first = applyStones(NO_STONES, REPLY);
  expect(first.stones.map(one => one.n)).toEqual([1, 2]);
  expect(first.here).toEqual({ lat: -5, lon: 170, stone: 2 });
  expect(first.placed).toBe(2);

  // A patch adds what is new and drops what a creature has taken.
  const next = applyStones(first, {
    ...REPLY, whole: false, clock: 9, placed: 3,
    stones: [{ n: 3, lat: 0, lon: 0, at: 300 }], gone: [1], here: null,
  });
  expect(next.stones.map(one => one.n)).toEqual([2, 3]);
  // The server does not say where this browser is on every answer, and a
  // page that forgot would be thrown back to the landing site.
  expect(next.here).toEqual(first.here);
  expect(next.clock).toBe(9);

  // A whole answer replaces what is near, which is how a page that has
  // walked a long way is told what is around it now.
  const moved = applyStones(next, {
    ...REPLY, whole: true, clock: 11, placed: 3,
    stones: [{ n: 7, lat: 50, lon: 50, at: 700 }], gone: [], here: null,
  });
  expect(moved.stones.map(one => one.n)).toEqual([7]);
  // The count only ever goes up: a nearby-only answer must not shrink it.
  expect(applyStones(moved, { ...REPLY, placed: 0, stones: [], here: null }).placed).toBe(3);
});

it("folds a stone it has just placed in, and counts down with the server", async () => {
  const fetcher = vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
    if (init?.method !== "POST") {
      return { ok: true, status: 200, json: async () => ({ ...REPLY, stones: [], here: null }) };
    }
    return {
      ok: true, status: 201,
      json: async () => ({ stone: { n: 9, lat: 1, lon: 2, at: 50 }, left: 2 }),
    };
  });
  vi.stubGlobal("fetch", fetcher);
  const seen: number[] = [];
  const room = new StoneRoom(state => seen.push(state.left));
  try {
    room.look({ lat: 1, lon: 2 });
    room.start();
    await Promise.resolve();
    const put = await room.place({ lat: 1, lon: 2 });
    expect(put.stone?.n).toBe(9);
    // The stone is there at once: the poll is half a minute off, and a stone
    // that appeared half a minute late would read as a button that failed.
    expect(room.known.stones.map(one => one.n)).toContain(9);
    expect(room.known.left).toBe(2);
    expect(seen.at(-1)).toBe(2);
    // What it sent is where the page said it was standing, and nothing else.
    const body = JSON.parse(fetcher.mock.calls.at(-1)?.[1]?.body ?? "{}");
    expect(body).toEqual({ lat: 1, lon: 2 });
  } finally {
    room.stop();
    vi.unstubAllGlobals();
  }
});

it("says why a stone was refused and places nothing", async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: { method?: string }) => {
    if (init?.method !== "POST") {
      return { ok: true, status: 200, json: async () => ({ ...REPLY, stones: [], here: null }) };
    }
    return { ok: false, status: 409, json: async () => ({ stone: null, left: 0, why: "spent" }) };
  }));
  const room = new StoneRoom(() => {});
  try {
    room.start();
    await Promise.resolve();
    const put = await room.place({ lat: 0, lon: 0 });
    expect(put.stone).toBe(null);
    expect(put.why).toBe("spent");
    // A refusal still carries the count, so the button can go grey.
    expect(room.known.left).toBe(0);
    expect(room.known.stones).toEqual([]);
  } finally {
    room.stop();
    vi.unstubAllGlobals();
  }
});

it("treats a server that cannot be reached as a refusal, not a crash", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no network"); }));
  const room = new StoneRoom(() => {});
  try {
    expect(await room.place({ lat: 0, lon: 0 })).toEqual({ stone: null, why: "offline" });
    expect(room.known.left).toBe(3);
  } finally {
    room.stop();
    vi.unstubAllGlobals();
  }
});
