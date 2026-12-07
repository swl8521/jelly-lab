import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { FLOW_SOFTNESS, FLOW_SPREAD, FLOW_YIELD } from "../physics/flowRecipe";

/**
 * How tall one body is, which is what flowing takes away.
 *
 * Measured out of the snapshot, because that is the room as everybody else
 * sees it - and measured along the body's own up, away from the Moon's
 * centre, because on a ball nothing useful is "along y": the home room
 * stands out along z, so a flattened body there is wide in y, not short.
 */
function height(world: SharedWorld, bodyId: string): number {
  const body = world.snapshot().bodies.find((one) => one.id === bodyId);
  if (!body) throw new Error(`No such body: ${bodyId}`);

  const spots: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < body.positions.length; i += 3) {
    spots.push({
      x: body.positions[i], y: body.positions[i + 1], z: body.positions[i + 2],
    });
  }

  const count = spots.length;
  const middle = spots.reduce(
    (all, one) => ({
      x: all.x + one.x / count, y: all.y + one.y / count, z: all.z + one.z / count,
    }),
    { x: 0, y: 0, z: 0 },
  );
  const out = Math.hypot(middle.x, middle.y, middle.z);
  const along = spots.map(
    (one) => (one.x * middle.x + one.y * middle.y + one.z * middle.z) / out,
  );

  return Math.max(...along) - Math.min(...along);
}

function run(world: SharedWorld, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) world.advance(1 / 60);
}

describe("what somebody in the room is made of", () => {
  it("should be jelly until they say otherwise", () => {
    const world = new SharedWorld();
    world.addJelly("mine");

    expect(world.formOf("mine")).toBe("jelly");
    expect(world.wallet("mine").form).toBe("jelly");
    expect(world.setForm("mine", "nonsense" as "blob")).toBe(false);
  });

  it("should turn one body to a blob and leave the room alone", () => {
    const world = new SharedWorld();
    const mine = world.addJelly("mine");
    const theirs = world.addJelly("theirs");
    run(world, 2);

    expect(world.setForm("mine", "blob")).toBe(true);
    expect(world.formOf("mine")).toBe("blob");
    expect(world.wallet("mine").form).toBe("blob");
    expect(world.wallet("theirs").form).toBe("jelly");
    run(world, 12);

    // A room with one blob in it is a room with one blob in it.
    expect(height(world, mine!)).toBeLessThan(height(world, theirs!) - 0.05);
  }, 30000);

  it("should put them back as a blob when their jelly is made again", () => {
    const world = new SharedWorld();
    world.addJelly("mine");
    const theirs = world.addJelly("theirs");
    world.setForm("mine", "blob");
    // Taken out and put back: travelling to another room does this, and so
    // does being pushed out by somebody arriving with the same id.
    world.removeJellies("mine");
    const again = world.addJelly("mine");
    expect(again).not.toBeNull();
    run(world, 14);

    expect(height(world, again!)).toBeLessThan(height(world, theirs!) - 0.05);
  }, 30000);

  it("should stand back up when they turn back into jelly", () => {
    const world = new SharedWorld();
    const mine = world.addJelly("mine");
    const theirs = world.addJelly("theirs");
    run(world, 12);

    const asJelly = height(world, mine!);
    world.setForm("mine", "blob");
    run(world, 12);
    expect(height(world, mine!)).toBeLessThan(asJelly - 0.05);

    world.setForm("mine", "jelly");
    run(world, 6);

    // Jelly again, and the flow is handed back: a body that has stopped
    // flowing stands as tall as one that never flowed, not as the puddle it
    // was last left as.
    expect(height(world, mine!)).toBeGreaterThan(asJelly - 0.05);
    expect(height(world, mine!)).toBeCloseTo(height(world, theirs!), 1);
  }, 30000);

  it("should forget the choice along with the client", () => {
    const world = new SharedWorld();
    world.addJelly("mine");
    world.setForm("mine", "blob");
    world.forget("mine");

    expect(world.formOf("mine")).toBe("jelly");
  });

  it("should hold the blob to the room's own recipe", () => {
    // One recipe for everybody, set up front: a client sends which shape it
    // wants, never how far a blob may flow. The yield is zero here - see the
    // constants - so what keeps a blob from running away is the spread.
    expect(FLOW_YIELD).toBe(0);
    expect(FLOW_SPREAD).toBeGreaterThan(1);
    expect(FLOW_SPREAD).toBeLessThan(3);
    // Soft enough to read as water, inside the range the lab's own sliders
    // allow for every compliance: see `complianceLimits`.
    expect(FLOW_SOFTNESS).toBeGreaterThan(1);
    expect(FLOW_SOFTNESS).toBeLessThanOrEqual(10);
  });
});
