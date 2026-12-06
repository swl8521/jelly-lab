import { describe, expect, it } from "vitest";
import { SPEED_STEPS, SharedWorld } from "./SharedWorld";
import { Rooms } from "./Rooms";
import { RoundRoom } from "./roundRoom";
import { eatSomething, settle } from "./roundTesting";

/**
 * Every morsel in one corner of the room, and every one of them worth four.
 *
 * The three draws a morsel takes are where it lies in latitude, where it
 * lies in longitude, and what it is worth. All at the corner, so the pile is
 * a good walk from the middle where a newcomer stands.
 */
function piledUp(): () => number {
  const rolls = [0, 0, 0.99];
  let i = 0;
  return () => rolls[i++ % rolls.length];
}

/** A room with a floor of nineteen morsels and this client's jelly in it. */
function feeding(): SharedWorld {
  const world = new SharedWorld({
    random: piledUp(),
    rooms: new Rooms({ random: () => 0.9 }),
  });
  world.addJelly("mine");
  settle(world, 1);

  return world;
}

/** How fast the jelly is going eastward along the ground. */
function eastwardSpeed(world: SharedWorld): number {
  const internal = world as unknown as {
    session: { simulation: { bodies: {
      lattice: { getParticles(): {
        position: { x: number; y: number; z: number };
        velocity: { x: number; y: number; z: number };
      }[] };
    }[] } };
  };
  const particles = internal.session.simulation.bodies[0].lattice.getParticles();
  const at = particles[0].position;
  // East is not +x on a ball: it turns with where you are standing.
  const { east } = new RoundRoom().basis(at.x, at.y, at.z);
  const speed = particles[0].velocity;

  return speed.x * east.x + speed.y * east.y + speed.z * east.z;
}

describe("eating", () => {
  it("takes the morsel and gives nothing for it", () => {
    const world = feeding();
    const scale = world.snapshot().bodies[0].scale;
    const before = world.snapshot().pieces.length;

    const eaten = eatSomething(world, "mine", 4);
    settle(world, 0.5);

    expect(eaten).not.toBeNull();
    // The floor is one morsel shorter and the jelly is the size it was.
    // Nothing is earned here: the dials are open without it.
    expect(world.snapshot().pieces.some((piece) => piece.id === eaten?.id)).toBe(false);
    expect(world.snapshot().pieces.length).toBeLessThan(before);
    expect(world.snapshot().bodies[0].scale).toBeCloseTo(scale, 6);
    // What it does keep is a tally of how many it has taken.
    expect(world.snapshot().bodies[0].fed).toBeGreaterThan(0);
  }, 30000);
});

describe("the speed dial", () => {
  it("starts at the bottom, at the walk the room's tunes are paced for", () => {
    const world = feeding();

    expect(world.wallet("mine")).toMatchObject({
      speedSteps: SPEED_STEPS,
      speedUsing: 0,
    });
  }, 30000);

  it("moves a jelly faster the higher it is set", () => {
    const slow = feeding();
    const quick = feeding();
    slow.setSpeed("mine", 0);
    quick.setSpeed("mine", SPEED_STEPS);

    const before = eastwardSpeed(quick);
    slow.push("mine", 1, 0);
    quick.push("mine", 1, 0);

    expect(eastwardSpeed(quick) - before)
      .toBeGreaterThan(eastwardSpeed(slow) - before);
  }, 30000);

  it("goes down to a standstill's worth and no further than the top", () => {
    const world = feeding();

    // Down to a stroll, which is what a slow tune is walked at.
    expect(world.setSpeed("mine", 0)).toBe(true);
    expect(world.wallet("mine").speedUsing).toBe(0);

    // Asked past either end, it holds at that end rather than refusing.
    expect(world.setSpeed("mine", 9)).toBe(true);
    expect(world.wallet("mine").speedUsing).toBe(SPEED_STEPS);
    expect(world.setSpeed("mine", -3)).toBe(true);
    expect(world.wallet("mine").speedUsing).toBe(0);
    expect(world.setSpeed("mine", Number.NaN)).toBe(false);
  }, 30000);
});

describe("the size dial", () => {
  it("goes up to the room's limit and back down to where it was built", () => {
    const world = feeding();
    const limit = world.wallet("mine").sizeLimit;
    expect(limit).toBeGreaterThan(1);

    // Up: the body follows over a moment rather than at once - a rest
    // volume that jumps turns a tetrahedron inside out, which is why
    // growing was spread over time to begin with.
    expect(world.setSize("mine", 99)).toBe(true);
    settle(world, 6);
    expect(world.wallet("mine").size).toBeCloseTo(limit, 2);

    expect(world.setSize("mine", 1)).toBe(true);
    settle(world, 4);
    expect(world.wallet("mine").size).toBeCloseTo(1, 2);
  }, 90000);

  it("has nothing to set for a client with no jelly here", () => {
    const world = feeding();

    expect(world.setSize("stranger", 1.5)).toBe(false);
    expect(world.wallet("stranger")).toMatchObject({ size: 1 });
  }, 30000);
});

describe("painting a jelly", () => {
  it("costs nothing, and takes whoever has a jelly here", () => {
    const world = feeding();

    expect(world.setColor("mine", 0x112233)).toBe(true);
    expect(world.snapshot().bodies[0].color).toBe(0x112233);
    expect(world.setColor("stranger", 0x112233)).toBe(false);
  }, 30000);
});
