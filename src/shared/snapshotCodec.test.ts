import { describe, expect, it } from "vitest";
import { SharedWorld, isSharedSnapshot, type SharedSnapshot } from "./SharedWorld";
import {
  COORDINATE_STEP, FIXED_SIZE, HEADER_SIZE, PIECE_SIZE, SNAPSHOT_FORMAT,
  decodeSnapshot, encodeSnapshot,
} from "./snapshotCodec";
import { createWorldBounds } from "../physics/WorldBounds";
import { HOME, HOME_ROOM } from "./roundTesting";

/** A room that has been running, so the snapshot is not all round numbers. */
function room(): SharedWorld {
  const world = new SharedWorld();
  world.addJelly("mine");
  world.addJelly("yours");
  // Colour is bought with what the floor paid, and these tests are about
  // bytes rather than about earning it.
  world.setColor("yours", 0x3366cc);
  world.advance(0.5);
  return world;
}

function round(snapshot: SharedSnapshot): SharedSnapshot {
  const decoded = decodeSnapshot(encodeSnapshot(snapshot));
  expect(decoded).not.toBeNull();
  return decoded!;
}

describe("a snapshot as bytes", () => {
  it("comes back as the same snapshot", () => {
    const original = room().snapshot(2);
    const copy = round(original);

    expect(isSharedSnapshot(copy)).toBe(true);
    expect(copy.version).toBe(SNAPSHOT_FORMAT);
    expect(copy.epoch).toBe(original.epoch);
    expect(copy.sequence).toBe(original.sequence);
    expect(copy.step).toBe(original.step);
    expect(copy.simulationTime).toBe(original.simulationTime);
    expect(copy.piecesToFull).toBe(original.piecesToFull);
    expect(copy.you).toBe(2);
    expect(copy.bodies.map((body) => body.id)).toEqual(original.bodies.map((body) => body.id));
    expect(copy.bodies.map((body) => body.owner)).toEqual(original.bodies.map((body) => body.owner));
    expect(copy.bodies.map((body) => body.color)).toEqual(original.bodies.map((body) => body.color));
    expect(copy.bodies.map((body) => body.fed)).toEqual(original.bodies.map((body) => body.fed));
  });

  it("carries the name over the jelly, and nothing where there is none", () => {
    const world = room();
    world.setName("mine", "젤리 왕");

    const original = world.snapshot(1);
    const copy = round(original);

    expect(isSharedSnapshot(copy)).toBe(true);
    expect(copy.bodies.map((body) => body.name))
      .toEqual(original.bodies.map((body) => body.name));
    // One of the two said who they are; the other is a stranger and is
    // drawn without a label.
    expect(copy.bodies.filter((body) => body.name === "젤리 왕")).toHaveLength(1);
    expect(copy.bodies.filter((body) => body.name === undefined)).toHaveLength(1);

    // A name of the wrong sort is not drawn over anybody's jelly.
    expect(isSharedSnapshot({
      ...copy, bodies: [{ ...copy.bodies[0], name: "" }],
    })).toBe(false);
    expect(isSharedSnapshot({
      ...copy, bodies: [{ ...copy.bodies[0], name: "가".repeat(25) }],
    })).toBe(false);
  });

  it("keeps every coordinate within a millimetre", () => {
    const original = room().snapshot();
    const copy = round(original);

    let worst = 0;
    for (let b = 0; b < original.bodies.length; b++) {
      const before = original.bodies[b].positions;
      const after = copy.bodies[b].positions;
      expect(after).toHaveLength(before.length);
      for (let i = 0; i < before.length; i++) {
        worst = Math.max(worst, Math.abs(before[i] - after[i]));
      }
    }

    // Half a step is the most rounding can cost, plus what float32 does to
    // the origin the offsets are measured from.
    expect(worst).toBeLessThan(COORDINATE_STEP);
    expect(worst).toBeGreaterThan(0);
  });

  it("is a small fraction of the same snapshot as text", () => {
    const snapshot = room().snapshot();

    const text = new TextEncoder().encode(JSON.stringify(snapshot)).length;
    const bytes = encodeSnapshot(snapshot).byteLength;

    // How much smaller depends on what the room holds. A jelly is 64 points
    // of three numbers and shrinks eightfold; a morsel is an id and a place,
    // nearly as short written out as packed, so a room of two jellies on a
    // floor full of food is the format's worst case. The per-body number
    // below is what the transfer budget actually rests on.
    expect(bytes * 5).toBeLessThan(text);

    // A jelly is 64 particles of 3 int16 each - 384 bytes - and the rest is
    // its id, colour, size and origin. This is the number the transfer
    // budget is built on, so it is checked rather than assumed.
    const perBody = (bytes - FIXED_SIZE - snapshot.pieces.length * PIECE_SIZE)
 / snapshot.bodies.length;
    expect(perBody).toBeLessThan(430);
  });

  it("carries a room with nothing in it", () => {
    const empty = new SharedWorld().snapshot();
    const copy = round(empty);

    expect(copy.bodies).toEqual([]);
    expect(copy.pieces).toHaveLength(empty.pieces.length);
    expect(isSharedSnapshot(copy)).toBe(true);
  });

  it("carries the morsels where they lie", () => {
    const snapshot = room().snapshot();
    expect(snapshot.pieces.length).toBeGreaterThan(0);

    const copy = round(snapshot);

    expect(copy.pieces.map((piece) => piece.id)).toEqual(snapshot.pieces.map((piece) => piece.id));
    for (let i = 0; i < snapshot.pieces.length; i++) {
      expect(copy.pieces[i].x).toBeCloseTo(snapshot.pieces[i].x, 4);
      expect(copy.pieces[i].y).toBeCloseTo(snapshot.pieces[i].y, 4);
      expect(copy.pieces[i].z).toBeCloseTo(snapshot.pieces[i].z, 4);
    }
  });
});

