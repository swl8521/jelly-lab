import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { cellKeyOf } from "./aoi";

/** What is on this room's floor, as places and worths. */
function floorOf(world: SharedWorld, at: { x: number; z: number }) {
  const seen = [...world.snapshotsByCell([cellKeyOf(at.x, at.z)]).values()][0];
  return seen.pieces
    .map((piece) => `${piece.id}:${piece.x.toFixed(3)},${piece.z.toFixed(3)}:${piece.tier}`)
    .sort();
}

/** Looks into this room, which is what makes it the one being stocked. */
function visit(world: SharedWorld, at: { x: number; z: number }): void {
  world.setView("mine", at);
  world.setWatchedCells([cellKeyOf(at.x, at.z)]);
}

describe("a room somebody comes back to", () => {
  it("has the same food on its floor as when they left", () => {
    const world = new SharedWorld();
    const here = { x: 0, z: 0 };
    const away = { x: 200, z: 200 };

    visit(world, here);
    const left = floorOf(world, here);

    visit(world, away);
    visit(world, here);

    // What you left is still there: that is what makes it a room rather
    // than a floor that is scattered afresh whenever somebody looks.
    expect(floorOf(world, here)).toEqual(left);
  });

  it("does not count walking away as the floor being picked clean", () => {
    // Taking morsels off the list because nobody is watching looked exactly
    // like them being eaten, and the room grew them back one every five
    // minutes: a room you stepped out of was bare when you stepped back in.
    const clock = { ms: 1000 };
    const world = new SharedWorld({ now: () => clock.ms });
    const here = { x: 0, z: 0 };

    visit(world, here);
    const left = floorOf(world, here);

    visit(world, { x: 16, z: 0 });
    clock.ms += 60 * 1000;
    visit(world, here);

    expect(floorOf(world, here)).toEqual(left);
    expect(left.length).toBeGreaterThan(0);
  });

  it("is missing what was eaten there, and grows that back slowly", () => {
    const clock = { ms: 1000 };
    const world = new SharedWorld({ now: () => clock.ms });
    const here = { x: 0, z: 0 };
    visit(world, here);
    const internal = world as unknown as {
      pieces: { pieces: readonly { id: number }[]; collect(): unknown };
      restock(): void;
    };

    // One morsel off the floor, the way eating takes it.
    const before = floorOf(world, here).length;
    const live = internal.pieces as unknown as { pieces: { id: number }[] };
    live.pieces.splice(0, 1);
    internal.restock();

    expect(floorOf(world, here)).toHaveLength(before - 1);

    // Still short a minute later, back to full five minutes after it went.
    clock.ms += 60 * 1000;
    internal.restock();
    expect(floorOf(world, here)).toHaveLength(before - 1);

    clock.ms += 5 * 60 * 1000;
    internal.restock();
    expect(floorOf(world, here)).toHaveLength(before);
  });

  it("keeps each room's own floor, not one floor moved about", () => {
    const world = new SharedWorld();
    const here = { x: 0, z: 0 };
    const next = { x: 16, z: 0 };

    visit(world, here);
    const mine = floorOf(world, here);
    visit(world, next);
    const theirs = floorOf(world, next);
    visit(world, here);

    expect(floorOf(world, here)).toEqual(mine);
    expect(theirs).not.toEqual(mine);
    visit(world, next);
    expect(floorOf(world, next)).toEqual(theirs);
  });
});
