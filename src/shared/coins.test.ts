import { describe, expect, it } from "vitest";
import {
  COLOR_PRICE, SIZE_PRICE, SPEED_PRICE, SPEED_STEPS, SharedWorld,
} from "./SharedWorld";
import { createWorldBounds } from "../physics/WorldBounds";

/** A room with every morsel under the first jelly, so eating is certain. */
const ARENA = createWorldBounds(7);
const ON_THE_FIRST_JELLY = { x: 2, z: 0 };

/** Places every morsel on the same spot. */
function placing(at: { x: number; z: number }): () => number {
  const rolls = [(at.x + 5) / 10, (at.z + 5) / 10, 0];
  let i = 0;
  return () => rolls[i++ % rolls.length];
}

/** A room where this client's jelly is standing on the food. */
function feeding(): SharedWorld {
  const world = new SharedWorld({ bounds: ARENA, random: placing(ON_THE_FIRST_JELLY) });
  world.addJelly("mine");
  return world;
}

/** Runs until this client has at least this many coins. */
function earn(world: SharedWorld, coins: number): void {
  for (let i = 0; i < 60 * 60 && world.wallet("mine").coins < coins; i++) {
    world.advance(1 / 60);
  }
}

describe("food as money", () => {
  it("pays its eater instead of growing it", () => {
    const world = feeding();
    const before = world.snapshot().bodies[0].scale;

    earn(world, 1);

    // Eating is earning now. The jelly is the same size it was.
    expect(world.wallet("mine").coins).toBeGreaterThan(0);
    expect(world.snapshot().bodies[0].scale).toBeCloseTo(before, 6);
  }, 30000);

  it("pays what the morsel was worth", () => {
    const world = feeding();

    earn(world, 1);

    // Tiers are one to four, and the snapshot says what this jelly earned.
    const earned = world.snapshot().bodies[0].fed;
    expect(earned).toBeGreaterThanOrEqual(1);
    expect(earned).toBe(world.wallet("mine").coins);
  }, 30000);

  it("has nothing for a client that has eaten nothing", () => {
    const world = new SharedWorld();

    expect(world.wallet("stranger")).toEqual({ coins: 0, speed: 0 });
    expect(world.buy("stranger", "size")).toBe(false);
    expect(world.buy("stranger", "speed")).toBe(false);
  });
});

describe("spending it", () => {
  it("buys a bigger jelly, one step at a time", () => {
    const world = feeding();
    earn(world, SIZE_PRICE);
    const before = world.snapshot().bodies[0].scale;
    const coins = world.wallet("mine").coins;

    expect(world.buy("mine", "size")).toBe(true);

    expect(world.wallet("mine").coins).toBe(coins - SIZE_PRICE);
    // The size is asked for and reached over the next moments, the way
    // eating used to make it happen.
    for (let i = 0; i < 120; i++) world.advance(1 / 60);
    expect(world.snapshot().bodies[0].scale).toBeGreaterThan(before);
  }, 30000);

  it("buys speed, up to what is on offer", () => {
    const world = feeding();
    earn(world, SPEED_PRICE * SPEED_STEPS);

    for (let step = 1; step <= SPEED_STEPS; step++) {
      expect(world.buy("mine", "speed")).toBe(true);
      expect(world.wallet("mine").speed).toBe(step);
    }

    // Nothing left to buy, so the coins stay in the purse.
    const coins = world.wallet("mine").coins;
    expect(world.buy("mine", "speed")).toBe(false);
    expect(world.wallet("mine").coins).toBe(coins);
  }, 60000);

  it("moves a jelly faster once speed is paid for", () => {
    const slow = feeding();
    const quick = feeding();
    earn(quick, SPEED_PRICE);
    quick.buy("mine", "speed");

    slow.push("mine", 1, 0);
    quick.push("mine", 1, 0);

    const speedOf = (world: SharedWorld) => {
      const internal = world as unknown as {
        session: { simulation: { bodies: { lattice: { getParticles(): { velocity: { x: number } }[] } }[] } };
      };
      return internal.session.simulation.bodies[0].lattice.getParticles()[0].velocity.x;
    };

    expect(speedOf(quick)).toBeGreaterThan(speedOf(slow));
  }, 30000);

  it("buys a colour, and refuses one there is no money for", () => {
    const world = feeding();

    // Nothing earned yet: a colour is not free any more.
    expect(world.setColor("mine", 0x112233)).toBe(false);

    earn(world, COLOR_PRICE);
    const coins = world.wallet("mine").coins;

    expect(world.setColor("mine", 0x112233)).toBe(true);
    expect(world.wallet("mine").coins).toBe(coins - COLOR_PRICE);
    expect(world.snapshot().bodies[0].color).toBe(0x112233);
  }, 30000);

  it("refuses to make a jelly bigger than the room allows", () => {
    const world = feeding();
    const internal = world as unknown as {
      growth: { rebase(id: string, scale: number): void };
    };
    const mine = world.snapshot().bodies[0].id;
    internal.growth.rebase(mine, world.snapshot().scaleLimit);
    earn(world, SIZE_PRICE);
    const coins = world.wallet("mine").coins;

    expect(world.buy("mine", "size")).toBe(false);
    // Refused outright rather than charged for nothing.
    expect(world.wallet("mine").coins).toBe(coins);
  }, 30000);

  it("keeps the purse when its owner takes their own jelly out", () => {
    const world = feeding();
    earn(world, 1);
    const coins = world.wallet("mine").coins;

    world.removeJellies("mine");

    // Putting your jelly away is not losing what you saved.
    expect(world.wallet("mine").coins).toBe(coins);

    // Being given up on after five minutes of silence is.
    world.forget("mine");
    expect(world.wallet("mine").coins).toBe(0);
  }, 30000);
});
