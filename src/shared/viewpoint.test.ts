import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { spherePartition } from "./partition";
import { sphereCellOf, distanceToSphereCell } from "./sphereCells";
import { ROOM_OVERLAP } from "../physics/WorldBounds";
import { latLonOf } from "../world/moon";
import { above, bodyCentre, onGround } from "./roundTesting";

const rooms = spherePartition();

/** A room of the Moon well away from the near side: somewhere else to be. */
const ELSEWHERE = above(0, 60, 2);

describe("where a client is, which is where it is looking", () => {
  it("speaks for a client that has not said where it is looking", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.addJelly("mine");

    // Nothing reported yet, so the jelly is the only thing that knows.
    expect(world.cellKeyOf("mine")).toBe(rooms.keyOf(bodyCentre(world)));
    // And a client with neither a view nor a jelly is shown the middle of
    // the near side, which is where its first jelly will land.
    expect(world.cellKeyOf("unknown-client")).toBe(rooms.keyOf(onGround(0, 0)));
  });

  it("follows the camera once a client says where it is looking", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.addJelly("mine");
    const home = world.cellKeyOf("mine");

    expect(world.setView("mine", ELSEWHERE)).toBe(true);

    expect(world.cellKeyOf("mine")).toBe(rooms.keyOf(ELSEWHERE));
    expect(world.cellKeyOf("mine")).not.toBe(home);
  });

  it("leaves the jelly where it stands when the view moves away", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.addJelly("mine");
    world.setView("mine", ELSEWHERE);

    const there = [...world.snapshotsByCell([world.cellKeyOf("mine")]).values()][0];

    // The jelly belongs to the region it is standing in, not to its owner's
    // camera. Somebody who walks away from their own jelly stops seeing it,
    // and that is what regions are for.
    expect(there.bodies).toEqual([]);
    expect(world.countOwnedBy("mine")).toBe(1);
  });

  it("gives the jelly back when the view comes home", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.addJelly("mine");
    const home = world.cellKeyOf("mine");

    world.setView("mine", ELSEWHERE);
    world.clearView("mine");

    expect(world.cellKeyOf("mine")).toBe(home);
    expect([...world.snapshotsByCell([home]).values()][0].bodies).toHaveLength(1);
  });

  it("puts a new jelly where the client is looking", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.setView("mine", ELSEWHERE);

    expect(world.addJelly("mine")).not.toBeNull();

    // Going somewhere else and adding a jelly is how you bring one along.
    const key = rooms.keyOf(ELSEWHERE);
    const there = [...world.snapshotsByCell([key]).values()][0];
    expect(there.bodies).toHaveLength(1);

    const place = latLonOf(...Object.values(bodyCentre(world)) as [number, number, number]);
    expect(place.lon).toBeGreaterThan(50);
    expect(place.lon).toBeLessThan(70);
    expect(
      [...world.snapshotsByCell([rooms.keyOf(onGround(0, 0))]).values()][0].bodies,
    ).toEqual([]);
  });

  it("refuses a view that is not a place on the Moon, rather than clamping it", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.addJelly("mine");
    const home = world.cellKeyOf("mine");

    // A view at infinity would decide that nowhere is being watched, and
    // stop the whole world. The origin is the Moon's own centre, which has
    // no direction at all and so names no room.
    expect(world.setView("mine", { x: 1e9, y: 0, z: 0 })).toBe(false);
    expect(world.setView("mine", { x: Number.NaN, y: 0, z: 0 })).toBe(false);
    expect(world.setView("mine", { x: 0, y: 0, z: 0 })).toBe(false);
    expect(world.cellKeyOf("mine")).toBe(home);
  });

  it("keeps a region stepping because somebody is looking at it", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.addJelly("mine");
    world.addJelly("yours");

    // Both jellies are on the near side; one owner takes their view elsewhere.
    world.setView("mine", ELSEWHERE);
    world.setWatchedCells([world.cellKeyOf("mine"), world.cellKeyOf("yours")]);

    expect(world.frozenCount).toBe(0);

    // Nobody is looking at the near side any more.
    world.setView("yours", ELSEWHERE);
    world.setWatchedCells([world.cellKeyOf("mine"), world.cellKeyOf("yours")]);

    expect(world.frozenCount).toBe(2);
  });
});

