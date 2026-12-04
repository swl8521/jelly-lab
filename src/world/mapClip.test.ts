import { describe, expect, it } from "vitest";
import { boxAround, boxHolds, clipCoast } from "./mapClip";
import { AOI_CELL_SIZE } from "../shared/aoi";

const BOX = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };

describe("the square of floor to draw", () => {
  it("is the room a point is in, and the eight around it", () => {
    const box = boxAround({ x: 1, z: 1 });

    expect(box.maxX - box.minX).toBe(AOI_CELL_SIZE * 3);
    expect(box.maxZ - box.minZ).toBe(AOI_CELL_SIZE * 3);
    expect(boxHolds(box, 1, 1)).toBe(true);
  });

  it("is one room alone when asked for no spread", () => {
    const box = boxAround({ x: 1, z: 1 }, 0);

    expect(box.maxX - box.minX).toBe(AOI_CELL_SIZE);
  });

  it("does not move while a point stays in one room", () => {
    // Rooms are centred on the origin rather than cornered there, so room
    // 0:0 runs from -8 to 8 and the far side of it is still this room.
    expect(boxAround({ x: AOI_CELL_SIZE / 2 - 1, z: 1 })).toEqual(boxAround({ x: 1, z: 1 }));
  });

  it("moves when a point crosses into the next room", () => {
    expect(boxAround({ x: AOI_CELL_SIZE / 2 + 1, z: 1 }))
      .not.toEqual(boxAround({ x: 1, z: 1 }));
  });

  it("counts a point on the edge as in", () => {
    expect(boxHolds(BOX, 0, 10)).toBe(true);
    expect(boxHolds(BOX, -0.001, 5)).toBe(false);
  });
});

describe("a path cut down to the box", () => {
  it("keeps a path that is already inside, whole", () => {
    expect(clipCoast([1, 1, 9, 9], BOX)).toEqual([1, 1, 9, 9]);
  });

  it("drops a path that misses the box", () => {
    expect(clipCoast([20, 20, 30, 30], BOX)).toEqual([]);
    expect(clipCoast([-5, 5, -1, 5], BOX)).toEqual([]);
  });

  it("cuts a path at the side it leaves by", () => {
    expect(clipCoast([5, 5, 15, 5], BOX)).toEqual([5, 5, 10, 5]);
  });

  it("cuts both ends of a path that crosses right over", () => {
    expect(clipCoast([-5, 5, 15, 5], BOX)).toEqual([0, 5, 10, 5]);
  });

  it("keeps the middle of a path whose ends are both outside, in two places", () => {
    // Out at the top, back in, out at the bottom: one step of it is in.
    const kept = clipCoast([5, -5, 5, 5, 5, 15], BOX);

    expect(kept).toEqual([5, 0, 5, 5, 5, 5, 5, 10]);
  });

  it("draws nothing for a path that only grazes a corner", () => {
    // Clipping leaves a single point, and a line from a point to itself is
    // not a line. This showed up as a filed step disagreeing with an unfiled
    // one, back when there were roads to file.
    expect(clipCoast([10, -5, 15, 0], BOX)).toEqual([]);
  });

  it("leaves a path open rather than closing it along the box", () => {
    // A ring cut by the box must not gain the box's own sides: the side of
    // a box is not a crater rim.
    const ring = [0, 0, 20, 0, 20, 20, 0, 20, 0, 0];
    const kept = clipCoast(ring, BOX);

    for (let i = 0; i < kept.length; i += 2) {
      expect(boxHolds(BOX, kept[i], kept[i + 1])).toBe(true);
    }
    // Along z = 0 and along x = 0, and nothing joining them.
    expect(kept.length).toBe(8);
  });
});
