import { describe, expect, it } from "vitest";
import { JELLIES_PER_CLIENT, SharedWorld, isSharedSnapshot } from "./SharedWorld";
import { SnapshotBuffer } from "./SnapshotBuffer";
import { SNAPSHOT_FORMAT } from "./snapshotCodec";
import { MOON_SPHERE_RADIUS } from "../world/moon";
import { eatSomething, far, settle } from "./roundTesting";
import { Rooms } from "./Rooms";

describe("authoritative shared world", () => {
  it("provides detached snapshots without advancing physics for each reader", () => {
    const world = new SharedWorld();
    world.advance(1 / 60);

    world.addJelly("token-a");

    const a = world.snapshot();
    const b = world.snapshot();

    expect(a.step).toBe(1);
    expect(b.step).toBe(a.step);
    expect(b.bodies[0].positions).toEqual(a.bodies[0].positions);

    a.bodies[0].positions[0] = 999;
    expect(world.snapshot().bodies[0].positions[0]).not.toBe(999);

    expect(isSharedSnapshot(b)).toBe(true);
    expect(isSharedSnapshot({ ...b, bodies: [{ ...b.bodies[0], positions: [NaN] }] })).toBe(false);
    expect(isSharedSnapshot({ ...b, version: 1 })).toBe(false);
  });

  it("resets into a new epoch and clamps long stalls", () => {
    const world = new SharedWorld();
    world.advance(30);

    const before = world.snapshot();
    expect(before.step).toBeLessThanOrEqual(6);

    world.reset();
    const after = world.snapshot();

    expect(after.epoch).toBe(before.epoch + 1);
    expect(after.step).toBe(0);
    expect(after.sequence).toBeGreaterThan(before.sequence);
  });
});

describe("what the room is made of", () => {
  it("keeps jellies from sticking to each other", () => {
    const world = new SharedWorld();
    const physics = (world as unknown as {
      session: { simulation: { world: { bodyBondingEnabled: boolean; shapeRelaxationEnabled: boolean } } };
    }).session.simulation.world;

    // Elastic: they bump and come apart again. The factory leaves bonding on
    // and the room has no material choice to turn it off.
    expect(physics.bodyBondingEnabled).toBe(false);
    expect(physics.shapeRelaxationEnabled).toBe(false);
  });

  it("still keeps them from sticking after the room starts over", () => {
    const world = new SharedWorld();
    world.addJelly("token-a");
    world.reset();

    const physics = (world as unknown as {
      session: { simulation: { world: { bodyBondingEnabled: boolean } } };
    }).session.simulation.world;

    expect(physics.bodyBondingEnabled).toBe(false);
  });

  it("leaves two jellies apart once they settle", () => {
    const world = new SharedWorld();
    world.addJelly("token-a");
    world.addJelly("token-b");

    for (let i = 0; i < 60 * 8; i++) world.advance(1 / 60);

    const [a, b] = world.snapshot().bodies.map((body) => {
      let sum = 0;
      for (let i = 0; i < body.positions.length; i += 3) sum += body.positions[i];
      return sum / (body.positions.length / 3);
    });

    // Still two jellies side by side, not one lump.
    expect(Math.abs(a - b)).toBeGreaterThan(1);
  }, 15000);
});

