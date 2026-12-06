import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createPlayers, tidyId, tidyName, tidyTune } from "./players.mjs";

function store(extra = {}) {
  const folder = mkdtempSync(join(tmpdir(), "jelly-players-"));
  const file = join(folder, "players.json");

  return { file, players: createPlayers({ file, saveAfterMs: 1, ...extra }) };
}

describe("an id", () => {
  it("is the same person however it is typed", () => {
    expect(tidyId("Mina")).toBe("mina");
    expect(tidyId("  MINA  ")).toBe("mina");
    expect(tidyId("jelly_01")).toBe("jelly_01");
    expect(tidyId("jelly-01")).toBe("jelly-01");
  });

  it("is refused when it is not one", () => {
    // Too short to be anybody, too long for a list, and the characters that
    // are a way of looking like somebody else.
    expect(tidyId("a")).toBeNull();
    expect(tidyId("a".repeat(25))).toBeNull();
    expect(tidyId("mi na")).toBeNull();
    expect(tidyId("mi.na")).toBeNull();
    expect(tidyId("_mina")).toBeNull();
    expect(tidyId(12)).toBeNull();
  });
});

describe("a nickname", () => {
  it("is whatever a player calls themselves, within a line", () => {
    expect(tidyName("  젤리 왕  ")).toBe("젤리 왕");
    expect(tidyName("mi\u0000na")).toBe("mi na");
    expect([...tidyName("가".repeat(40))]).toHaveLength(16);
    expect(tidyName("   ")).toBeNull();
    expect(tidyName(null)).toBeNull();
  });
});

describe("claiming an id", () => {
  it("starts a record whose name is the id, and counts the visit", () => {
    const { players } = store();

    const first = players.claim("Mina");

    expect(first).toMatchObject({
      id: "mina", name: "mina", visits: 1, seconds: 0, tunes: 0, morsels: 0, at: null,
    });

    // Coming back is the same record, one visit on.
    expect(players.claim("mina")?.visits).toBe(2);
    expect(players.size).toBe(1);
  });

  it("gives whoever types an id that id's records, there being no password", () => {
    const { players } = store();

    players.claim("mina");
    players.record("mina", { tunesMore: 3 });

    // Said plainly because it is the whole shape of this: an id is a claim.
    expect(players.claim("mina")?.tunes).toBe(3);
  });

  it("says no to an id that is not one, and stores nothing", () => {
    const { players } = store();

    expect(players.claim("mi na")).toBeNull();
    expect(players.size).toBe(0);
  });
});

describe("a record", () => {
  it("adds up what the room reports since it last said anything", () => {
    const { players } = store();
    players.claim("mina");

    players.record("mina", { secondsMore: 5, morselsMore: 2, rooms: 3 });
    const after = players.record("mina", { secondsMore: 5.4, tunesMore: 1, morselsMore: 1 });

    expect(after).toMatchObject({ seconds: 10, tunes: 1, morsels: 3, rooms: 3 });
  });

  it("keeps the most rooms it has ever seen, not the fewest", () => {
    const { players } = store();
    players.claim("mina");
    players.record("mina", { rooms: 9 });

    // A player who comes back has a shorter list than their record: the
    // room's own list goes with the connection, the record does not.
    expect(players.record("mina", { rooms: 1 })?.rooms).toBe(9);
  });

  it("keeps where they were, to the centimetre, with the room's code", () => {
    const { players } = store();
    players.claim("mina");

    const after = players.record("mina", {
      at: { x: 1.23456, y: -2, z: 3 }, code: "AB12C",
    });

    expect(after?.at).toEqual({ x: 1.23, y: -2, z: 3 });
    expect(after?.code).toBe("AB12C");

    // A place that is not one leaves the last one standing.
    expect(players.record("mina", { at: { x: Number.NaN, y: 0, z: 0 } })?.at)
      .toEqual({ x: 1.23, y: -2, z: 3 });
  });

  it("keeps the colour their jelly is painted, and only a real colour", () => {
    const { players } = store();
    players.claim("mina");

    expect(players.read("mina").color).toBeNull();
    expect(players.record("mina", { color: 0xea86ad })?.color).toBe(0xea86ad);
    // Not a colour: the one on record stands.
    expect(players.record("mina", { color: -1 })?.color).toBe(0xea86ad);
    expect(players.record("mina", { color: 1.5 })?.color).toBe(0xea86ad);
  });

  it("keeps what they are made of, and nothing else", () => {
    const { players } = store();
    players.claim("mina");

    expect(players.read("mina").form).toBe("jelly");
    expect(players.record("mina", { form: "blob" })?.form).toBe("blob");
    // Not a shape the room has: the one on record stands.
    expect(players.record("mina", { form: "slime" })?.form).toBe("blob");
    expect(players.record("mina", { form: "jelly" })?.form).toBe("jelly");
  });

  it("is nobody's until the id has been claimed", () => {
    const { players } = store();

    expect(players.record("mina", { tunesMore: 1 })).toBeNull();
    expect(players.rename("mina", "젤리 왕")).toBeNull();
  });
});