describe("what the format says about itself", () => {
  it("carries the world size when the room sends one", () => {
    const world = new SharedWorld({ bounds: createWorldBounds(80) });
    world.addJelly("mine");

    expect(round(world.snapshot()).halfExtent).toBeCloseTo(80, 5);
  });

  it("leaves out what the snapshot did not have", () => {
    const snapshot = room().snapshot();
    delete snapshot.divisionAt;
    delete snapshot.halfExtent;

    const copy = round(snapshot);

    expect("divisionAt" in copy).toBe(false);
    expect("halfExtent" in copy).toBe(false);
    expect("you" in copy).toBe(false);
  });

  it("keeps a black jelly apart from an unpainted one", () => {
    const world = room();
    world.setColor("mine", 0x000000);

    const copy = round(world.snapshot());

    expect(copy.bodies[0].color).toBe(0x000000);
    expect(copy.bodies[1].color).toBe(0x3366cc);
  });
});

describe("bytes that are not a snapshot", () => {
  /**
   * A message with none of the optional fields, so the body count sits right
   * after the header and the tampering below lands where it means to.
   */
  const bytes = () => {
    const snapshot = room().snapshot();
    delete snapshot.divisionAt;
    delete snapshot.halfExtent;
    delete snapshot.all;
    return encodeSnapshot(snapshot);
  };

  it("refuses a format this build does not know", () => {
    const wrong = bytes();
    wrong[0] = SNAPSHOT_FORMAT + 1;

    expect(decodeSnapshot(wrong)).toBeNull();
  });

  it("refuses a message that stops partway", () => {
    const whole = bytes();

    // Every truncation, not just a convenient one: a short read must never
    // reach the viewer as a snapshot with missing jellies.
    for (let length = 0; length < whole.byteLength; length++) {
      expect(decodeSnapshot(whole.subarray(0, length))).toBeNull();
    }
  });

  it("refuses more jellies than a room can hold", () => {
    const lying = bytes();
    new DataView(lying.buffer).setUint16(HEADER_SIZE, 5000, true);

    expect(decodeSnapshot(lying)).toBeNull();
  });

  it("refuses an id that is not text", () => {
    const whole = bytes();
    // After the header come the body count and the first id's length byte.
    whole[HEADER_SIZE + 3] = 0xff;

    expect(decodeSnapshot(whole)).toBeNull();
  });

  it("reads a message that sits inside a larger buffer", () => {
    const whole = bytes();
    const padded = new Uint8Array(whole.byteLength + 8);
    padded.set(whole, 4);

    const copy = decodeSnapshot(padded.subarray(4, 4 + whole.byteLength));

    expect(copy?.bodies).toHaveLength(2);
  });
});

it("carries the room's own code, and refuses a message from a newer format", () => {
  const world = new SharedWorld({ random: () => 0.5 });
  world.setView("mine", HOME);
  world.addJelly("mine");
  const here = HOME_ROOM;

  const sent = [...world.snapshotsByCell([here]).values()][0] as SharedSnapshot;
  const read = decodeSnapshot(encodeSnapshot(sent));

  // The code names the room this payload is the inside of, so the viewer can
  // write it on the floor.
  expect(sent.code).toMatch(/^[A-Z0-9]{5}$/);
  expect(read?.code).toBe(sent.code);
  expect(isSharedSnapshot(read)).toBe(true);

  // A code of the wrong shape is not drawn: it would be whatever the sender
  // felt like putting on the floor.
  expect(isSharedSnapshot({ ...sent, code: "abc" })).toBe(false);
  expect(isSharedSnapshot({ ...sent, code: "ABCDEF" })).toBe(false);

  // The format moved, so a viewer from before it refuses these bytes.
  expect(SNAPSHOT_FORMAT).toBe(6);
  const bytes = encodeSnapshot(sent);
  bytes[0] = SNAPSHOT_FORMAT + 1;
  expect(decodeSnapshot(bytes)).toBeNull();
});