describe("who owns which jelly", () => {
  it("gives a client its own number, the same one every time", () => {
    const world = new SharedWorld();

    const mine = world.ownerNumber("token-a");
    const theirs = world.ownerNumber("token-b");

    expect(mine).toBeGreaterThan(0);
    expect(theirs).not.toBe(mine);
    expect(world.ownerNumber("token-a")).toBe(mine);
  });

  it("starts empty and holds only what people bring", () => {
    const world = new SharedWorld();

    // Nothing of the room's own, so an empty room looks empty.
    expect(world.jellyCount).toBe(0);
    expect(world.snapshot().bodies).toEqual([]);
    expect(isSharedSnapshot(world.snapshot())).toBe(true);

    const added = world.addJelly("token-a");
    expect(added).not.toBeNull();

    const bodies = world.snapshot().bodies;
    expect(bodies).toHaveLength(1);
    expect(bodies[0].owner).toBe(world.ownerNumber("token-a"));
  });

  it("never sends the token itself", () => {
    const world = new SharedWorld();
    world.addJelly("secret-token");

    // Other clients receive the same payload, so it must not carry a token.
    expect(JSON.stringify(world.snapshot())).not.toContain("secret-token");
  });

  it("holds a client to one jelly", () => {
    const world = new SharedWorld();

    expect(world.addJelly("token-a")).not.toBeNull();
    expect(world.addJelly("token-a")).toBeNull();
    expect(world.countOwnedBy("token-a")).toBe(JELLIES_PER_CLIENT);
  });

  it("stops when the room is full", () => {
    const world = new SharedWorld();
    const capacity = world.bounds.roomCapacity;

    for (let i = 0; world.jellyCount < capacity; i++) {
      expect(world.addJelly(`token-${i}`)).not.toBeNull();
    }

    expect(world.addJelly("one-too-many")).toBeNull();
    expect(world.jellyCount).toBe(capacity);
  });

  it("takes back only the jellies that client owns", () => {
    const world = new SharedWorld();

    world.addJelly("token-a");
    world.addJelly("token-b");

    expect(world.removeJellies("token-a")).toBe(1);
    expect(world.countOwnedBy("token-a")).toBe(0);
    expect(world.countOwnedBy("token-b")).toBe(1);
    expect(world.removeJellies("token-a")).toBe(0);
  });

  it("releases everything when the room starts over", () => {
    const world = new SharedWorld();

    world.addJelly("token-a");
    world.reset();

    expect(world.countOwnedBy("token-a")).toBe(0);
    expect(world.jellyCount).toBe(0);
    // A returning client keeps its number, so its colour does not jump.
    expect(world.ownerNumber("token-a")).toBe(1);
  });
});

describe("pushing a jelly with the keyboard", () => {
  /** Same morsels in the same places, so two rooms can be compared. */
  function steadyRandom() {
    let seed = 1;
    return () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
  }

  function roomWithJelly() {
    const world = new SharedWorld({ random: steadyRandom() });
    world.addJelly("mine");
    for (let i = 0; i < 60 * 6; i++) world.advance(1 / 60);
    return world;
  }

  function centerX(world: SharedWorld): number {
    const body = world.snapshot().bodies[0];
    let sum = 0;
    for (let i = 0; i < body.positions.length; i += 3) sum += body.positions[i];
    return sum / (body.positions.length / 3);
  }

  it("moves the jelly the way it was pushed", () => {
    const world = roomWithJelly();
    const before = centerX(world);

    for (let i = 0; i < 20; i++) {
      world.push("mine", 1, 0);
      world.advance(1 / 60);
    }
    for (let i = 0; i < 60; i++) world.advance(1 / 60);

    expect(centerX(world)).toBeGreaterThan(before + 0.2);
  }, 15000);

  it("wakes a jelly that had settled", () => {
    const world = roomWithJelly();

    world.push("mine", 1, 0);
    world.advance(1 / 60);

    // A sleeping jelly skips its constraints, so a push has to wake it or
    // nothing happens at all.
    const after = centerX(world);
    for (let i = 0; i < 30; i++) world.advance(1 / 60);
    expect(centerX(world)).not.toBe(after);
  }, 15000);

  it("ignores the strength that was sent and keeps its own", () => {
    const gentle = roomWithJelly();
    const shouted = roomWithJelly();

    for (let i = 0; i < 10; i++) {
      gentle.push("mine", 0.001, 0);
      shouted.push("mine", 1000, 0);
      gentle.advance(1 / 60);
      shouted.advance(1 / 60);
    }

    // Only the direction is the caller's to choose.
    expect(centerX(shouted)).toBeCloseTo(centerX(gentle), 6);
  }, 15000);

  it("caps how fast a held key can make it go", () => {
    const world = roomWithJelly();

    for (let i = 0; i < 200; i++) {
      world.push("mine", 1, 0);
      world.advance(1 / 60);
    }

    const body = world.snapshot().bodies[0];
    const span = Math.max(...body.positions.filter((_, i) => i % 3 === 0))
      - Math.min(...body.positions.filter((_, i) => i % 3 === 0));

    // Still a jelly, not a streak torn across the room.
    expect(Number.isFinite(span)).toBe(true);
    expect(span).toBeLessThan(3);
  }, 15000);

  it("refuses a push from someone without a jelly, and a useless one", () => {
    const world = roomWithJelly();

    expect(world.push("someone-else", 1, 0)).toBe(false);
    expect(world.push("mine", 0, 0)).toBe(false);
    expect(world.push("mine", NaN, 0)).toBe(false);
  }, 15000);
});