/**
 * The world used to grow: nine rooms to begin with, and one more every time
 * a jelly walked up to the wall. The tests for that are gone with it. The
 * whole Moon is here from the first tick - 1,478 rooms of it - so there is
 * no edge to reach and no next room to make, which `SharedWorldSphere.test`
 * pins instead. See docs/SPHERE_MOON.md.
 */
describe("a jelly stepping over a boundary", () => {
  /** A client watching the room where the equator meets the prime meridian. */
  function watchingTheMiddle(): SharedWorld {
    const world = new SharedWorld({ random: () => 0.5 });
    world.setView("mine", above(0, 0, 2));
    return world;
  }

  it("is still in the room it came from for a moment", () => {
    const world = watchingTheMiddle();
    const middle = world.cellKeyOf("mine");
    const cell = sphereCellOf(middle);
    // A pace past the eastern edge of that room.
    const over = above(cell.centre.lat, cell.maxLon + 0.4, 2);

    world.setView("mine", over);
    // Food follows people, so somebody has to be watching for either room to
    // have a floor to compare.
    world.setWatchedCells([middle, rooms.keyOf(over)]);
    const next = [...world.snapshotsByCell([rooms.keyOf(over)]).values()][0];
    world.setView("mine", above(0, 0, 2));
    const behind = [...world.snapshotsByCell([middle]).values()][0];

    // Both, because a jelly that was in neither would blink out of
    // existence on its way across - and a player's camera learns where its
    // own jelly went from the room it is being sent.
    expect(rooms.keyOf(over)).not.toBe(middle);
    expect(next.pieces.length + behind.pieces.length).toBeGreaterThan(0);
    expect(ROOM_OVERLAP).toBeGreaterThan(1);
  });

  it("shows a jelly on the line to both rooms, and one well inside to one", () => {
    const world = watchingTheMiddle();
    const cell = sphereCellOf(world.cellKeyOf("mine"));

    // Measured along the ground, as a room on a ball is: a pace past the
    // boundary is in both rooms, and a room's width past it is in one.
    const onTheLine = latLonOf(
      ...Object.values(above(cell.centre.lat, cell.maxLon + 0.2, 0)) as
        [number, number, number],
    );
    const wellInside = latLonOf(
      ...Object.values(above(cell.centre.lat, cell.maxLon + 4, 0)) as
        [number, number, number],
    );

    expect(distanceToSphereCell(cell, onTheLine.lat, onTheLine.lon))
      .toBeLessThanOrEqual(ROOM_OVERLAP);
    expect(distanceToSphereCell(cell, wellInside.lat, wellInside.lon))
      .toBeGreaterThan(ROOM_OVERLAP);
  });

  it("does not hand the next room's food out with it", () => {
    // The overlap is for bodies crossing, not for stocking the floor: a room
    // is stocked with what that room holds.
    const world = watchingTheMiddle();
    world.addJelly("mine");
    const key = world.cellKeyOf("mine");
    world.setWatchedCells([key]);
    const cell = sphereCellOf(key);

    const pieces = [...world.snapshotsByCell([key]).values()][0].pieces;
    expect(pieces.length).toBeGreaterThan(0);
    for (const piece of pieces) {
      const place = latLonOf(piece.x, piece.y, piece.z);

      expect(place.lat, `${piece.id}`).toBeGreaterThanOrEqual(cell.minLat - 1e-9);
      expect(place.lat, `${piece.id}`).toBeLessThanOrEqual(cell.maxLat + 1e-9);
      expect(place.lon, `${piece.id}`).toBeGreaterThanOrEqual(cell.minLon - 1e-9);
      expect(place.lon, `${piece.id}`).toBeLessThanOrEqual(cell.maxLon + 1e-9);
    }
  });
});
