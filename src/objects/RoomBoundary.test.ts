import { describe, expect, it } from "vitest";
import { BREATH_SECONDS, RoomBoundary, breath, roomEdgeStrips } from "./RoomBoundary";
import * as THREE from "three";
import { AOI_CELL_SIZE, cellKeyOf, cellOf } from "../shared/aoi";

/** The square of floor a strip covers. */
const corners = (strip: { x: number; z: number; width: number; depth: number }) => ({
  minX: strip.x - strip.width / 2,
  maxX: strip.x + strip.width / 2,
  minZ: strip.z - strip.depth / 2,
  maxZ: strip.z + strip.depth / 2,
});

/** How much floor two strips both cover. */
type Square = ReturnType<typeof corners>;
const overlap = (a: Square, b: Square) =>
  Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX))
  * Math.max(0, Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ));

describe("the boundary of the room a viewer is in", () => {
  it("is four sides, and only this room's", () => {
    // Not a grid across the world: the rooms in it are made as people
    // arrive, so a grid would draw rooms nobody has been to.
    expect(roomEdgeStrips({ x: 0, z: 0 })).toHaveLength(4);
  });

  it("stands on the boundary of the room the point is in", () => {
    const room = cellOf(cellKeyOf(0, 0));

    const sides = roomEdgeStrips({ x: 1, z: -2 });

    expect(sides.map((side) => side.z).sort((a, b) => a - b))
      .toEqual([room.minZ, 0, 0, room.maxZ]);
    expect(sides.map((side) => side.x).sort((a, b) => a - b))
      .toEqual([room.minX, 0, 0, room.maxX]);
  });

  it("is a thin line, not a band of floor", () => {
    for (const side of roomEdgeStrips({ x: 0, z: 0 })) {
      expect(Math.min(side.width, side.depth)).toBeLessThan(0.2);
    }
  });

  it("meets at the corners without drawing any of them twice", () => {
    // The line is see-through, so a corner drawn twice is twice as solid:
    // the four corners stood out as bright blocks when every side ran the
    // long way.
    const sides = roomEdgeStrips({ x: 0, z: 0 }).map(corners);

    for (let i = 0; i < sides.length; i++) {
      for (let j = i + 1; j < sides.length; j++) {
        expect(overlap(sides[i], sides[j])).toBe(0);
      }
    }
  });

  it("leaves no gap at a corner either", () => {
    const [, far, left] = roomEdgeStrips({ x: 0, z: 0 }).map(corners);

    // The side that stops short ends exactly where the one that runs the
    // long way begins.
    expect(left.maxZ).toBeCloseTo(far.minZ, 9);
  });

  it("moves to the next room along", () => {
    const here = roomEdgeStrips({ x: 0, z: 0 });
    const next = roomEdgeStrips({ x: AOI_CELL_SIZE, z: 0 });

    expect(next.map((side) => side.x)).not.toEqual(here.map((side) => side.x));
    for (const side of next) expect(side.x).toBeGreaterThan(0);
  });

  it("draws nothing for a room size that is not a size", () => {
    expect(roomEdgeStrips({ x: 0, z: 0 }, 0)).toEqual([]);
    expect(roomEdgeStrips({ x: 0, z: 0 }, Number.NaN)).toEqual([]);
  });

  it("puts a viewer with nowhere to be in the middle room", () => {
    expect(roomEdgeStrips({ x: Number.NaN, z: 0 }))
      .toEqual(roomEdgeStrips({ x: 0, z: 0 }));
  });
});

describe("the breath", () => {
  it("is faintest at the bottom and strongest at the top", () => {
    expect(breath(0)).toBeCloseTo(0, 9);
    expect(breath(BREATH_SECONDS / 2)).toBeCloseTo(1, 9);
  });

  it("fades the whole way rather than sitting at either end", () => {
    // The heartbeat this replaced spent over 80% of its cycle quiet and
    // the rest knocking. A breath is moving nearly all the time, which is
    // what makes it read as breathing rather than as switching.
    let still = 0;
    const steps = 400;
    for (let i = 0; i < steps; i++) {
      const now = breath((i / steps) * BREATH_SECONDS);
      if (now < 0.05 || now > 0.95) still++;
    }

    expect(still / steps).toBeLessThan(0.35);
  });

  it("has no corner in it anywhere, the join between cycles included", () => {
    // Anything with a corner the eye catches as a flicker. The test is that
    // the rate of change never jumps: it is smooth where one cycle meets
    // the next as well as in the middle.
    const step = BREATH_SECONDS / 2000;
    let last = (breath(step) - breath(0)) / step;

    for (let at = step; at < BREATH_SECONDS * 2; at += step) {
      const rate = (breath(at + step) - breath(at)) / step;
      expect(Math.abs(rate - last)).toBeLessThan(0.05);
      last = rate;
    }
  });

  it("repeats every cycle", () => {
    for (const at of [0.3, 1.4, 3.2]) {
      expect(breath(at + BREATH_SECONDS * 3)).toBeCloseTo(breath(at), 6);
    }
  });

  it("stays between nothing and all of it", () => {
    for (let at = 0; at < BREATH_SECONDS * 2; at += 0.01) {
      expect(breath(at)).toBeGreaterThanOrEqual(0);
      expect(breath(at)).toBeLessThanOrEqual(1);
    }
  });

  it("is still for a time that is not a time", () => {
    expect(breath(Number.NaN)).toBe(0);
  });
});

describe("the painted boundary", () => {
  it("lies flat on the floor, not standing up like the wall it replaced", () => {
    const boundary = new RoomBoundary();

    boundary.draw({ x: 0, z: 0 });

    expect(boundary.group.children).toHaveLength(4);
    for (const line of boundary.group.children) {
      expect(line.rotation.x).toBeCloseTo(-Math.PI / 2, 6);
      expect(line.position.y).toBeGreaterThan(0);
      expect(line.position.y).toBeLessThan(0.2);
    }

    boundary.dispose();
  });

  it("strengthens and fades as it breathes", () => {
    const boundary = new RoomBoundary();
    boundary.draw({ x: 0, z: 0 });
    const material = (boundary.group.children[0] as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;

    boundary.pulse(BREATH_SECONDS / 2);
    const strongest = material.opacity;
    boundary.pulse(0);

    expect(strongest).toBeGreaterThan(material.opacity);
    // Never away altogether: the boundary is still there between breaths.
    expect(material.opacity).toBeGreaterThan(0);

    boundary.dispose();
  });

  it("does not rebuild while the viewer stays in one room", () => {
    const boundary = new RoomBoundary();

    boundary.draw({ x: 0, z: 0 });
    const was = boundary.group.children[0];
    boundary.draw({ x: 1, z: 1 });

    expect(boundary.group.children[0]).toBe(was);

    boundary.dispose();
  });
});
