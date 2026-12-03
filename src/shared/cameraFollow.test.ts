import { describe, expect, it } from "vitest";
import { FOLLOW_SLACK, viewFollowing, viewToReport } from "./cameraFollow";
import { AOI_CELL_SIZE } from "./aoi";

const HERE = { x: 0, z: 0 };
const NEXT_ROOM = { x: AOI_CELL_SIZE, z: 0 };

describe("the camera keeping up with its own jelly", () => {
  it("goes to the room the jelly walked into", () => {
    expect(viewFollowing(HERE, NEXT_ROOM)).toEqual(NEXT_ROOM);
  });

  it("leaves the camera alone while the jelly is in this room", () => {
    // Inside one room the camera is the player's to aim. The room sends the
    // same world either way, so there is nothing to follow.
    expect(viewFollowing(HERE, { x: AOI_CELL_SIZE / 4, z: 1 })).toBeNull();
  });

  it("goes after a jelly that got away without leaving the room", () => {
    // A shove is an impulse: a flung jelly crosses a room long before it
    // crosses into the next one, and by then it is off the screen.
    const flung = { x: FOLLOW_SLACK + 1, z: 0 };

    expect(viewFollowing(HERE, flung)).toEqual(flung);
    // Just inside the slack is still the player's camera to aim.
    expect(viewFollowing(HERE, { x: FOLLOW_SLACK - 0.1, z: 0 })).toBeNull();
    // Diagonally too: it is a distance, not an axis.
    expect(viewFollowing(HERE, { x: FOLLOW_SLACK, z: FOLLOW_SLACK })).not.toBeNull();
  });

  it("has nothing to follow before this player has a jelly", () => {
    expect(viewFollowing(HERE, null)).toBeNull();
  });

  it("does not follow a jelly to nowhere", () => {
    expect(viewFollowing(HERE, { x: Number.NaN, z: 0 })).toBeNull();
    expect(viewFollowing(HERE, { x: Number.POSITIVE_INFINITY, z: 0 })).toBeNull();
  });

  it("follows it back again", () => {
    expect(viewFollowing(NEXT_ROOM, HERE)).toEqual(HERE);
  });
});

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
