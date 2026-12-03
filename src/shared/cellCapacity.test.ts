import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import type { SimulationSession } from "../engine/SimulationSession";
import type { JellyGrowth } from "../physics/JellyGrowth";
import { DEMO_JELLY_CENTERS, MAX_DEMO_JELLY_COUNT } from "../physics/createDemoSimulation";
import { cellKeyOf } from "./aoi";
import {
  DEFAULT_CELL_CAPACITY, DEFAULT_WORLD_BOUNDS, createWorldBounds,
} from "../physics/WorldBounds";

/**
 * Where the room puts each jelly it is asked for, by cell.
 *
 * The eight starting places sit in four cells, three or two to a cell, so a
 * cap below three turns clients away while the world is nowhere near full.
 */
const landings = DEMO_JELLY_CENTERS.map((centre) => cellKeyOf(centre.x, centre.z));

function room(cellCapacity: number): SharedWorld {
  return new SharedWorld({ bounds: createWorldBounds(400, { cellCapacity }) });
}

/** Adds jellies one client at a time until the room refuses one. */
function fill(world: SharedWorld): number {
  let added = 0;
  for (let i = 0; i < MAX_DEMO_JELLY_COUNT; i++) {
    if (world.addJelly(`client-${i}`) === null) break;
    added++;
  }
  return added;
}

describe("how many jellies one place may hold", () => {
  it("knows the starting places are spread over several cells", () => {
    // What the cases below rest on, stated rather than assumed.
    expect(new Set(landings).size).toBe(4);
    expect(landings.filter((key) => key === landings[0]).length).toBe(3);
  });

  it("turns a client away once the place it would land in is full", () => {
    const world = room(2);

    // Six fit: two in each of the first two cells, and the two cells behind.
    expect(fill(world)).toBe(6);
    expect(world.addJelly("one-too-many")).toBeNull();
  });

  it("counts each cell on its own rather than the world", () => {
    const world = room(1);

    // The first two land in different cells, so one each is fine. The third
    // would be a second in the first cell.
    expect(world.addJelly("first")).not.toBeNull();
    expect(world.addJelly("second")).not.toBeNull();
    expect(landings[0]).not.toBe(landings[1]);
    expect(landings[2]).toBe(landings[0]);
    expect(world.addJelly("third")).toBeNull();
  });

  it("lets the room's own cap still have the last word", () => {
    const world = room(MAX_DEMO_JELLY_COUNT + 10);

    expect(fill(world)).toBe(MAX_DEMO_JELLY_COUNT);
  });
});

describe("a jelly that has grown enough to split", () => {
  it("does not split into a cell that is full", () => {
    const world = room(1);
    world.addJelly("mine");
    const internal = world as unknown as {
      session: SimulationSession;
      growth: JellyGrowth;
    };
    const parent = internal.session.simulation.bodies[0];

    // Grown to twice its size, which is when a jelly divides.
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

    world.advance(0);

    // The child would land beside its parent, in the same cell.
    expect(world.snapshot().bodies).toHaveLength(1);
    expect(world.snapshot().bodies[0].scale).toBeCloseTo(2, 5);
  });

  it("splits when the cell has room for the child", () => {
    const world = room(2);
    world.addJelly("mine");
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

    world.advance(0);

    expect(world.snapshot().bodies).toHaveLength(2);
  });
});

describe("the default room", () => {
  it("is no stricter than it was", () => {
    // Its cap is the room's own, so every client that could add a jelly
    // before still can.
    expect(DEFAULT_WORLD_BOUNDS.cellCapacity).toBe(MAX_DEMO_JELLY_COUNT);
    expect(DEFAULT_CELL_CAPACITY).toBe(MAX_DEMO_JELLY_COUNT);

    const world = new SharedWorld({ random: () => 0.5 });

    expect(fill(world)).toBe(MAX_DEMO_JELLY_COUNT);
  });
});