/**
 * Puts coins in a client's purse.
 *
 * Eating is what pays, and sitting through a jelly finding its lunch is not
 * what these tests are about.
 */
function paid(world: SharedWorld, token: string, coins = 20): void {
  (world as unknown as { coinsByClient: Map<string, number> })
    .coinsByClient.set(token, coins);
}

describe("painting a jelly", () => {
  it("starts with no colour of its own, so the owner's is used", () => {
    const world = new SharedWorld();
    world.addJelly("mine");

    expect(world.snapshot().bodies[0].color).toBeNull();
  });

  it("shows the chosen colour to everyone", () => {
    const world = new SharedWorld();
    world.addJelly("mine");
    // Colour is bought with what the floor paid, so there has to be some.
    paid(world, "mine");

    expect(world.setColor("mine", 0x112233)).toBe(true);
    expect(world.snapshot().bodies[0].color).toBe(0x112233);
  });

  it("refuses a colour from someone without a jelly here", () => {
    const world = new SharedWorld();
    world.addJelly("mine");

    expect(world.setColor("someone-else", 0x112233)).toBe(false);
    expect(world.snapshot().bodies[0].color).toBeNull();
  });

  it("refuses anything that is not a colour", () => {
    const world = new SharedWorld();
    world.addJelly("mine");

    expect(world.setColor("mine", -1)).toBe(false);
    expect(world.setColor("mine", 0x1000000)).toBe(false);
    expect(world.setColor("mine", 1.5)).toBe(false);
    expect(world.setColor("mine", NaN)).toBe(false);
  });

  it("forgets the colour when the jelly leaves or the room restarts", () => {
    const world = new SharedWorld();
    world.addJelly("mine");
    world.setColor("mine", 0x112233);
    world.removeJellies("mine");
    world.addJelly("mine");

    // A fresh jelly is not quietly wearing the last one's colour.
    expect(world.snapshot().bodies[0].color).toBeNull();

    world.setColor("mine", 0x445566);
    world.reset();
    world.addJelly("mine");
    expect(world.snapshot().bodies[0].color).toBeNull();
  });
});

describe("pulling a jelly", () => {
  function roomWithJelly() {
    const world = new SharedWorld();
    world.addJelly("mine");
    const body = world.snapshot().bodies[0];
    const start = { x: body.positions[0], y: body.positions[1], z: body.positions[2] };

    return { world, start };
  }

  it("takes hold of the client's own jelly and moves it", () => {
    const { world, start } = roomWithJelly();

    expect(world.beginGrab("mine", start)).toBe(true);
    expect(world.moveGrab("mine", { ...start, y: start.y + 0.5 })).toBe(true);

    for (let i = 0; i < 30; i++) world.advance(1 / 60);

    const highest = Math.max(
      ...world.snapshot().bodies[0].positions.filter((_, i) => i % 3 === 1),
    );

    // Pulling upward has to actually lift the jelly.
    expect(highest).toBeGreaterThan(start.y);
  });

  it("refuses to pull a jelly the client does not own", () => {
    const { world, start } = roomWithJelly();

    expect(world.beginGrab("someone-else", start)).toBe(false);
    expect(world.moveGrab("someone-else", start)).toBe(false);
    expect(world.endGrab("someone-else")).toBe(false);
  });

  it("refuses a point outside the room", () => {
    const { world, start } = roomWithJelly();

    expect(world.beginGrab("mine", { ...start, x: 1e6 })).toBe(false);
    // Under the floor is towards the Moon's centre, not downward in y:
    // halfway there is a point no click could mean.
    expect(world.beginGrab("mine", {
      x: start.x / 2, y: start.y / 2, z: start.z / 2,
    })).toBe(false);
    expect(world.beginGrab("mine", { x: NaN, y: 1, z: 0 })).toBe(false);

    expect(world.beginGrab("mine", start)).toBe(true);
    // A move is held to the world rather than refused by it: a pointer that
    // has reached past the wall still means to drag, and refusing the whole
    // message threw away the part of it that was inside.
    expect(world.moveGrab("mine", { ...start, z: 1e6 })).toBe(true);
    expect(world.moveGrab("mine", { ...start, z: NaN })).toBe(false);
  });

  it("lets go when asked, and when the jelly leaves", () => {
    const { world, start } = roomWithJelly();

    expect(world.beginGrab("mine", start)).toBe(true);
    expect(world.endGrab("mine")).toBe(true);
    expect(world.endGrab("mine")).toBe(false);

    world.beginGrab("mine", start);
    world.removeJellies("mine");

    // The hold cannot outlive the jelly it was on.
    expect(world.moveGrab("mine", start)).toBe(false);
  });

  it("drops every hold when the room starts over", () => {
    const { world, start } = roomWithJelly();

    world.beginGrab("mine", start);
    world.reset();

    expect(world.moveGrab("mine", start)).toBe(false);
  });
});

