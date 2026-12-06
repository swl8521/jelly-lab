import { describe, expect, it } from "vitest";

import { nameAbove } from "./JellyNames";

describe("where a name floats", () => {
  it("is over the jelly, away from the Moon's middle", () => {
    // Straight out along one axis: the label is further from the centre
    // than the jelly it names, in the same direction.
    const at = nameAbove({ x: 0, y: 100, z: 0 }, 1);

    expect(at).not.toBeNull();
    expect(at!.y).toBeGreaterThan(100);
    expect(at!.x).toBeCloseTo(0, 6);
    expect(at!.z).toBeCloseTo(0, 6);
  });

  it("goes further up over a bigger jelly", () => {
    const small = nameAbove({ x: 0, y: 100, z: 0 }, 1);
    const big = nameAbove({ x: 0, y: 100, z: 0 }, 2);

    expect(big!.y).toBeGreaterThan(small!.y);
  });

  it("follows the surface rather than the sky", () => {
    // On the far side of the ball, "up" is the other way: a label that went
    // up the y axis everywhere would sink into the ground over there.
    const at = nameAbove({ x: 0, y: -100, z: 0 }, 1);

    expect(at!.y).toBeLessThan(-100);
  });

  it("is nowhere for a place or a size that is not one", () => {
    expect(nameAbove({ x: Number.NaN, y: 1, z: 1 }, 1)).toBeNull();
    expect(nameAbove({ x: 0, y: 100, z: 0 }, 0)).toBeNull();
    expect(nameAbove({ x: 0, y: 100, z: 0 }, Number.NaN)).toBeNull();
  });

  it("has somewhere to go even at the middle, where nothing stands", () => {
    const at = nameAbove({ x: 0, y: 0, z: 0 }, 1);

    expect(at).not.toBeNull();
    expect(at!.y).toBeGreaterThan(0);
  });
});
