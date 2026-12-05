import { describe, expect, it } from "vitest";
import { viewToReport } from "./cameraFollow";
import { SPHERE_CELL_SIZE } from "./sphereCells";
import { MOON_SPHERE_RADIUS } from "../world/moon";

const HERE = { x: 0, y: 0, z: MOON_SPHERE_RADIUS };
const NEXT_ROOM = { x: SPHERE_CELL_SIZE, y: 0, z: MOON_SPHERE_RADIUS };

describe("which place the room is told this client is at", () => {
  it("is the jelly's, not the camera's", () => {
    // Not the camera's: a jelly quicker than the quarter second between one
    // report and the next would leave the room being sent, and then nothing
    // on screen knows where it went.
    expect(viewToReport(HERE, NEXT_ROOM)).toEqual(NEXT_ROOM);
  });

  it("is the camera's while this client has no jelly", () => {
    expect(viewToReport(HERE, null)).toEqual(HERE);
    expect(viewToReport(HERE, { x: Number.NaN, y: 0, z: 0 })).toEqual(HERE);
  });
});
