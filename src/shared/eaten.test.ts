import { describe, expect, it } from "vitest";
import { CROSSING_REACH, EATING_REACH, notesEaten } from "./eaten";
import type { SharedBodySnapshot, SharedSnapshot } from "./SharedWorld";
import { SNAPSHOT_FORMAT } from "./snapshotCodec";
import type { JellyPiece } from "../physics/JellyPieces";
import { MOON_SPHERE_RADIUS } from "../world/moon";

function jelly(
  id: string, x: number, z: number, fed: number,
): SharedBodySnapshot {
  return {
    id, owner: 1, color: null, scale: 1, fed,
    // Four particles around the point, which is enough for a middle.
    positions: [
      x - 0.5, 0, z - 0.5, x + 0.5, 0, z - 0.5,
      x + 0.5, 0, z + 0.5, x - 0.5, 0, z + 0.5,
    ],
  };
}

function morsel(id: number, x: number, z: number, tier: number, note: number): JellyPiece {
  return { id, x, y: 0.2, z, tier, note };
}

/**
 * What each eaten morsel was, without where it was.
 *
 * Where it was is carried so the page can print the note over the spot, and
 * these are tests about which morsel was picked.
 */
function sounded(eaten: ReturnType<typeof notesEaten>) {
  return eaten.map(({ note, tier, bodyId }) => ({ note, tier, bodyId }));
}

function snapshot(
  bodies: SharedBodySnapshot[], pieces: JellyPiece[], epoch = 1,
): SharedSnapshot {
  return {
    version: SNAPSHOT_FORMAT,
    epoch,
    sequence: 1,
    step: 1,
    simulationTime: 1 / 60,
    stepMs: 16,
    bodies,
    pieces,
    piecesToFull: 20,
    scaleLimit: 3,
  } as SharedSnapshot;
}

describe("working out which morsels were eaten", () => {
  it("sounds the morsel that went missing beside a jelly that grew", () => {
    const before = snapshot([jelly("a", 0, 0, 5)], [morsel(1, 0.4, 0, 1, 42)]);
    const after = snapshot([jelly("a", 0, 0, 6)], []);

    expect(sounded(notesEaten(before, after))).toEqual([{ note: 42, tier: 1, bodyId: "a" }]);
  });

  it("sounds the morsel under the jelly across a move to the next room", () => {
    // Walking a tune across a boundary ends the tick on the morsel that is
    // being eaten, so this is the one place a note was always lost. What is
    // under the jelly is near enough to be certain about.
    const before = {
      ...snapshot([jelly("a", 0, 0, 5)], [morsel(1, 0.4, 0, 1, 42)]), code: "AAAAA",
    };
    const after = { ...snapshot([jelly("a", 0, 0, 6)], []), code: "BBBBB" };

    expect(sounded(notesEaten(before, after)))
      .toEqual([{ note: 42, tier: 1, bodyId: "a" }]);
  });

  it("says nothing for what the move itself took off the payload", () => {
    // The tick a player walks into the next room, every morsel more than an
    // overlap behind them goes missing at once. One of those read as the
    // morsel eaten would sound a note for food still lying on the ground,
    // so across a move nothing further off than the overlap counts.
    const before = {
      ...snapshot([jelly("a", 0, 0, 5)], [morsel(1, CROSSING_REACH + 1.5, 0, 1, 42)]),
      code: "AAAAA",
    };
    const after = { ...snapshot([jelly("a", 0, 0, 6)], []), code: "BBBBB" };

    expect(notesEaten(before, after)).toEqual([]);
    // The same two payloads inside one room are read as they were: there,
    // a morsel that went missing within reach was eaten.
    expect(sounded(notesEaten({ ...before, code: "BBBBB" }, after)))
      .toEqual([{ note: 42, tier: 1, bodyId: "a" }]);
  });

  it("says nothing when a morsel only left the part of the world being sent", () => {
    // The gate. A morsel disappears when it goes out of range as well as
    // when it is eaten, and sounding a note for that would be a note for
    // food nobody touched.
    const before = snapshot([jelly("a", 0, 0, 5)], [morsel(1, 0.4, 0, 1, 42)]);
    const after = snapshot([jelly("a", 0, 0, 5)], []);

    expect(notesEaten(before, after)).toEqual([]);
  });

  it("says nothing when a jelly grew but nothing went missing in sight", () => {
    const before = snapshot([jelly("a", 0, 0, 5)], [morsel(1, 0.4, 0, 1, 42)]);
    const after = snapshot([jelly("a", 0, 0, 9)], [morsel(1, 0.4, 0, 1, 42)]);

    expect(notesEaten(before, after)).toEqual([]);
  });

  it("sounds a chord when one jelly takes several at once", () => {
    const before = snapshot([jelly("a", 0, 0, 0)], [
      morsel(1, 0.3, 0, 1, 10),
      morsel(2, 0, 0.3, 1, 20),
      morsel(3, -0.3, 0, 1, 30),
    ]);
    const after = snapshot([jelly("a", 0, 0, 3)], []);

    expect(notesEaten(before, after).map((one) => one.note).sort((p, q) => p - q))
      .toEqual([10, 20, 30]);
  });

  it("sounds a chord when two jellies eat on the same frame", () => {
    const before = snapshot(
      [jelly("a", 0, 0, 0), jelly("b", 20, 0, 0)],
      [morsel(1, 0.3, 0, 1, 10), morsel(2, 20.3, 0, 1, 70)],
    );
    const after = snapshot([jelly("a", 0, 0, 1), jelly("b", 20, 0, 1)], []);

    const eaten = notesEaten(before, after);

    expect(eaten).toHaveLength(2);
    expect(eaten.map((one) => one.bodyId).sort()).toEqual(["a", "b"]);
    expect(eaten.map((one) => one.note).sort((p, q) => p - q)).toEqual([10, 70]);
  });

  it("takes only as much as the jelly's total says it ate", () => {
    // Two morsels went missing, one of them out of range of this room; the
    // jelly only grew by one, so only the nearer one was its doing.
    const before = snapshot([jelly("a", 0, 0, 0)], [
      morsel(1, 0.3, 0, 1, 10),
      morsel(2, 3, 0, 1, 20),
    ]);
    const after = snapshot([jelly("a", 0, 0, 1)], []);

    expect(sounded(notesEaten(before, after))).toEqual([{ note: 10, tier: 1, bodyId: "a" }]);
  });

  it("counts a morsel's worth, so one fourfold morsel is not four morsels", () => {
    const before = snapshot([jelly("a", 0, 0, 0)], [
      morsel(1, 0.3, 0, 4, 55),
      morsel(2, 0.6, 0, 1, 66),
    ]);
    const after = snapshot([jelly("a", 0, 0, 4)], []);

    expect(sounded(notesEaten(before, after))).toEqual([{ note: 55, tier: 4, bodyId: "a" }]);
  });

  it("does not let two jellies claim the same morsel", () => {
    const before = snapshot(
      [jelly("a", 0, 0, 0), jelly("b", 1, 0, 0)],
      [morsel(1, 0.5, 0, 1, 10)],
    );
    const after = snapshot([jelly("a", 0, 0, 1), jelly("b", 1, 0, 1)], []);

    expect(notesEaten(before, after)).toHaveLength(1);
  });

  it("will not reach across the room for a morsel", () => {
    const before = snapshot([jelly("a", 0, 0, 0)], [
      morsel(1, EATING_REACH + 5, 0, 1, 10),
    ]);
    const after = snapshot([jelly("a", 0, 0, 1)], []);

    expect(notesEaten(before, after)).toEqual([]);
  });

  it("says nothing without a snapshot to compare against", () => {
    expect(notesEaten(null, snapshot([], []))).toEqual([]);
  });

  it("says nothing across a world that has restarted", () => {
    // New epoch, new ids for everything: nothing can be matched across it.
    const before = snapshot([jelly("a", 0, 0, 5)], [morsel(1, 0.4, 0, 1, 42)], 1);
    const after = snapshot([jelly("a", 0, 0, 9)], [], 2);

    expect(notesEaten(before, after)).toEqual([]);
  });

  it("says nothing for a jelly that was not there before", () => {
    const before = snapshot([], [morsel(1, 0.4, 0, 1, 42)]);
    const after = snapshot([jelly("a", 0, 0, 9)], []);

    expect(notesEaten(before, after)).toEqual([]);
  });

  it("puts up with a body that carries no particles", () => {
    const empty = { ...jelly("a", 0, 0, 1), positions: [] };
    const before = snapshot([{ ...empty, fed: 0 }], [morsel(1, 0, 0, 1, 42)]);

    expect(notesEaten(before, snapshot([empty], []))).toEqual([]);
  });
});

