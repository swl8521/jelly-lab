import { describe, expect, it } from "vitest";
import { SPEED_STEPS, SharedWorld, VISITED_LIMIT } from "./SharedWorld";
import { MAX_JELLY_SCALE } from "../physics/JellyGrowth";
import { spherePartition } from "./partition";
import { columnCount } from "./sphereCells";
import { above } from "./roundTesting";

/**
 * The middle of a room this many columns east of the home one.
 *
 * Measured in rooms rather than units: a band's columns are about one room
 * wide each, and what these tests need is "somewhere else", told apart by
 * its own code.
 */
function roomAt(along: number): { x: number; y?: number; z: number } {
  const rooms = spherePartition();
  const [band, column] = rooms.keyOf(above(0, 0, 2)).split(":").map(Number);

  return rooms.centreOf(`${band}:${column + along}`);
}

/** A world whose clock the test winds by hand. */
function clockedWorld(): { world: SharedWorld; tick: (ms: number) => void } {
  let now = 1_700_000_000_000;

  return {
    world: new SharedWorld({ now: () => now }),
    tick: (ms: number) => { now += ms; },
  };
}

describe("the rooms a client has been in", () => {
  it("is empty until somebody looks somewhere", () => {
    expect(new SharedWorld().visited("mine")).toEqual([]);
  });

  it("writes down each room with when it was there, newest last", () => {
    const { world, tick } = clockedWorld();

    world.setView("mine", roomAt(0));
    tick(60_000);
    world.setView("mine", roomAt(1));

    const been = world.visited("mine");
    expect(been).toHaveLength(2);
    for (const room of been) expect(room.code).toMatch(/^[A-Z0-9]{5}$/);
    expect(been[0].code).not.toBe(been[1].code);
    expect(been[1].at - been[0].at).toBe(60_000);
  });

  it("does not write a room down again every frame", () => {
    const { world, tick } = clockedWorld();

    for (let frame = 0; frame < 120; frame++) {
      world.setView("mine", { x: frame * 0.01, z: 0 });
      tick(16);
    }

    // One room, and the stamp is of the last frame: a room you are in is a
    // room you were in a moment ago.
    const been = world.visited("mine");
    expect(been).toHaveLength(1);
    expect(been[0].at).toBe(1_700_000_000_000 + 119 * 16);
  });

  it("moves a room you come back to to the end, rather than listing it twice", () => {
    const world = new SharedWorld();

    world.setView("mine", roomAt(0));
    world.setView("mine", roomAt(1));
    const [first, second] = world.visited("mine");

    world.setView("mine", roomAt(0));

    expect(world.visited("mine").map((room) => room.code))
      .toEqual([second.code, first.code]);
  });

  it("keeps the newest and drops the oldest past the limit", () => {
    const world = new SharedWorld();
    const seen: string[] = [];
    const walkTo = (point: { x: number; z: number }): void => {
      if (!world.setView("mine", point)) return;

      const been = world.visited("mine");
      const last = been[been.length - 1].code;
      if (seen[seen.length - 1] !== last) seen.push(last);
    };

    // The whole Moon is 1,478 rooms, so there is no shortage of distinct
    // ones to walk through: east along a band, then the band below. Each one
    // visited once, or the oldest code would come round again and the list
    // would be holding it legitimately.
    const rooms = spherePartition();
    const [home] = rooms.keyOf(above(0, 0, 2)).split(":").map(Number);

    for (let band = home; band < home + 12 && seen.length <= VISITED_LIMIT; band++) {
      const columns = columnCount(band);

      for (let column = 0; column < columns && seen.length <= VISITED_LIMIT; column++) {
        walkTo(rooms.centreOf(`${band}:${column}`));
      }
    }

    const been = world.visited("mine");
    expect(seen.length).toBeGreaterThan(VISITED_LIMIT);
    expect(been).toHaveLength(VISITED_LIMIT);
    expect(been[been.length - 1].code).toBe(seen[seen.length - 1]);
    expect(been.map((room) => room.code)).not.toContain(seen[0]);
  });

  it("is forgotten with the client the room gave up on", () => {
    const world = new SharedWorld();
    world.setView("mine", roomAt(0));

    world.forget("mine");

    expect(world.visited("mine")).toEqual([]);
  });

  it("stays out of the dials, which are polled twice a second", () => {
    const world = new SharedWorld();
    world.setView("mine", roomAt(0));

    expect(world.wallet("mine")).toEqual({
      speedSteps: SPEED_STEPS, speedUsing: 0, size: 1, sizeLimit: MAX_JELLY_SCALE,
      form: "jelly",
    });
  });
});

describe("a page of the visited list", () => {
  /** A client that has been in this many rooms. */
  function walked(rooms: number): SharedWorld {
    const world = new SharedWorld();
    for (let along = 0; along < rooms; along++) world.setView("mine", roomAt(along));

    return world;
  }

  it("hands out the newest first, so the top of the list is where you just were", () => {
    const world = walked(5);
    const been = world.visited("mine");

    const page = world.visitedPage("mine", 0, 2);

    expect(page.total).toBe(5);
    expect(page.rooms.map((room) => room.code))
      .toEqual([been[4].code, been[3].code]);
  });

  it("carries on from where the last page stopped, and runs out at the end", () => {
    const world = walked(5);
    const been = world.visited("mine").map((room) => room.code).reverse();

    const rest = world.visitedPage("mine", 2, 20);

    expect(rest.rooms.map((room) => room.code)).toEqual(been.slice(2));
    expect(world.visitedPage("mine", 5, 20).rooms).toEqual([]);
  });

  it("gives a stranger an empty page rather than somebody else's", () => {
    expect(walked(3).visitedPage("stranger", 0, 20)).toEqual({ rooms: [], total: 0 });
  });

  it("refuses to be asked for more than a hundred at a time, or for nonsense", () => {
    const world = walked(5);

    // A page is a page: an unbounded count is a way to ask for the whole
    // list on a channel that was made to send a screenful.
    expect(world.visitedPage("mine", 0, 1000).rooms).toHaveLength(5);
    expect(world.visitedPage("mine", Number.NaN, Number.NaN).rooms).toEqual([]);
    expect(world.visitedPage("mine", -5, 1).rooms).toHaveLength(1);
  });
});
