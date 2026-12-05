import { describe, expect, it } from "vitest";
import { SharedWorld, isSharedSnapshot, type SharedSnapshot } from "./SharedWorld";
import { mergeSnapshot } from "./snapshotMerge";
import { decodeSnapshot, encodeSnapshot } from "./snapshotCodec";
import { Rooms } from "./Rooms";
import { HOME_ROOM } from "./roundTesting";
import { createWorldBounds, DEFAULT_WORLD_BOUNDS } from "../physics/WorldBounds";
import { MOON_SPHERE_RADIUS } from "../world/moon";

/**
 * A world where the near ring is much shorter than the whole of sight.
 *
 * Forty units of sight is two or three rooms each way, and one morsel to a
 * room so that the whole of it still fits in one message: what this is for
 * is the near ring, not how much a room holds.
 */
function tieredWorld(): SharedWorld {
  return new SharedWorld({
    bounds: createWorldBounds(MOON_SPHERE_RADIUS + 24, {
      walls: false, interestRadius: 40, nearRadius: 2,
    }),
    rooms: new Rooms({ random: () => 0 }),
    random: spread(),
  });
}

/** Scatters the morsels the same way every run, rather than piling them up. */
function spread(): () => number {
  let seed = 7;
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

const middle = HOME_ROOM;

describe("what goes out every message and what goes out every fourth", () => {
  it("leaves the far ring out of a near message, and says it did", () => {
    const world = tieredWorld();
    world.addJelly("mine");

    const [whole] = [...world.snapshotsByCell([middle]).values()];
    const [near] = [...world.snapshotsByCell([middle], true).values()];

    expect(whole.near).toBeUndefined();
    expect(near.near).toBe(true);
    // The morsels are scattered across a world 800 wide; the jelly is at the
    // middle, where the near ring is.
    expect(near.pieces.length).toBeLessThan(whole.pieces.length);
    expect(near.bodies).toHaveLength(1);
  });

  it("sends complete messages in a room with no far ring", () => {
    const world = new SharedWorld({ random: () => 0.5 });
    world.addJelly("mine");
    expect(DEFAULT_WORLD_BOUNDS.nearRadius).toBe(DEFAULT_WORLD_BOUNDS.interestRadius);

    const [near] = [...world.snapshotsByCell([middle], true).values()];
    const [whole] = [...world.snapshotsByCell([middle]).values()];

    // Nothing to leave out, so nothing says it was left out: an older viewer
    // reading this room sees exactly what it always did.
    expect(near.near).toBeUndefined();
    expect(near.bodies).toHaveLength(whole.bodies.length);
    expect(near.pieces).toHaveLength(whole.pieces.length);
  });
});

describe("putting a near message back together", () => {
  const far = (): SharedSnapshot => {
    const world = tieredWorld();
    world.addJelly("mine");
    return [...world.snapshotsByCell([middle]).values()][0];
  };

  it("keeps what the message did not mention", () => {
    const whole = far();
    const near: SharedSnapshot = {
      ...whole,
      sequence: whole.sequence + 1,
      near: true,
      pieces: whole.pieces.slice(0, 1),
      bodies: [],
    };

    const merged = mergeSnapshot(whole, near);

    expect(merged.pieces).toHaveLength(whole.pieces.length);
    expect(merged.bodies).toHaveLength(whole.bodies.length);
    expect(merged.sequence).toBe(near.sequence);
    expect(isSharedSnapshot(merged)).toBe(true);
  });

  it("takes a complete message as the whole truth, removals and all", () => {
    const whole = far();
    const emptied: SharedSnapshot = { ...whole, sequence: whole.sequence + 1, bodies: [] };

    const merged = mergeSnapshot(whole, emptied);

    // Without this a jelly that left would be drawn for ever.
    expect(merged.bodies).toEqual([]);
  });

  it("prefers what the message does say about a body it mentions", () => {
    const whole = far();
    const moved = { ...whole.bodies[0], fed: whole.bodies[0].fed + 3 };
    const near: SharedSnapshot = { ...whole, near: true, bodies: [moved] };

    const merged = mergeSnapshot(whole, near);

    expect(merged.bodies).toHaveLength(1);
    expect(merged.bodies[0].fed).toBe(moved.fed);
  });

  it("carries nothing over from a room that has restarted", () => {
    const whole = far();
    const restarted: SharedSnapshot = {
      ...whole, epoch: whole.epoch + 1, near: true, bodies: [], pieces: [],
    };

    expect(mergeSnapshot(whole, restarted).bodies).toEqual([]);
  });

  it("has nothing to carry over on the first message", () => {
    const first: SharedSnapshot = { ...far(), near: true };

    expect(mergeSnapshot(null, first).bodies).toHaveLength(1);
  });
});

describe("the near flag on the wire", () => {
  it("survives the trip as bytes", () => {
    const world = tieredWorld();
    world.addJelly("mine");
    const [near] = [...world.snapshotsByCell([middle], true).values()];

    const copy = decodeSnapshot(encodeSnapshot(near));

    expect(copy?.near).toBe(true);
    expect(decodeSnapshot(encodeSnapshot({ ...near, near: undefined }))?.near).toBeUndefined();
  });
});