describe("measuring the reach on a ball", () => {
  /** A jelly and a morsel, each given all three coordinates outright. */
  function at(x: number, y: number, z: number, fed: number): SharedBodySnapshot {
    return {
      id: "a", owner: 1, color: null, scale: 1, fed,
      positions: [x, y, z, x, y, z, x, y, z, x, y, z],
    };
  }
  function crumb(id: number, x: number, y: number, z: number): JellyPiece {
    return { id, x, y, z, tier: 1, note: 7 };
  }

  it("does not hand a jelly a morsel from the other side of the Moon", () => {
    // Both poles are at x = 0, z = 0. Measured across the floor they are in
    // the same place, which is how a jelly at the north pole came to be
    // credited with a morsel eaten at the south - and how the jelly that
    // really ate it was left with nothing in reach and no note to sound.
    const north = MOON_SPHERE_RADIUS;
    const before = snapshot([at(0, north, 0, 0)], [crumb(1, 0, -north, 0)]);
    const after = snapshot([at(0, north, 0, 1)], []);

    expect(notesEaten(before, after)).toEqual([]);
  });

  it("still hands it the morsel at its feet, wherever on the ball that is", () => {
    const north = MOON_SPHERE_RADIUS;
    const before = snapshot([at(0, north, 0, 0)], [crumb(1, 0.4, north, 0)]);
    const after = snapshot([at(0, north, 0, 1)], []);

    expect(sounded(notesEaten(before, after)))
      .toEqual([{ note: 7, tier: 1, bodyId: "a" }]);
  });

  it("says where the morsel was, so the page can print the note there", () => {
    const before = snapshot([at(0, 0, 100, 0)], [crumb(1, 1, 2, 100)]);
    const after = snapshot([at(0, 0, 100, 1)], []);

    expect(notesEaten(before, after)[0]).toMatchObject({ x: 1, y: 2, z: 100 });
  });
});
