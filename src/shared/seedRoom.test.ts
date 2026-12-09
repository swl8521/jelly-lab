import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { spherePartition } from "./partition";
import { bodyCentre, settle } from "./roundTesting";

describe("free room travel regardless of collection", () => {
  it("allows code travel even when an older client requests a room lock", () => {
    const world = new SharedWorld();
    const partition = spherePartition();
    world.addJelly("mine");
    settle(world, 1);
    const key = partition.keyOf(bodyCentre(world));
    expect(world.setSeedRoom("mine", key)).toBe(true);
    const other = partition.centreOf("4:4");
    world.setView("other", other);
    const code = world.visited("other")[0].code;
    expect(world.goTo("mine", code)).toBe(true);
    expect(world.setSeedRoom("stranger", key)).toBe(true);
    world.setSeedRoom("mine", null);
    expect(world.goTo("mine", code)).toBe(true);
  });
  it("allows walking across boundaries before collecting any stones", () => {
    const world = new SharedWorld();
    const partition = spherePartition();
    world.addJelly("mine");
    settle(world, 1);
    const key = partition.keyOf(bodyCentre(world));
    world.setSeedRoom("mine", key);
    for (let i = 0; i < 900; i++) { world.push("mine", 1, 0); world.advance(1 / 60); }
    expect(partition.keyOf(bodyCentre(world))).not.toBe(key);
    world.setSeedRoom("mine", null);
    for (let i = 0; i < 300; i++) { world.push("mine", 1, 0); world.advance(1 / 60); }
    expect(partition.keyOf(bodyCentre(world))).not.toBe(key);
  });
});
