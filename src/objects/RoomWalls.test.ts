import { describe, expect, it } from "vitest";
import { roomWallBoxes } from "./RoomWalls";
import { AOI_CELL_SIZE, cellKeyOf, cellOf } from "../shared/aoi";

describe("the walls of the room a viewer is in", () => {
  it("is four sides, and only this room's", () => {
    // Not a grid across the world: the rooms in it are made as people
    // arrive, so a grid would draw rooms nobody has been to.
    expect(roomWallBoxes({ x: 0, z: 0 })).toHaveLength(4);
  });

  it("stands on the boundary of the room the point is in", () => {
    const room = cellOf(cellKeyOf(0, 0));

    const sides = roomWallBoxes({ x: 1, z: -2 });

    expect(sides.map((side) => side.z).sort((a, b) => a - b))
      .toEqual([room.minZ, 0, 0, room.maxZ]);
    expect(sides.map((side) => side.x).sort((a, b) => a - b))
      .toEqual([room.minX, 0, 0, room.maxX]);
  });

  it("reaches the corners, so the room has no gap to slip through", () => {
    for (const side of roomWallBoxes({ x: 0, z: 0 })) {
      expect(Math.max(side.width, side.depth)).toBeGreaterThan(AOI_CELL_SIZE);
      expect(Math.min(side.width, side.depth)).toBeLessThan(1);
    }
  });

  it("moves to the next room along", () => {
    const here = roomWallBoxes({ x: 0, z: 0 });
    const next = roomWallBoxes({ x: AOI_CELL_SIZE, z: 0 });

    expect(next.map((side) => side.x)).not.toEqual(here.map((side) => side.x));
    for (const side of next) expect(side.x).toBeGreaterThan(0);
  });

  it("draws nothing for a room size that is not a size", () => {
    expect(roomWallBoxes({ x: 0, z: 0 }, 0)).toEqual([]);
    expect(roomWallBoxes({ x: 0, z: 0 }, Number.NaN)).toEqual([]);
  });

  it("puts a viewer with nowhere to be in the middle room", () => {
    expect(roomWallBoxes({ x: Number.NaN, z: 0 }))
      .toEqual(roomWallBoxes({ x: 0, z: 0 }));
  });
});
