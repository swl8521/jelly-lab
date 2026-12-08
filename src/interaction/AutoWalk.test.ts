import { describe, expect, it } from "vitest";
import { AutoWalk } from "./AutoWalk";

describe("walking to a seed", () => {
  it("walks toward the target and stops on arrival despite different elevations", () => {
    const walk = new AutoWalk();
    walk.start({ x: 5, y: 0, z: 174 }, 0);
    expect(walk.push({ x: 0, y: 0, z: 174 }, 50)?.x).toBeGreaterThan(0);
    expect(walk.push({ x: 5, y: 0, z: 175 }, 100)).toBeNull();
    expect(walk.active).toBe(false);
  });
  it("gives up when blocked and can be cancelled by manual input", () => {
    const walk = new AutoWalk();
    const from = { x: 0, y: 0, z: 174 };
    walk.start({ x: 5, y: 0, z: 174 }, 0);
    walk.push(from, 0);
    expect(walk.push(from, 5100)).toBeNull();
    walk.start({ x: 5, y: 0, z: 174 }, 5200);
    walk.cancel();
    expect(walk.push(from, 5300)).toBeNull();
  });
});
