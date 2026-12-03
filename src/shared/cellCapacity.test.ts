import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import type { SimulationSession } from "../engine/SimulationSession";
import type { JellyGrowth } from "../physics/JellyGrowth";
import { cellKeyOf } from "./aoi";
import {
  DEFAULT_CELL_CAPACITY, DEFAULT_ROOM_CAPACITY, DEFAULT_WORLD_BOUNDS, createWorldBounds,
} from "../physics/WorldBounds";

/** How many jellies ended up in each cell. */
function byCell(world: SharedWorld): Map<string, number> {
  const counted = new Map<string, number>();

  for (const body of world.snapshot().bodies) {
    let x = 0;
    let z = 0;
    for (let i = 0; i < body.positions.length; i += 3) {
      x += body.positions[i];
      z += body.positions[i + 2];
    }
    const points = body.positions.length / 3;
    const key = cellKeyOf(x / points, z / points);
    counted.set(key, (counted.get(key) ?? 0) + 1);
  }

  return counted;
}

/** Adds jellies, one client each, until the room refuses one. */
function fill(world: SharedWorld, limit = 200): number {
  let added = 0;
  while (added < limit && world.addJelly(`client-${added}`) !== null) added++;
  return added;
}

describe("how many jellies one place may hold", () => {
  it("puts the ones that do not fit in a cell somewhere else", () => {
    const world = new SharedWorld({
      bounds: createWorldBounds(40, { cellCapacity: 2, roomCapacity: 12 }),
    });

    expect(fill(world)).toBe(12);

    // The cap is about crowding, not about turning people away: a world with
    // room elsewhere puts them elsewhere.
    for (const held of byCell(world).values()) expect(held).toBeLessThanOrEqual(2);
    expect(byCell(world).size).toBeGreaterThan(1);
  });

  it("turns a client away when the world itself has nowhere left", () => {
    // A world barely wider than a jelly, so the ring of places runs out.
    const world = new SharedWorld({
      bounds: createWorldBounds(1.4, { cellCapacity: 1 }),
    });

    expect(world.addJelly("first")).not.toBeNull();
    expect(world.addJelly("second")).toBeNull();
  });

  it("stops at the room's own capacity however widely it spreads", () => {
    const world = new SharedWorld({
      bounds: createWorldBounds(200, { cellCapacity: 1, roomCapacity: 5 }),
    });

    expect(fill(world)).toBe(5);
    expect(world.addJelly("one-too-many")).toBeNull();
  });
});

describe("a jelly that has grown enough to split", () => {
  /** Grown to twice its size, which is when a jelly divides. */
  function makeFull(world: SharedWorld): void {
    const internal = world as unknown as {
      session: SimulationSession;
      growth: JellyGrowth;
    };
    const parent = internal.session.simulation.bodies[0];
    const points = parent.lattice.getParticles();
    const centre = points[0].position.clone().multiplyScalar(0);
    for (const point of points) centre.add(point.position);
    centre.multiplyScalar(1 / points.length);
    const factor = 2 / internal.growth.scaleOf(parent.bodyId);
    for (const point of points) {
      point.position.sub(centre).multiplyScalar(factor).add(centre);
      point.previousPosition.copy(point.position);
      point.predictedPosition.copy(point.position);
    }
    internal.growth.rebase(parent.bodyId, 2);
  }

  it("does not split into a cell that is full", () => {
    const world = new SharedWorld({ bounds: createWorldBounds(400, { cellCapacity: 1 }) });
    world.addJelly("mine");
    makeFull(world);

    world.advance(0);

    // A child lands beside its parent, so it has nowhere else to go: unlike
    // adding a jelly, dividing cannot be moved to the next cell along.
    expect(world.snapshot().bodies).toHaveLength(1);
    expect(world.snapshot().bodies[0].scale).toBeCloseTo(2, 5);
  });

  it("splits when the cell has room for the child", () => {
    const world = new SharedWorld({ bounds: createWorldBounds(400, { cellCapacity: 2 }) });
    world.addJelly("mine");
    makeFull(world);

    world.advance(0);

    expect(world.snapshot().bodies).toHaveLength(2);
  });
});

describe("the default room", () => {
  it("holds more than the eight it used to, and says where the limit comes from", () => {
    expect(DEFAULT_WORLD_BOUNDS.roomCapacity).toBe(DEFAULT_ROOM_CAPACITY);
    expect(DEFAULT_WORLD_BOUNDS.cellCapacity).toBe(DEFAULT_CELL_CAPACITY);
    // Both are what measurement allows rather than what the old slots did,
    // with a third of the step budget kept in hand.
    expect(DEFAULT_ROOM_CAPACITY).toBe(16);
    expect(DEFAULT_CELL_CAPACITY).toBe(16);

    const world = new SharedWorld({ random: () => 0.5 });

    expect(fill(world)).toBe(DEFAULT_ROOM_CAPACITY);
  });

  it("still starts its first jellies where it always did", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.addJelly("first");
    world.addJelly("second");

    const [first, second] = world.snapshot().bodies;

    // The arena's own starting places, so a room of a few jellies looks
    // exactly as it did before the limit was lifted.
    expect(first.positions[0]).toBeCloseTo(1.5, 5);
    expect(second.positions[0]).toBeCloseTo(-0.9, 5);
  });
});
