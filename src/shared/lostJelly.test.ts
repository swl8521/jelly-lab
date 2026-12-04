import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { AOI_CELL_SIZE, cellKeyOf, cellOf, isWithinInterest } from "./aoi";
import { DEFAULT_SHARED_ROOM_BOUNDS, ROOM_BODY_OVERLAP } from "../physics/WorldBounds";

describe("asking the room where my own jelly is", () => {
  it("says nothing for a client with no jelly", () => {
    const world = new SharedWorld();

    expect(world.whereIsJelly("mine")).toBeNull();
  });

  it("gives the middle of the jelly this client is moving", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.setView("mine", { x: 0, z: 0 });
    world.addJelly("mine");

    const place = world.whereIsJelly("mine");
    const places = world.snapshot().bodies[0].positions;

    // The middle of the body, not its first corner.
    let x = 0;
    let z = 0;
    for (let at = 0; at < places.length; at += 3) {
      x += places[at] / (places.length / 3);
      z += places[at + 2] / (places.length / 3);
    }

    expect(place).not.toBeNull();
    expect(place!.x).toBeCloseTo(x, 4);
    expect(place!.z).toBeCloseTo(z, 4);
  });

  it("follows the jelly as it is thrown, which is the point of asking", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.setView("mine", { x: 0, z: 0 });
    world.addJelly("mine");
    const was = world.whereIsJelly("mine")!;

    // A fling: a hand that moves fast and lets go, which has no speed cap
    // the way a shove does.
    world.beginGrab("mine", { x: was.x, y: 0.5, z: was.z });
    for (let step = 1; step <= 12; step++) {
      world.moveGrab("mine", { x: was.x + step, y: 0.6, z: was.z });
      world.advance(1 / 60);
    }
    world.endGrab("mine");
    for (let step = 0; step < 30; step++) world.advance(1 / 60);

    const now = world.whereIsJelly("mine")!;
    expect(now.x).toBeGreaterThan(was.x + 4);
  });

  it("is forgotten with the client the room gave up on", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.setView("mine", { x: 0, z: 0 });
    world.addJelly("mine");

    world.forget("mine");

    expect(world.whereIsJelly("mine")).toBeNull();
  });
});

describe("how far past a boundary a room still shows a jelly", () => {
  it("is wide enough for a thrown jelly, not just a walking one", () => {
    // Three was reasoned from a walking jelly and a quarter-second report.
    // A thrown one crosses that before the next report, lands in a room its
    // owner is not being sent, and vanishes.
    expect(ROOM_BODY_OVERLAP).toBeGreaterThanOrEqual(8);
    expect(DEFAULT_SHARED_ROOM_BOUNDS.bodyRadius).toBe(ROOM_BODY_OVERLAP);

    const middle = cellOf(cellKeyOf(0, 0));
    const thrown = { x: middle.maxX + 7, z: 0 };

    expect(isWithinInterest(middle, thrown.x, thrown.z, ROOM_BODY_OVERLAP)).toBe(true);
    // Still not the whole next room: that would be two rooms' cost.
    expect(isWithinInterest(middle, middle.maxX + AOI_CELL_SIZE, 0, ROOM_BODY_OVERLAP))
      .toBe(false);
  });

  it("reaches further than the room's floor does", () => {
    // The floor is the room's own: handing out the next room's morsels is
    // two rooms' floor in one payload. A body is the exception.
    expect(DEFAULT_SHARED_ROOM_BOUNDS.bodyRadius)
      .toBeGreaterThan(DEFAULT_SHARED_ROOM_BOUNDS.interestRadius);
  });

  it("sends a thrown jelly to the room it came from, floor and all", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    const here = cellKeyOf(0, 0);
    world.setView("mine", { x: 0, z: 0 });
    world.setWatchedCells([here]);
    const middle = cellOf(here);

    const sent = [...world.snapshotsByCell([here]).values()][0];

    // Every morsel in this payload is this room's.
    for (const piece of sent.pieces) {
      expect(piece.x).toBeGreaterThanOrEqual(middle.minX);
      expect(piece.x).toBeLessThanOrEqual(middle.maxX);
    }
    expect(sent.pieces.length).toBeGreaterThan(0);
  });
});