describe("running the view between snapshots", () => {
  it("interpolates by body, holds on disconnection and snaps resets", () => {
    const world = new SharedWorld();
    world.addJelly("token-a");
    const a = world.snapshot();
    const b = {
      ...world.snapshot(),
      simulationTime: 0.05,
      bodies: a.bodies.map((body) => ({
        ...body,
        positions: body.positions.map((p) => p + 2),
      })),
    };

    const buffer = new SnapshotBuffer();
    buffer.push(a, 0);
    buffer.push(b, 50);

    expect(buffer.sample(75)?.[0].positions[0]).toBeCloseTo(a.bodies[0].positions[0] + 1);
    expect(buffer.sample(1000)?.[0].positions).toEqual(b.bodies[0].positions);

    world.reset();
    const reset = world.snapshot();
    buffer.push(reset, 1000);
    // Starting over empties the room, so there is nothing left to draw.
    expect(buffer.sample(1000)).toEqual([]);
  });

  it("shows a jelly that just arrived where it is, not where another was", () => {
    const world = new SharedWorld();
    world.addJelly("token-a");
    const before = world.snapshot();

    world.addJelly("token-b");
    const after = world.snapshot();

    const buffer = new SnapshotBuffer();
    buffer.push(before, 0);
    buffer.push(after, 50);

    const sampled = buffer.sample(75);

    expect(sampled).toHaveLength(2);
    // Matched by id: the new jelly has no earlier frame to come from.
    expect(sampled?.[1].positions).toEqual(after.bodies[1].positions);
  });
});

