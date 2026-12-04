import { describe, expect, it } from "vitest";
import { viewToReport } from "./cameraFollow";
import { AOI_CELL_SIZE } from "./aoi";

const HERE = { x: 0, z: 0 };
const NEXT_ROOM = { x: AOI_CELL_SIZE, z: 0 };

describe("which place the room is told this client is at", () => {
  it("is the jelly's, not the camera's", () => {
    // Not the camera's: a jelly quicker than the quarter second between one
    // report and the next would leave the room being sent, and then nothing
    // on screen knows where it went.
    expect(viewToReport(HERE, NEXT_ROOM)).toEqual(NEXT_ROOM);
  });

  it("is the camera's while this client has no jelly", () => {
    expect(viewToReport(HERE, null)).toEqual(HERE);
    expect(viewToReport(HERE, { x: Number.NaN, z: 0 })).toEqual(HERE);
  });
});
