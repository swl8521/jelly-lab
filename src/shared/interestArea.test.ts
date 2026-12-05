import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { spherePartition } from "./partition";
import { ROOM_OVERLAP } from "../physics/WorldBounds";
import { HOME_ROOM, above } from "./roundTesting";

/**
 * The whole Moon is wide enough to stand outside what is near the jellies:
 * 1,478 rooms, and a room sends the one you are in and a hand's width past
 * its boundary.
 */
function wideWorld(): SharedWorld {
  return new SharedWorld({ random: spread() });
}

/** Scatters morsels the same way every run, rather than piling them up. */
function spread(): () => number {
  let seed = 7;
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

/** Everyone's jelly starts in the home room, which is where they are placed. */
const middle = HOME_ROOM;
/** A room on the other side of the Moon. */
const faraway = spherePartition().keyOf(above(0, 150, 0));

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
    // Two rooms on opposite sides of the Moon have floors; a client in one
    // is sent its own.
    world.setWatchedCells([middle, faraway]);
    world.advance(1 / 60);

    const near = world.snapshot(1, middle).pieces;
    const all = world.snapshot().pieces;

    expect(near.length).toBeGreaterThan(0);
    expect(all.length).toBeGreaterThan(near.length);

    const rooms = spherePartition();
    for (const piece of near) {
      expect(rooms.distanceTo(middle, piece), `${piece.id}`)
        .toBeLessThanOrEqual(ROOM_OVERLAP);
    }
  });
});

describe("what one person is sent", () => {
  it("does not grow with a crowd that is somewhere else", () => {
    const world = wideWorld();
    world.addJelly("first");

    world.setWatchedCells([middle, faraway]);
    world.advance(1 / 60);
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

  it("is the home room for a client with nothing placed", () => {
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

    // Newcomers are spread about three units apart from the middle of the
    // home room, so eight of them are all in it: the room is sixteen wide,
    // and the middle is the middle on purpose.
    expect(world.snapshot(1, middle).bodies).toHaveLength(everything);

    // A good way off, the floor is empty: what a world of rooms shows you
    // is the room you are in.
    for (const away of [spherePartition().keyOf(above(0, 40, 0)), faraway]) {
      expect(world.snapshot(1, away).bodies).toHaveLength(0);
    }
  });
});
