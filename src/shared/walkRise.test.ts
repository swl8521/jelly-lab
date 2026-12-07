import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { MOON_SPHERE_RADIUS } from "../world/moon";

/**
 * A floor with ripples in it, steep enough to launch a jelly shoved across
 * it fast.
 *
 * Made here rather than read from the Moon's height grid: ground that rises
 * under a walking jelly is the whole of what is being tested, and a
 * synthetic ripple is the same on every machine and needs no 2 MB asset. It
 * was measured on the real grid as well, where a walk at the top speed step
 * spent a tenth of its time airborne and got more than two units up.
 */
const RIPPLE = 0.5;
const EVERY = 4;

function ripples(x: number, y: number, z: number): number {
  const length = Math.hypot(x, y, z) || 1;
  const along = (x / length) * MOON_SPHERE_RADIUS;
  const across = (z / length) * MOON_SPHERE_RADIUS;

  return MOON_SPHERE_RADIUS
    + RIPPLE * Math.sin((along / EVERY) * Math.PI)
    + RIPPLE * Math.sin((across / EVERY) * Math.PI);
}

/** Where a jelly's parts are, out of the snapshot the room sends. */
function partsOf(world: SharedWorld, bodyId: string): { x: number; y: number; z: number }[] {
  const body = world.snapshot().bodies.find((one) => one.id === bodyId);
  if (!body) throw new Error(`No such body: ${bodyId}`);

  const parts: { x: number; y: number; z: number }[] = [];
  for (let at = 0; at + 2 < body.positions.length; at += 3) {
    parts.push({
      x: body.positions[at], y: body.positions[at + 1], z: body.positions[at + 2],
    });
  }

  return parts;
}

function middleOf(world: SharedWorld, bodyId: string) {
  const parts = partsOf(world, bodyId);

  return parts.reduce(
    (all, one) => ({
      x: all.x + one.x / parts.length,
      y: all.y + one.y / parts.length,
      z: all.z + one.z / parts.length,
    }),
    { x: 0, y: 0, z: 0 },
  );
}

/** How far the lowest part of a jelly is off the ground. */
function clearance(world: SharedWorld, bodyId: string): number {
  return Math.min(...partsOf(world, bodyId).map(
    (one) => Math.hypot(one.x, one.y, one.z) - ripples(one.x, one.y, one.z),
  ));
}

/** How far from the Moon's middle a jelly is. */
function out(world: SharedWorld, bodyId: string): number {
  const mid = middleOf(world, bodyId);

  return Math.hypot(mid.x, mid.y, mid.z);
}

/** A room with one jelly in it, settled on the ripples at the top speed. */
function standing() {
  const world = new SharedWorld({ ground: ripples });
  const bodyId = world.addJelly("mine");
  expect(bodyId).not.toBeNull();
  expect(world.setSpeed("mine", 4)).toBe(true);
  for (let i = 0; i < 120; i++) world.advance(1 / 60);

  return { world, bodyId: bodyId! };
}

/**
 * How high a jelly may be and still reach a morsel lying under it: the
 * morsel's middle sits 0.38 over the floor and is eaten from 0.28 away.
 */
const EATING_HEIGHT = 0.66;

/** Walks east for a while and says how much air it caught on the way. */
function dash(world: SharedWorld, bodyId: string, seconds: number) {
  const start = middleOf(world, bodyId);
  let highest = 0;
  let airborne = 0;
  let tooHighToEat = 0;
  let steps = 0;

  for (let i = 0; i < Math.round(seconds * 60); i++) {
    // Every 50 ms, which is what a held key or a held finger sends.
    if (i % 3 === 0) world.push("mine", 1, 0);
    world.advance(1 / 60);
    const off = clearance(world, bodyId);
    steps++;
    if (off > 0.45) airborne++;
    if (off > EATING_HEIGHT) tooHighToEat++;
    if (off > highest) highest = off;
  }
  const end = middleOf(world, bodyId);

  return {
    highest,
    tooHighToEat: tooHighToEat / steps,
    airborne: airborne / steps,
    went: Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z),
  };
}

describe("walking keeps a jelly on the floor", () => {
  it("should stay near the ground across ripples at the top speed", () => {
    const { world, bodyId } = standing();
    const run = dash(world, bodyId, 20);

    // Uncapped, this run was a fifth to a third of its time in the air and
    // well over two units up, and a jelly in the air eats nothing. A morsel
    // on the ground has its middle 0.38 up and is eaten from 0.28 away, so
    // anything over about 0.66 is a jelly walking over its food.
    // Never once over its food without being able to reach it, which is the
    // thing that was being reported: notes it walked across and did not eat.
    expect(run.tooHighToEat).toBe(0);
    expect(run.airborne).toBeLessThan(0.02);
    expect(run.highest).toBeLessThan(0.8);
    // And it is still a walk: the point of it is to get somewhere.
    expect(run.went).toBeGreaterThan(60);
  }, 30000);

  it("should still let a jelly jump while it is walking", () => {
    const { world, bodyId } = standing();

    world.push("mine", 1, 0);
    world.advance(1 / 60);
    expect(world.jump("mine")).toBe(true);

    let highest = 0;
    for (let i = 0; i < 120; i++) {
      // Held down through the jump: the shove must not take it back off.
      if (i % 3 === 0) world.push("mine", 1, 0);
      world.advance(1 / 60);
      highest = Math.max(highest, clearance(world, bodyId));
    }

    expect(highest).toBeGreaterThan(0.9);
  }, 30000);

  it("should still climb a slope it walks at", () => {
    const { world, bodyId } = standing();
    const from = out(world, bodyId);

    // Along the ripples' own uphill, which on this floor is east out of a
    // trough: the sine rises from where a jelly settles.
    for (let i = 0; i < 600; i++) {
      if (i % 3 === 0) {
        const mid = middleOf(world, bodyId);
        const here = ripples(mid.x, mid.y, mid.z);
        // Which way the ground goes up, measured the way a walk feels it.
        const east = ripples(mid.x + 0.6, mid.y, mid.z) - here;
        const west = ripples(mid.x - 0.6, mid.y, mid.z) - here;
        world.push("mine", east >= west ? 1 : -1, 0);
      }
      world.advance(1 / 60);
    }

    // A cap of zero is a jelly that cannot get up a hill, so there has to be
    // room left to climb.
    expect(out(world, bodyId) - from).toBeGreaterThan(0.2);
  }, 30000);

  it("should not slow a jelly's fall", () => {
    const { world, bodyId } = standing();

    // Picked up and held well clear of the floor, which a drag may do.
    const mid = middleOf(world, bodyId);
    const length = Math.hypot(mid.x, mid.y, mid.z);
    const lifted = {
      x: (mid.x / length) * (length + 6),
      y: (mid.y / length) * (length + 6),
      z: (mid.z / length) * (length + 6),
    };
    expect(world.beginGrab("mine", mid)).toBe(true);
    expect(world.moveGrab("mine", lifted)).toBe(true);
    for (let i = 0; i < 60; i++) world.advance(1 / 60);
    expect(world.endGrab("mine")).toBe(true);

    const was = clearance(world, bodyId);
    expect(was).toBeGreaterThan(2);
    for (let i = 0; i < 30; i++) {
      // Shoved all the way down: the cap takes rise away, never fall.
      if (i % 3 === 0) world.push("mine", 1, 0);
      world.advance(1 / 60);
    }

    expect(clearance(world, bodyId)).toBeLessThan(was - 0.2);
  }, 30000);
});
