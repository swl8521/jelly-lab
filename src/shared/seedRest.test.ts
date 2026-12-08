import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { bodyCentre, settle } from "./roundTesting";

describe("resting while a seed awakens", () => {
  it("holds a moving body still for three seconds and allows walking afterward", () => {
    let now = 1000;
    const world = new SharedWorld({ now: () => now });
    world.addJelly("mine");
    settle(world, 1);
    for (let i = 0; i < 20; i++) { world.push("mine", 1, 0); world.advance(1 / 60); }
    const before = world.snapshot().bodies[0].positions.slice();
    for (let i = 0; i < 180; i++) {
      now += 1000 / 60;
      if (i % 3 === 0) expect(world.rest("mine")).toBe(true);
      world.advance(1 / 60);
    }
    expect(world.snapshot().bodies[0].positions).toEqual(before);
    const from = bodyCentre(world);
    for (let i = 0; i < 30; i++) { now += 1000 / 60; world.push("mine", 1, 0); world.advance(1 / 60); }
    const to = bodyCentre(world);
    expect(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)).toBeGreaterThan(0.1);
  });
  it("expires on a lost connection and cannot hold someone else's body", () => {
    let now = 1000;
    const world = new SharedWorld({ now: () => now });
    world.addJelly("mine");
    expect(world.rest("stranger")).toBe(false);
    expect(world.rest("mine")).toBe(true);
    const from = world.snapshot().bodies[0].positions.slice();
    now += 300;
    settle(world, 0.5);
    expect(world.snapshot().bodies[0].positions).not.toEqual(from);
  });
});
