import { describe, expect, it } from "vitest";
import {
  PAN_STEP, TURN_STEP, ZOOM_STEP, pannedTarget, turnedPlace, zoomedDistance,
} from "./cameraMoves";

describe("zooming by a tap", () => {
  const limits = { least: 2, most: 20 };

  it("multiplies the distance rather than adding to it", () => {
    expect(zoomedDistance(8, ZOOM_STEP, limits)).toBeCloseTo(10, 6);
    expect(zoomedDistance(8, 1 / ZOOM_STEP, limits)).toBeCloseTo(6.4, 6);
  });

  it("stops at the limits the scene allows", () => {
    expect(zoomedDistance(19, 4, limits)).toBe(20);
    expect(zoomedDistance(2.1, 0.1, limits)).toBe(2);
    // Limits the wrong way round are still limits.
    expect(zoomedDistance(8, 4, { least: 20, most: 2 })).toBe(20);
  });

  it("leaves nonsense alone instead of putting the camera nowhere", () => {
    expect(zoomedDistance(8, Number.NaN, limits)).toBe(8);
    expect(zoomedDistance(8, 0, limits)).toBe(8);
    expect(zoomedDistance(8, -2, limits)).toBe(8);
  });
});

describe("turning by a tap", () => {
  it("swings the camera around what it watches, keeping its distance", () => {
    const place = turnedPlace({ x: 0, z: 10 }, { x: 0, z: 0 }, Math.PI / 2);

    expect(place.x).toBeCloseTo(-10, 6);
    expect(place.z).toBeCloseTo(0, 6);
  });

  it("turns around the thing watched, not around the middle of the world", () => {
    const place = turnedPlace({ x: 100, z: 10 }, { x: 100, z: 0 }, Math.PI);

    expect(place.x).toBeCloseTo(100, 6);
    expect(place.z).toBeCloseTo(-10, 6);
  });

  it("comes back to where it started after a whole turn of taps", () => {
    let place = { x: 0, z: 10 };
    for (let tap = 0; tap < (2 * Math.PI) / TURN_STEP; tap++) {
      place = turnedPlace(place, { x: 0, z: 0 }, TURN_STEP);
    }

    expect(place.x).toBeCloseTo(0, 6);
    expect(place.z).toBeCloseTo(10, 6);
  });

  it("leaves the camera where it is on nonsense", () => {
    expect(turnedPlace({ x: 3, z: 4 }, { x: 0, z: 0 }, Number.NaN)).toEqual({ x: 3, z: 4 });
  });
});

describe("panning by a tap", () => {
  it("moves the view the way the arrow points on screen", () => {
    // Facing along -z, which is up the screen.
    const ahead = pannedTarget({ x: 0, z: 0 }, { x: 0, z: -1 }, { right: 0, ahead: PAN_STEP });
    expect(ahead).toEqual({ x: 0, z: -PAN_STEP });

    const right = pannedTarget({ x: 0, z: 0 }, { x: 0, z: -1 }, { right: PAN_STEP, ahead: 0 });
    expect(right.x).toBeCloseTo(PAN_STEP, 6);
    expect(right.z).toBeCloseTo(0, 6);
  });

  it("means the same thing after the camera has turned", () => {
    // Facing along +x: the screen's right is now the world's +z.
    const right = pannedTarget({ x: 0, z: 0 }, { x: 1, z: 0 }, { right: PAN_STEP, ahead: 0 });

    expect(right.x).toBeCloseTo(0, 6);
    expect(right.z).toBeCloseTo(PAN_STEP, 6);
  });

  it("takes the direction as a direction, however long it is given", () => {
    const far = pannedTarget({ x: 0, z: 0 }, { x: 0, z: -40 }, { right: 0, ahead: PAN_STEP });

    expect(far.z).toBeCloseTo(-PAN_STEP, 6);
  });

  it("stays put when there is no direction, or no sensible step", () => {
    expect(pannedTarget({ x: 2, z: 3 }, { x: 0, z: 0 }, { right: 1, ahead: 1 }))
      .toEqual({ x: 2, z: 3 });
    expect(pannedTarget({ x: 2, z: 3 }, { x: 0, z: -1 }, { right: Number.NaN, ahead: 1 }))
      .toEqual({ x: 2, z: 3 });
  });
});
