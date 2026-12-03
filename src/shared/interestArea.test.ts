import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { cellKeyOf } from "./aoi";
import { DEFAULT_INTEREST_RADIUS, createWorldBounds } from "../physics/WorldBounds";

/**
 * A world large enough to stand outside what is near the jellies. The default
 * room fits inside one interest area on purpose - it has to behave exactly as
 * it did - so showing the filtering at all takes a bigger world.
 */
function wideWorld(): SharedWorld {
  return new SharedWorld({ bounds: createWorldBounds(400), random: spread() });
}

/** Scatters morsels the same way every run, rather than piling them up. */
function spread(): () => number {
  let seed = 7;
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

/** Everyone's jelly starts near the middle, which is where they are placed. */
const middle = cellKeyOf(0, 0);
const faraway = cellKeyOf(DEFAULT_INTEREST_RADIUS * 8, 0);

function bytesOf(snapshot: unknown): number {
  return JSON.stringify(snapshot).length;
}

describe("a client is sent the part of the world it is in", () => {
  it("leaves out what is too far away to matter", () => {
    const world = wideWorld();
    world.addJelly("mine");

    expect(world.snapshot(1, middle).bodies).toHaveLength(1);
    expect(world.snapshot(2, faraway).bodies).toHaveLength(0);
  });

  it("keeps sending what is near, including other people's jellies", () => {
    const world = wideWorld();
    world.addJelly("mine");
    world.addJelly("yours");

    expect(world.snapshot(1, middle).bodies).toHaveLength(2);
  });

  it("still sends the whole world when no cell is given", () => {
    const world = wideWorld();
    world.addJelly("mine");

    expect(world.snapshot().bodies).toHaveLength(1);
  });

  it("sends morsels by interest too, since they go out every tick", () => {
    const world = wideWorld();

    const near = world.snapshot(1, middle).pieces;
    const all = world.snapshot().pieces;

    // Scattered across a world this wide, most of them are nowhere near.
    expect(all.length).toBeGreaterThan(near.length);

    for (const piece of near) {
      expect(Math.hypot(piece.x, piece.z)).toBeLessThanOrEqual(DEFAULT_INTEREST_RADIUS * 2);
    }
  });
});

describe("what one person is sent", () => {
  it("does not grow with a crowd that is somewhere else", () => {
    const world = wideWorld();
    world.addJelly("first");

    const alone = bytesOf(world.snapshot(1, faraway));
    const nearAlone = bytesOf(world.snapshot(1, middle));

    // The room fills up on the other side of the world.
    for (let i = 0; i < 7; i++) world.addJelly(`crowd-${i}`);

    const crowded = bytesOf(world.snapshot(1, faraway));

    // Only the sequence number grew, by a digit at most.
    expect(Math.abs(crowded - alone)).toBeLessThan(4);
    // Being among them is what costs: this is the traffic that was going to
    // everybody before.
    expect(bytesOf(world.snapshot(1, middle))).toBeGreaterThan(nearAlone * 2);
  });
});

describe("where a client is taken to be", () => {
  it("is the middle of its own jellies", () => {
    const world = wideWorld();
    world.addJelly("mine");

    const cell = world.cellKeyOf("mine");

    expect(world.snapshot(1, cell).bodies.some((body) => body.owner === 1)).toBe(true);
  });

  it("is the middle of the world for a client with nothing placed", () => {
    const world = wideWorld();

    expect(world.cellKeyOf("watching")).toBe(middle);
  });
});

describe("one payload per cell", () => {
  it("builds a single payload for everyone standing together", () => {
    const world = wideWorld();
    world.addJelly("a");

    expect(world.snapshotsByCell([middle, middle, middle]).size).toBe(1);
  });

  it("builds one for each cell that has somebody in it", () => {
    const world = wideWorld();
    world.addJelly("a");

    const payloads = world.snapshotsByCell([middle, faraway]);

    expect(payloads.size).toBe(2);
    expect(payloads.get(middle)!.bodies).toHaveLength(1);
    expect(payloads.get(faraway)!.bodies).toHaveLength(0);
  });

  it("gives every payload of one tick the same sequence number", () => {
    const world = wideWorld();
    world.addJelly("a");

    const payloads = [...world.snapshotsByCell([middle, faraway]).values()];

    // The viewer refuses a snapshot older than its latest, so a client that
    // crosses into another cell would drop frames if cells counted apart.
    expect(payloads[0].sequence).toBe(payloads[1].sequence);

    const later = [...world.snapshotsByCell([middle]).values()];
    expect(later[0].sequence).toBeGreaterThan(payloads[0].sequence);
  });
});

describe("the default room", () => {
  it("sends each person the room they are standing in and no other", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    for (let i = 0; i < 8; i++) world.addJelly(`client-${i}`);

    const everything = world.snapshot().bodies.length;
    expect(everything).toBe(8);

    // The arena's own starting places are all in the middle room, so that
    // room holds the lot.
    expect(world.snapshot(1, cellKeyOf(0, 0)).bodies).toHaveLength(everything);

    // A room away, the floor is empty: what a world of rooms shows you is
    // the room you are in.
    for (const away of [cellKeyOf(-10, -10), cellKeyOf(10, 10)]) {
      expect(world.snapshot(1, away).bodies).toHaveLength(0);
    }
  });
});
