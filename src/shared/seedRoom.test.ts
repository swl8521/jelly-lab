import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { spherePartition } from "./partition";
import { bodyCentre, settle } from "./roundTesting";

describe("the seed room before all three captures", () => {
  it("blocks code travel until unlocked, without locking another player", () => {
    const world = new SharedWorld();
    const partition = spherePartition();
    world.addJelly("mine");
    settle(world, 1);
    const key = partition.keyOf(bodyCentre(world));
    expect(world.setSeedRoom("mine", key)).toBe(true);
    const other = partition.centreOf("4:4");
    world.setView("other", other);
    const code = world.visited("other")[0].code;
    expect(world.goTo("mine", code)).toBe(false);
    expect(world.setSeedRoom("stranger", key)).toBe(false);
    world.setSeedRoom("mine", null);
    expect(world.goTo("mine", code)).toBe(true);
  });
  it("prevents physical boundary crossing, then permits it after unlocking", () => {
    const world = new SharedWorld();
    const partition = spherePartition();
    world.addJelly("mine");
    settle(world, 1);
    const key = partition.keyOf(bodyCentre(world));
    world.setSeedRoom("mine", key);
    for (let i = 0; i < 900; i++) { world.push("mine", 1, 0); world.advance(1 / 60); }
    expect(partition.keyOf(bodyCentre(world))).toBe(key);
    world.setSeedRoom("mine", null);
    for (let i = 0; i < 300; i++) { world.push("mine", 1, 0); world.advance(1 / 60); }
    expect(partition.keyOf(bodyCentre(world))).not.toBe(key);
  });
});
