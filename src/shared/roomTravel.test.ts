import { describe, expect, it } from "vitest";
import { SharedWorld, TRAVEL_PRICE } from "./SharedWorld";
import { spherePartition } from "./partition";
import { above, settle } from "./roundTesting";

const rooms = spherePartition();

/** The middle of the room one column east of the home one. */
function nextRoomAlong(): { x: number; y?: number; z: number } {
  const [band, column] = rooms.keyOf(above(0, 0, 2)).split(":").map(Number);

  return rooms.centreOf(`${band}:${column + 1}`);
}

/** Puts coins in a client's purse, which eating is not what this tests. */
function paid(world: SharedWorld, token: string, coins = TRAVEL_PRICE): void {
  (world as unknown as { coinsByClient: Map<string, number> })
    .coinsByClient.set(token, coins);
}

/** Where this client's jelly is standing. */
function standing(
  world: SharedWorld,
  token: string,
): { x: number; y: number; z: number } {
  const body = world.snapshot().bodies.find((one) => one.id === world.chosenBody(token));
  if (!body) throw new Error("No jelly");

  return { x: body.positions[0], y: body.positions[1], z: body.positions[2] };
}

/** A client with a jelly in the middle room and the fare in its purse. */
function traveller(): { world: SharedWorld; code: string } {
  const world = new SharedWorld({ random: () => 0.5 });
  world.setView("mine", above(0, 0, 2));
  world.addJelly("mine");
  settle(world, 1);
  paid(world, "mine");

  // Somewhere else it has been: the next room along.
  world.setView("mine", nextRoomAlong());
  const next = world.visited("mine");
  world.setView("mine", above(0, 0, 2));

  return { world, code: next[next.length - 1].code };
}

describe("going to a room by its code", () => {
  it("puts the jelly in that room and takes the fare", () => {
    const { world, code } = traveller();

    expect(world.goTo("mine", code)).toBe(true);

    const there = rooms.keyOf(nextRoomAlong());
    expect(rooms.keyOf(standing(world, "mine"))).toBe(there);
    expect(world.wallet("mine").coins).toBe(0);
    // The room it is sent now is the room it arrived in.
    expect(world.cellKeyOf("mine")).toBe(there);
  });

  it("does not fire the jelly off on arriving", () => {
    const { world, code } = traveller();
    world.goTo("mine", code);
    const arrived = standing(world, "mine");

    for (let step = 0; step < 30; step++) world.advance(1 / 60);

    // The step before the journey moves with it, or the solver reads the
    // whole way across as this frame's speed.
    const after = standing(world, "mine");
    expect(Math.hypot(after.x - arrived.x, after.y - arrived.y, after.z - arrived.z))
      .toBeLessThan(1.5);
  });

  it("keeps the jelly whole rather than sending a dent", () => {
    const { world, code } = traveller();
    const before = world.snapshot().bodies[0].positions;
    const shape = (places: readonly number[]) => {
      const middle = { x: 0, y: 0, z: 0 };
      for (let at = 0; at < places.length; at += 3) {
        middle.x += places[at] / (places.length / 3);
        middle.y += places[at + 1] / (places.length / 3);
        middle.z += places[at + 2] / (places.length / 3);
      }
      return places.map((place, at) => {
        const axis = at % 3;
        return place - (axis === 0 ? middle.x : axis === 1 ? middle.y : middle.z);
      });
    };

    world.goTo("mine", code);

    const after = world.snapshot().bodies[0].positions;
    const was = shape(before);
    const now = shape(after);
    for (let at = 0; at < was.length; at++) expect(now[at]).toBeCloseTo(was[at], 4);
  });

  it("refuses a code no room answers to, and spends nothing", () => {
    const { world } = traveller();

    expect(world.goTo("mine", "ZZZZZ")).toBe(false);
    expect(world.goTo("mine", "abc")).toBe(false);
    expect(world.goTo("mine", "")).toBe(false);
    expect(world.wallet("mine").coins).toBe(TRAVEL_PRICE);
  });

  it("refuses a purse that is short, and leaves the jelly where it is", () => {
    const { world, code } = traveller();
    paid(world, "mine", TRAVEL_PRICE - 1);
    const was = standing(world, "mine");

    expect(world.goTo("mine", code)).toBe(false);

    expect(standing(world, "mine")).toEqual(was);
    expect(world.wallet("mine").coins).toBe(TRAVEL_PRICE - 1);
  });

  it("refuses a client with no jelly to send", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.setView("mine", above(0, 0, 2));
    paid(world, "mine");
    const code = world.snapshot(undefined).code ?? "";

    world.setView("mine", nextRoomAlong());
    const been = world.visited("mine");

    expect(world.goTo("mine", been[0].code)).toBe(false);
    expect(world.goTo("mine", code === "" ? "ZZZZZ" : code)).toBe(false);
    expect(world.wallet("mine").coins).toBe(TRAVEL_PRICE);
  });

  it("lets go of a drag, so the hand does not pull the jelly back", () => {
    const { world, code } = traveller();
    const was = standing(world, "mine");
    world.beginGrab("mine", was);

    expect(world.goTo("mine", code)).toBe(true);

    // The grab is over, so moving the pointer afterwards drags nothing.
    expect(world.moveGrab("mine", was)).toBe(false);
    settle(world, 0.5);
    expect(rooms.keyOf(standing(world, "mine"))).toBe(rooms.keyOf(nextRoomAlong()));
  });
});
