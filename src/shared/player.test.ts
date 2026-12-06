import { describe, expect, it } from "vitest";

import {
  NAME_MOST, playerLines, readPlayer, spellDay, spellSpan, tidyId, tidyName,
} from "./player";

describe("the id a page checks before it asks the room", () => {
  it("agrees with the room about what an id is", () => {
    expect(tidyId("Mina")).toBe("mina");
    expect(tidyId(" jelly_01 ")).toBe("jelly_01");
    expect(tidyId("a")).toBeNull();
    expect(tidyId("mi na")).toBeNull();
    expect(tidyId("a".repeat(25))).toBeNull();
  });

  it("takes a nickname as typed, up to a line of it", () => {
    expect(tidyName("  젤리 왕 ")).toBe("젤리 왕");
    expect(tidyName("")).toBeNull();
    expect([...(tidyName("가".repeat(40)) ?? "")]).toHaveLength(NAME_MOST);
  });
});

describe("a record as it arrives", () => {
  const whole = {
    id: "mina", name: "젤리 왕", firstSeen: 1_700_000_000_000,
    lastSeen: 1_700_000_100_000, visits: 4, seconds: 3_720, tunes: 7,
    morsels: 120, rooms: 3, at: { x: 1, y: 2, z: 3 }, code: "AB12C",
  };

  it("comes back as it was sent", () => {
    expect(readPlayer(whole)).toEqual(whole);
  });

  it("is nothing at all without an id that is one", () => {
    expect(readPlayer(null)).toBeNull();
    expect(readPlayer({ ...whole, id: "mi na" })).toBeNull();
    expect(readPlayer("mina")).toBeNull();
  });

  it("stands in for whatever is missing rather than refusing the row", () => {
    const thin = readPlayer({ id: "mina" });

    // A room that has just met somebody has nothing but their id, and the
    // nickname starts as the id.
    expect(thin).toMatchObject({
      name: "mina", tunes: 0, seconds: 0, at: null, code: null,
    });
    expect(readPlayer({ ...whole, at: { x: 1, y: 2 }, code: "nope" }))
      .toMatchObject({ at: null, code: null });
    expect(readPlayer({ ...whole, tunes: -4, seconds: Number.NaN }))
      .toMatchObject({ tunes: 0, seconds: 0 });
  });
});

describe("what the panel says", () => {
  it("tells the time the way a person tells it", () => {
    expect(spellSpan(0)).toBe("0초");
    expect(spellSpan(42)).toBe("42초");
    expect(spellSpan(60)).toBe("1분");
    expect(spellSpan(25 * 60)).toBe("25분");
    expect(spellSpan(3_600)).toBe("1시간");
    expect(spellSpan(3_720)).toBe("1시간 2분");
    expect(spellSpan(-5)).toBe("0초");
  });

  it("says nothing rather than 1970 for a day that never happened", () => {
    expect(spellDay(0)).toBe("-");
    expect(spellDay(Date.UTC(2026, 11, 6, 12))).toContain("2026");
  });

  it("lays out every line with something in it", () => {
    const lines = playerLines(readPlayer({ id: "mina", tunes: 3, seconds: 90 })!);

    expect(lines.map((line) => line.label)).toContain("연주한 곡");
    expect(lines.every((line) => line.value.length > 0)).toBe(true);
    expect(lines.find((line) => line.label === "연주한 곡")?.value).toBe("3곡");
    expect(lines.find((line) => line.label === "접속 시간")?.value).toBe("1분");
    // Nowhere yet: a player who has not been put down anywhere.
    expect(lines.find((line) => line.label === "마지막 위치")?.value).toBe("-");
  });
});
