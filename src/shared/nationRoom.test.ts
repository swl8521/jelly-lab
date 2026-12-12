import { describe, expect, it, vi } from "vitest";
import { NationRoom, readBoard, readChosen, rankOf, NO_NATIONS } from "./nationRoom";

const board = [
  { code: "KR", score: 30, miners: 2 },
  { code: "JP", score: 7, miners: 1 },
];

describe("reading the board", () => {
  it("takes an answer the page can name, and nothing else", () => {
    expect(readBoard({ mine: "KR", board })).toEqual({ mine: "KR", board });
    expect(readBoard({ mine: "kr", board: [] })).toEqual({ mine: "KR", board: [] });
    // A country the page cannot name is left out rather than shown as unknown.
    expect(readBoard({ mine: "ZZ", board: [{ code: "ZZ", score: 5, miners: 1 }, ...board] }))
      .toEqual({ mine: null, board });
    for (const nonsense of [null, "board", {}, { board: 7 }]) expect(readBoard(nonsense)).toBe(null);
  });

  it("reads what this browser remembers, and ignores what is not a country", () => {
    expect(readChosen("KR")).toBe("KR");
    expect(readChosen("kr")).toBe("KR");
    expect(readChosen("ZZ")).toBe(null);
    expect(readChosen(null)).toBe(null);
  });

  it("says where a country stands, and 0 for one that is not on the board", () => {
    expect(rankOf(board, "KR")).toBe(1);
    expect(rankOf(board, "JP")).toBe(2);
    expect(rankOf(board, "US")).toBe(0);
    expect(rankOf(board, null)).toBe(0);
  });
});

describe("keeping in step with the board", () => {
  const answer = (value: unknown, ok = true) =>
    Promise.resolve({ ok, json: () => Promise.resolve(value) } as Response);

  it("asks once, and says so when the room is out of reach", async () => {
    const heard: { state: typeof NO_NATIONS; online: boolean }[] = [];
    vi.stubGlobal("fetch", vi.fn(() => answer({ mine: "KR", board })));
    const room = new NationRoom((state, online) => heard.push({ state, online }));
    room.start();
    await vi.waitFor(() => expect(heard).toHaveLength(1));
    room.stop();
    expect(heard[0]).toEqual({ state: { mine: "KR", board }, online: true });
    expect(room.known.mine).toBe("KR");

    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("무응답"))));
    const offline = new NationRoom((state, online) => heard.push({ state, online }));
    offline.start();
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    offline.stop();
    expect(heard[1].online).toBe(false);
  });

  it("says again which country it is from when the cookie has forgotten", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((_url: string, options?: RequestInit) => {
      if (options?.method !== "POST") return answer({ mine: null, board: [] });
      sent.push(JSON.parse(String(options.body)));
      return answer({ mine: "KR", board });
    }));
    const room = new NationRoom(() => {}, "kr");
    room.start();
    await vi.waitFor(() => expect(room.known.mine).toBe("KR"));
    room.stop();
    expect(sent).toEqual([{ code: "KR" }]);
  });

  it("asks the board again the moment a score has moved", async () => {
    let score = 0;
    const asked = vi.fn(() => answer({ mine: "KR", board: [{ code: "KR", score, miners: 1 }] }));
    vi.stubGlobal("fetch", asked);
    const room = new NationRoom(() => {});
    room.start();
    await vi.waitFor(() => expect(room.known.board[0].score).toBe(0));
    score = 6;
    await room.refresh();
    expect(room.known.board[0].score).toBe(6);
    expect(asked).toHaveBeenCalledTimes(2);
    // A stopped room asks nothing more.
    room.stop();
    await room.refresh();
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("takes a country the room accepts, and refuses one it cannot name", async () => {
    vi.stubGlobal("fetch", vi.fn(() => answer({ mine: "US", board: [{ code: "US", score: 0, miners: 1 }] })));
    const room = new NationRoom(() => {});
    expect(await room.join("us")).toBe("US");
    expect(room.known.board).toHaveLength(1);
    // Not a country: the page does not even ask.
    expect(await room.join("ZZ")).toBe("US");
    // A room that refuses leaves the picker to try again.
    vi.stubGlobal("fetch", vi.fn(() => answer({}, false)));
    expect(await room.join("JP")).toBe(null);
    expect(room.online).toBe(false);
  });
});