describe("growing on the morsels in the room", () => {
  /**
   * All the food in one corner of the room, a good walk from the middle -
   * which is where a newcomer is put down.
   *
   * A region of a ball is no box of `x` and `z`, so a test cannot name a
   * morsel's place by feeding the world draws whose fractions come out as
   * the coordinates it wants. It asks for the corner, and walks the jelly
   * over when it wants it to eat.
   */
  const inTheCorner = () => 0;

  /** A room stocked with nineteen morsels, however the dice fall. */
  const fullFloor = () => new Rooms({ random: () => 0.9 });

  /** A room with one jelly in it, settled on the ground. */
  function roomWithJelly(): SharedWorld {
    const world = new SharedWorld({ random: inTheCorner, rooms: fullFloor() });
    world.addJelly("mine");
    settle(world, 1.5);

    return world;
  }

  it("puts morsels out for people to find, and says where in the snapshot", () => {
    const world = roomWithJelly();
    const snapshot = world.snapshot();

    expect(snapshot.version).toBe(SNAPSHOT_FORMAT);
    expect(snapshot.pieces.length).toBeGreaterThan(0);
    // Lying on the Moon rather than at the origin, which is its centre.
    expect(far(snapshot.pieces[0])).toBeGreaterThan(MOON_SPHERE_RADIUS - 10);
    expect(isSharedSnapshot(snapshot)).toBe(true);
    // A reader that trusts the list would draw a morsel at nowhere.
    expect(isSharedSnapshot({ ...snapshot, pieces: [{ id: 1, x: NaN, y: 0, z: 0 }] })).toBe(false);
    expect(isSharedSnapshot({ ...snapshot, pieces: [{ x: 0, y: 0, z: 0 }] })).toBe(false);
  });

  it("hands a copy of the morsels out rather than the room's own list", () => {
    const world = roomWithJelly();

    const first = world.snapshot();
    first.pieces[0].x = 999;

    expect(world.snapshot().pieces[0].x).not.toBe(999);
  });

  it("says how big a jelly is and what it has earned", () => {
    const world = roomWithJelly();

    const fresh = world.snapshot();
    expect(fresh.bodies[0].scale).toBe(1);
    expect(fresh.bodies[0].fed).toBe(0);
    // A step of size is a morsel's worth of volume, 12%, and nineteen of
    // them reach the limit: that is what a full-grown jelly costs.
    expect(fresh.piecesToFull).toBe(19);
    expect(fresh.scaleLimit).toBe(2);

    expect(eatSomething(world, "mine")).not.toBeNull();

    const after = world.snapshot();
    // Eating pays rather than grows: the coins went up, the jelly did not.
    expect(after.bodies[0].fed).toBeGreaterThan(0);
    expect(after.bodies[0].scale).toBe(1);
    expect(isSharedSnapshot(after)).toBe(true);
    // A readout a viewer would draw as a bar past its own end.
    expect(isSharedSnapshot({ ...after, piecesToFull: 0 })).toBe(false);
    expect(isSharedSnapshot({
      ...after, bodies: [{ ...after.bodies[0], scale: NaN }],
    })).toBe(false);
  }, 20000);

  it("pays the jelly that lands on them, and does not grow it back at once", () => {
    const world = roomWithJelly();
    const before = world.snapshot().pieces.map((piece) => piece.id);

    const eaten = eatSomething(world, "mine");
    settle(world, 1);
    const after = world.snapshot().pieces;

    // The jelly is the size it was. What it got is coins.
    expect(world.snapshot().bodies[0].scale).toBe(1);
    expect(world.wallet("mine").coins).toBeGreaterThan(0);
    expect(before).toContain(eaten?.id);
    // Eating costs five minutes a morsel, so the floor it ate from is left
    // short rather than topped up. Counted among the morsels that were
    // already out, not against everything in sight: hauling a jelly to the
    // far corner carries it over a hundred units, and a room it arrives in
    // stocking its own floor is the room working rather than this floor
    // growing back.
    const stayed = after.filter((piece) => before.includes(piece.id));

    expect(stayed.length).toBeLessThan(before.length);
    expect(after.some((piece) => piece.id === eaten?.id)).toBe(false);
  }, 20000);

  it("leaves the morsels alone when nothing is near them", () => {
    // The food is in the room's corner and the jelly is in its middle, half
    // a room away: nothing it can reach by standing still.
    const world = roomWithJelly();

    const before = world.snapshot().bodies[0].scale;
    const ids = world.snapshot().pieces.map((piece) => piece.id);

    settle(world, 4);

    expect(world.snapshot().bodies[0].scale).toBe(before);
    expect(world.snapshot().pieces.map((piece) => piece.id)).toEqual(ids);
    expect(world.wallet("mine").coins).toBe(0);
  }, 20000);

  it("can be bought up to the limit, and no further", () => {
    const world = roomWithJelly();
    paid(world, "mine", 1000);

    // Bought a step at a time until the room says no more.
    let steps = 0;
    while (world.buy("mine", "size")) steps++;
    settle(world, 10);

    const full = world.snapshot();
    expect(steps).toBe(full.piecesToFull);
    expect(full.bodies).toHaveLength(1);
    expect(full.bodies[0].scale).toBeCloseTo(full.scaleLimit, 2);
    expect(isSharedSnapshot(full)).toBe(true);
  }, 30000);

  it("takes the floor away with the people, and lays a fresh one for the next", () => {
    // Food follows people now: a room with nobody in it has no floor to
    // keep stocked, and the whole Moon's worth of floor would be twenty
    // thousand morsels nobody can see.
    const world = roomWithJelly();
    const before = world.snapshot().pieces.map((piece) => piece.id);
    expect(before.length).toBeGreaterThan(0);

    world.reset();

    expect(world.snapshot().pieces).toEqual([]);

    world.addJelly("mine");
    settle(world, 0.5);
    const after = world.snapshot().pieces;

    expect(after.length).toBeGreaterThan(0);
    expect(after.some((piece) => before.includes(piece.id))).toBe(false);
  }, 20000);
});
