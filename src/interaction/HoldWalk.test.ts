import { describe, expect, it } from "vitest";
import { HOLD_MS, HoldWalk, STILL_PIXELS } from "./HoldWalk";

describe("press and hold to walk", () => {
  it("should say nothing until the press has been held", () => {
    const hold = new HoldWalk();
    hold.down(1, 100, 200, 0);

    expect(hold.aimAt(0)).toBeNull();
    expect(hold.aimAt(HOLD_MS - 1)).toBeNull();
    expect(hold.aimAt(HOLD_MS)).toEqual({ x: 100, y: 200 });
  });

  it("should steer once it is walking, however far the finger goes", () => {
    const hold = new HoldWalk();
    hold.down(1, 100, 200, 0);
    hold.move(1, 110, 205, 100);
    hold.move(1, 400, 500, HOLD_MS + 50);

    expect(hold.aimAt(HOLD_MS + 50)).toEqual({ x: 400, y: 500 });
  });

  it("should give the press up to the view when it moves first", () => {
    const hold = new HoldWalk();
    hold.down(1, 100, 200, 0);
    // A drag, not a hold: this is somebody turning the room.
    hold.move(1, 100 + STILL_PIXELS + 1, 200, 50);

    expect(hold.aimAt(HOLD_MS + 500)).toBeNull();

    // And it does not become a walk by waiting. The next press is a fresh
    // chance.
    hold.up(1);
    hold.down(1, 10, 20, 1000);
    expect(hold.aimAt(1000 + HOLD_MS)).toEqual({ x: 10, y: 20 });
  });

  it("should allow a small wobble, which is what a finger does", () => {
    const hold = new HoldWalk();
    hold.down(1, 100, 200, 0);
    hold.move(1, 100 + STILL_PIXELS - 1, 200, 50);

    expect(hold.aimAt(HOLD_MS)).not.toBeNull();
  });

  it("should stop on the way up, and ignore another pointer's", () => {
    const hold = new HoldWalk();
    hold.down(1, 100, 200, 0);
    hold.up(2);
    expect(hold.aimAt(HOLD_MS)).not.toBeNull();

    hold.up(1);
    expect(hold.aimAt(HOLD_MS)).toBeNull();
  });

  it("should give up on a second finger rather than follow it", () => {
    const hold = new HoldWalk();
    hold.down(1, 100, 200, 0);
    // Two fingers is a gesture on the view: pinching, or turning it round.
    hold.down(2, 300, 400, 10);

    expect(hold.aimAt(HOLD_MS)).toBeNull();
  });

  it("should let go when something else takes the press", () => {
    const hold = new HoldWalk();
    hold.down(1, 100, 200, 0);
    hold.release();

    expect(hold.aimAt(HOLD_MS)).toBeNull();
  });
});
