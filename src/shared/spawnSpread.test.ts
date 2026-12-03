import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import {
  createWorldBounds, DEFAULT_WORLD_BOUNDS, DEFAULT_WORLD_HALF_EXTENT,
} from "../physics/WorldBounds";

/** Where each jelly is standing, on the floor plane. */
function placesIn(world: SharedWorld): { x: number; z: number }[] {
  return world.snapshot().bodies.map((body) => {
    let x = 0;
    let z = 0;
    for (let i = 0; i < body.positions.length; i += 3) {
      x += body.positions[i];
      z += body.positions[i + 2];
    }
    const points = body.positions.length / 3;
    return { x: x / points, z: z / points };
  });
}

/** How far each jelly is from whichever other jelly is closest to it. */
function nearestNeighbours(world: SharedWorld): number[] {
  const places = placesIn(world);

  return places.map((place, i) => Math.min(...places
    .filter((_, other) => other !== i)
    .map((other) => Math.hypot(other.x - place.x, other.z - place.z))));
}

function fill(world: SharedWorld, limit = 64): number {
  let added = 0;
  while (added < limit && world.addJelly(`client-${added}`) !== null) added++;
  return added;
}

describe("how close together a room puts people", () => {
  it("gives each arrival room to itself while the world has room", () => {
    const world = new SharedWorld({ bounds: createWorldBounds(40, { roomCapacity: 16 }) });

    expect(fill(world)).toBe(16);

    // What a step costs is how many jellies are awake, and a jelly shoved by
    // its neighbour wakes it. So a room with space does not pack people in:
    // only the arena's own eight starting places are close together.
    const crowded = nearestNeighbours(world).filter((distance) => distance < 2.5);

    expect(crowded.length).toBeLessThanOrEqual(8);
  });

  it("scatters more food on a wider floor, not the same six", () => {
    const room = new SharedWorld();
    const arena = new SharedWorld({ bounds: createWorldBounds(DEFAULT_WORLD_HALF_EXTENT) });

    const roomFloor = (room.bounds.halfExtent - 2) ** 2;
    const arenaFloor = (arena.bounds.halfExtent - 2) ** 2;
    const perFloor = (world: SharedWorld, floor: number) =>
      world.snapshot().pieces.length / floor;

    // Spreading people out would otherwise make growing slower by stealth:
    // the same six morsels over a floor four times the size is four times
    // the walk between them.
    expect(room.snapshot().pieces.length).toBeGreaterThan(arena.snapshot().pieces.length);
    expect(perFloor(room, roomFloor)).toBeCloseTo(perFloor(arena, arenaFloor), 2);
  });

  it("still takes people in when nowhere roomy is left", () => {
    // The lab's arena has no floor for sixteen at arm's length, so this is
    // the case where the preference has to give way rather than refuse.
    const world = new SharedWorld({
      bounds: createWorldBounds(DEFAULT_WORLD_HALF_EXTENT, { roomCapacity: 16 }),
    });

    expect(fill(world)).toBe(16);
    expect(nearestNeighbours(world).filter((distance) => distance < 2.5).length)
      .toBeGreaterThan(8);
  });

  it("fills the room it actually runs, and does it with room to spare", () => {
    const world = new SharedWorld();

    expect(fill(world)).toBe(DEFAULT_WORLD_BOUNDS.roomCapacity);
    // The arena's own eight are close together by design; nothing past them
    // has to be, now that a room is wide enough to spread out in.
    expect(nearestNeighbours(world).filter((distance) => distance < 2.5).length)
      .toBeLessThanOrEqual(8);
  });

  it("starts the first jellies where the arena always did", () => {
    const world = new SharedWorld({ bounds: createWorldBounds(40) });

    world.addJelly("first");
    world.addJelly("second");

    // The arena's own places are closer together than the room would choose
    // for itself, and they are kept even in a world with room to spare: a
    // room of a few jellies looks exactly as it always has.
    const [first, second] = world.snapshot().bodies;

    expect(first.positions[0]).toBeCloseTo(1.5, 5);
    expect(second.positions[0]).toBeCloseTo(-0.9, 5);
    expect(nearestNeighbours(world)[0]).toBeLessThan(2.5);
  });
});
