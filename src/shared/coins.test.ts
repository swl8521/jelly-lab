import { describe, expect, it } from "vitest";
import {
  COLOR_PRICE, SIZE_PRICE, SPEED_PRICE, SPEED_STEPS, SharedWorld,
} from "./SharedWorld";
import { Rooms } from "./Rooms";
import { RoundRoom } from "./roundRoom";
import { eatSomething, settle } from "./roundTesting";

/** Puts coins in a client's purse without it having to go and eat. */
function paid(world: SharedWorld, token: string, coins: number): void {
  (world as unknown as { coinsByClient: Map<string, number> })
    .coinsByClient.set(token, coins);
}

/**
 * Every morsel in one corner of the room, and every one of them worth four.
 *
 * The three draws a morsel takes are where it lies in latitude, where it
 * lies in longitude, and what it is worth. All at the corner, so the pile is
 * a good walk from the middle where a newcomer stands, and all worth four so
 * that one pile is enough to pay for everything on offer.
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

/**
 * Walks the jelly onto the pile until this client has this many coins.
 *
 * The food used to be put under the jelly instead, by draws that came out as
 * the coordinates of the place it stood. A region of a ball is no box of `x`
 * and `z`, so the jelly goes to the food - which is what a player does.
 */
function earn(world: SharedWorld, coins: number): void {
  for (let round = 0; round < 12 && world.wallet("mine").coins < coins; round++) {
    if (eatSomething(world, "mine", 4) === null) break;
    settle(world, 0.5);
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
    // Paid for rather than earned: earning means dragging the jelly to the
    // food, and a jelly that has just been dragged is already moving. What
    // this measures is one shove, from a standstill.
    const slow = feeding();
    const quick = feeding();
    paid(quick, "mine", SPEED_PRICE);
    expect(quick.buy("mine", "speed")).toBe(true);

    /** How fast the jelly is going eastward along the ground. */
    const eastwardSpeed = (world: SharedWorld) => {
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
    };

    const before = eastwardSpeed(quick);
    slow.push("mine", 1, 0);
    quick.push("mine", 1, 0);

    expect(eastwardSpeed(quick) - before)
      .toBeGreaterThan(eastwardSpeed(slow) - before);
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