describe("tunes", () => {
  it("knows a tune's name from something that is not one", () => {
    expect(tidyTune("Fur-Elise")).toBe("fur-elise");
    expect(tidyTune("fur elise")).toBeNull();
    expect(tidyTune("-fur")).toBeNull();
    expect(tidyTune(7)).toBeNull();
  });

  it("counts each tune this player has played, as well as how many in all", () => {
    const { players } = store();
    players.claim("mina");

    players.record("mina", { tunesMore: 1, played: "Fur-Elise" });
    players.record("mina", { tunesMore: 1, played: "fur-elise" });
    const after = players.record("mina", { tunesMore: 1, played: "gymnopedie-1" });

    expect(after).toMatchObject({
      tunes: 3, played: { "fur-elise": 2, "gymnopedie-1": 1 },
    });
  });

  it("holds a heart and a star, and counts the hearts across everybody", () => {
    const { players } = store();
    players.claim("mina");
    players.claim("jun");

    expect(players.mark("mina", "fur-elise", "liked", true)?.liked).toEqual(["fur-elise"]);
    expect(players.mark("jun", "fur-elise", "liked", true)?.liked).toEqual(["fur-elise"]);
    expect(players.mark("mina", "fur-elise", "starred", true)?.starred)
      .toEqual(["fur-elise"]);

    // A star is this player's own shelf; nobody counts it.
    expect(players.likes()).toEqual({ "fur-elise": 2 });

    // Pressing it again says the same thing rather than the opposite: the
    // mark is sent as what it should become.
    expect(players.mark("mina", "fur-elise", "liked", true)?.liked).toEqual(["fur-elise"]);
    expect(players.likes()).toEqual({ "fur-elise": 2 });

    // And taken away, the tally comes back down - to nothing at all rather
    // than to a tune everybody has stopped liking.
    expect(players.mark("mina", "fur-elise", "liked", false)?.liked).toEqual([]);
    expect(players.likes()).toEqual({ "fur-elise": 1 });
    players.mark("jun", "fur-elise", "liked", false);
    expect(players.likes()).toEqual({});
  });

  it("refuses a mark that is not one, and an id nobody has claimed", () => {
    const { players } = store();
    players.claim("mina");

    expect(players.mark("mina", "fur elise", "liked", true)).toBeNull();
    expect(players.mark("mina", "fur-elise", "loved", true)).toBeNull();
    expect(players.mark("nobody", "fur-elise", "liked", true)).toBeNull();
  });

  it("reads the lists back from the file, tally and all", () => {
    const { file, players } = store();
    players.claim("mina");
    players.record("mina", { played: "fur-elise" });
    players.mark("mina", "fur-elise", "liked", true);
    players.mark("mina", "gymnopedie-1", "starred", true);
    players.save();

    const again = createPlayers({ file });

    expect(again.read("mina")).toMatchObject({
      played: { "fur-elise": 1 },
      liked: ["fur-elise"],
      starred: ["gymnopedie-1"],
    });
    expect(again.likes()).toEqual({ "fur-elise": 1 });
  });

  it("hands out copies, so a caller cannot write into the store", () => {
    const { players } = store();
    players.claim("mina");
    players.mark("mina", "fur-elise", "liked", true);

    const mine = players.read("mina");
    mine.liked.push("not-a-tune");
    mine.played["not-a-tune"] = 99;

    expect(players.read("mina")).toMatchObject({
      liked: ["fur-elise"], played: {},
    });
  });
});

describe("renaming", () => {
  it("changes the name and leaves the id alone", () => {
    const { players } = store();
    players.claim("mina");

    const after = players.rename("MINA", " 젤리 왕 ");

    expect(after).toMatchObject({ id: "mina", name: "젤리 왕" });
    expect(players.rename("mina", "   ")).toBeNull();
    expect(players.read("mina")?.name).toBe("젤리 왕");
  });
});

describe("the file", () => {
  it("is written and read back", () => {
    const { file, players } = store();
    players.claim("mina");
    players.record("mina", { secondsMore: 30, tunesMore: 2, at: { x: 1, y: 2, z: 3 } });
    players.rename("mina", "젤리 왕");
    players.save();

    const again = createPlayers({ file });

    expect(again.read("mina")).toMatchObject({
      name: "젤리 왕", seconds: 30, tunes: 2, at: { x: 1, y: 2, z: 3 },
    });
  });

  it("starts empty when there is nothing readable there", () => {
    const { file, players } = store();

    expect(players.size).toBe(0);

    writeFileSync(file, "{ this is not json", "utf8");

    // A room whose records got lost is a room that has never had a player,
    // as far as starting up goes.
    expect(createPlayers({ file }).size).toBe(0);
  });

  it("drops a stored row's nonsense rather than the row", () => {
    const { file } = store();
    writeFileSync(file, JSON.stringify({
      players: [
        { id: "mina", seconds: "lots", tunes: -3, at: { x: 1 }, code: "nope" },
        { id: "mi na", seconds: 5 },
      ],
    }), "utf8");

    const players = createPlayers({ file });

    expect(players.size).toBe(1);
    expect(players.read("mina")).toMatchObject({
      name: "mina", seconds: 0, tunes: 0, at: null, code: null,
    });
  });

  it("holds nothing but the players", () => {
    const { file, players } = store();
    players.claim("mina");
    players.close();

    const read = JSON.parse(readFileSync(file, "utf8"));

    expect(read.version).toBe(1);
    expect(read.players).toHaveLength(1);
  });
});
