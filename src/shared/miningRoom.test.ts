import { afterEach, describe, expect, it, vi } from "vitest";
import { applyReply, readReply, EMPTY_ROOM, MiningRoom, ROOM_RETRY_MS, ROOM_POLL_MS, ROOM_URL } from "./miningRoom";
import { eventAt, EVENT_SIZE } from "./miningEvents";

const reply = (over: Partial<ReturnType<typeof base>> = {}) => ({ ...base(), ...over });
const base = () => ({ version: 2, full: true, taken: ["17:0/3"], events: [{ seed: 9, endsAt: 1_000 }] });

afterEach(() => { vi.unstubAllGlobals(); });

describe("the room's side of the Moon", () => {
  it("reads only an answer that is one", () => {
    expect(readReply(reply())).toMatchObject({ version: 2, taken: ["17:0/3"] });
    for (const junk of [null, 7, {}, { version: 1.5, taken: [], events: [] }, { version: 1, taken: "no", events: [] }]) {
      expect(readReply(junk)).toBe(null);
    }
    // Nonsense inside a sound answer is dropped, not refused.
    expect(readReply({ version: 1, taken: [1, "17:0/3"], events: [{ seed: "x", endsAt: 1 }] }))
      .toMatchObject({ taken: ["17:0/3"], events: [] });
  });

  it("replaces the register on a full answer and adds to it on a later one", () => {
    const first = applyReply(EMPTY_ROOM, readReply(reply())!);
    expect([...first.taken]).toEqual(["17:0/3"]);
    expect(first.events[0].sites).toHaveLength(EVENT_SIZE);
    expect(first.events[0]).toEqual(eventAt(9, 1_000));
    const next = applyReply(first, readReply(reply({ version: 3, full: false, taken: ["17:0/4"] }))!);
    expect([...next.taken].sort()).toEqual(["17:0/3", "17:0/4"]);
    // A pile that has not changed is the same pile, not a rebuilt one.
    expect(next.events[0]).toBe(first.events[0]);
    const fresh = applyReply(next, readReply(reply({ version: 9, full: true, taken: [] }))!);
    expect([...fresh.taken]).toEqual([]);
  });

  it("asks once, then claims what it has taken", async () => {
    const fetched: { url: string; body?: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      fetched.push({ url, body: init?.body as string | undefined });
      if (init?.method === "POST") {
        return { ok: true, json: async () => ({ version: 3, granted: ["17:0/5"], denied: ["17:0/6"] }) };
      }
      return { ok: true, json: async () => reply() };
    }));
    const changes: boolean[] = [];
    const room = new MiningRoom((_, reachable) => changes.push(reachable));
    room.start();
    await vi.waitFor(() => expect(changes.length).toBeGreaterThan(0));
    expect(fetched[0].url).toBe(`${ROOM_URL}?since=0`);
    expect(room.known.taken.has("17:0/3")).toBe(true);
    expect(await room.claim(["17:0/5", "17:0/6"])).toEqual(["17:0/5"]);
    expect(JSON.parse(fetched[1].body!)).toEqual({ ids: ["17:0/5", "17:0/6"] });
    // Someone else's rock is now known to be gone.
    expect(room.known.taken.has("17:0/6")).toBe(true);
    // A rock the register already shows as taken is not asked for again.
    expect(await room.claim(["17:0/3"])).toEqual([]);
    expect(fetched).toHaveLength(2);
    room.stop();
  });

  it("asks again sooner after a miss than after an answer", () => {
    expect(ROOM_RETRY_MS).toBeLessThan(ROOM_POLL_MS);
  });

  it("grants nothing while the room is out of reach, and says so once", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no room"); }));
    const changes: boolean[] = [];
    const room = new MiningRoom((_, reachable) => changes.push(reachable));
    room.start();
    await vi.waitFor(() => expect(changes).toEqual([false]));
    expect(room.online).toBe(false);
    expect(await room.claim(["17:0/5"])).toEqual([]);
    // Still out of reach: the page is not told twice.
    expect(changes).toEqual([false]);
    room.stop();
  });
});
