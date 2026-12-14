import { describe, expect, it } from "vitest";
import { headingAt } from "./compass";
import { basisAt } from "../objects/MoonGlobe";
import { towards } from "../world/moon";

/** Standing on the equator at the prime meridian: the ground under Apollo 11. */
const here = towards(0, 0);
/** Well off the equator, where carrying a bearing about is not free. */
const far = towards(42, 137);

/** How far apart two bearings are, the short way round: 359.9 is next to 0. */
const apart = (one: number, two: number) => Math.abs(((one - two + 540) % 360) - 180);

describe("headingAt", () => {
  it("reads the four quarters off the ground's own north and east", () => {
    const basis = basisAt(here.x, here.y, here.z);
    expect(headingAt(here, basis.north)).toBeCloseTo(0, 6);
    expect(headingAt(here, basis.east)).toBeCloseTo(90, 6);
    expect(headingAt(here, { x: -basis.north.x, y: -basis.north.y, z: -basis.north.z })).toBeCloseTo(180, 6);
    expect(headingAt(here, { x: -basis.east.x, y: -basis.east.y, z: -basis.east.z })).toBeCloseTo(270, 6);
  });

  it("ignores how much of the view's up is sky", () => {
    const basis = basisAt(far.x, far.y, far.z);
    // A camera looking steeply down and one looking along the horizon face the
    // same way; only the share of up differs, and it must not count.
    const steep = { x: basis.north.x + basis.up.x * 0.2, y: basis.north.y + basis.up.y * 0.2, z: basis.north.z + basis.up.z * 0.2 };
    const flat = { x: basis.north.x * 0.1 + basis.up.x * 4, y: basis.north.y * 0.1 + basis.up.y * 4, z: basis.north.z * 0.1 + basis.up.z * 4 };
    expect(apart(headingAt(far, steep), 0)).toBeLessThan(1e-6);
    expect(apart(headingAt(far, flat), 0)).toBeLessThan(1e-6);
  });

  it("answers at all when the view's up is the ground's up", () => {
    const basis = basisAt(far.x, far.y, far.z);
    expect(headingAt(far, basis.up)).toBe(0);
  });
});
