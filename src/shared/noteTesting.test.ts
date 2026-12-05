import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { PIANO_KEYS } from "./piano";
import { MOON_SPHERE_RADIUS } from "../world/moon";
import { spherePartition } from "./partition";
import { HOME_ROOM, above, eatSomething, settle } from "./roundTesting";

/** The notes of every morsel on the floor, in the order they were laid. */
function notesOn(world: SharedWorld): number[] {
  return world.snapshot().pieces.map((piece) => piece.note);
}

function placesOn(world: SharedWorld) {
  return world.snapshot().pieces.map(({ x, y, z }) => ({ x, y, z }));
}

/** How far each morsel is from the nearest other one. */
function nearest(world: SharedWorld): number[] {
  const places = placesOn(world);

  return places.map((one, i) => Math.min(...places
    .filter((_, other) => other !== i)
    .map((other) => Math.hypot(other.x - one.x, other.y - one.y, other.z - one.z))));
}

describe("laying out the whole keyboard", () => {
  it("puts out one morsel of every key of the piano", () => {
    // The point of it. A morsel's note comes from its id, so a floor the
    // room grew on its own offers whatever notes it happened to offer: a
    // note that never sounds cannot be told from one that never came up.
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));

    expect(world.layEveryNote("one")).toBe(PIANO_KEYS);

    const notes = notesOn(world);
    expect(new Set(notes).size).toBe(PIANO_KEYS);
    expect([...notes].sort((a, b) => a - b))
      .toEqual(Array.from({ length: PIANO_KEYS }, (_, key) => key));
  });

  it("keeps the whole keyboard inside the room, wherever the player stands", () => {
    // A room sends its own floor and three units past its edge, so a
    // keyboard laid round somebody standing at the edge would have a third
    // of its keys off the end of what that player is sent.
    const rooms = spherePartition();

    for (const at of [above(0, 0, 2), above(-2.6, 2.6, 2), above(-80, 170, 2)]) {
      const world = new SharedWorld();
      world.setView("one", at);
      world.layEveryNote("one");

      const key = rooms.keyOf(at);
      expect(world.snapshot().pieces.length).toBe(PIANO_KEYS);

      for (const place of placesOn(world)) {
        expect(rooms.keyOf(place), `${key}: ${place.x},${place.y},${place.z}`)
          .toBe(key);
      }
      // And near enough to walk to from the middle of that room.
      const middle = rooms.centreOf(key);
      for (const place of placesOn(world)) {
        expect(Math.hypot(
          place.x - middle.x, place.y - (middle.y ?? 0), place.z - middle.z,
        )).toBeLessThan(8);
      }
    }
  });

  it("spaces them so they are eaten one at a time", () => {
    // A jelly eats from its own width plus the morsel's, which is under a
    // unit. Morsels closer together than that go down in handfuls and the
    // notes come out as a chord nobody asked for.
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.layEveryNote("one");

    for (const away of nearest(world)) expect(away).toBeGreaterThan(1);
  });

  it("lays them on the ground, whatever height the ground is", () => {
    const hill = (x: number, _y: number, z: number) =>
      MOON_SPHERE_RADIUS + 6 * Math.sin(Math.atan2(x, z));
    const world = new SharedWorld({ ground: hill });
    world.setView("one", above(0, 70, 2));
    world.layEveryNote("one");

    for (const place of placesOn(world)) {
      const over = Math.hypot(place.x, place.y, place.z)
        - hill(place.x, place.y, place.z);

      expect(over, `${place.x},${place.y},${place.z}`).toBeGreaterThan(0);
      expect(over).toBeLessThan(1);
    }
  });

  it("gives a clean keyboard when pressed again, not a heap", () => {
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));

    world.layEveryNote("one");
    const first = world.snapshot().pieces.length;
    world.layEveryNote("one");

    expect(world.snapshot().pieces.length).toBe(first);
  });

  it("leaves the room's own floor to grow as it was going to", () => {
    // The hand-laid ones belong to no room. A room that counted them as its
    // floor would read itself as already grown and stop putting food out.
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.setWatchedCells([HOME_ROOM]);
    world.advance(1 / 60);

    const grown = world.snapshot().pieces.length;
    expect(grown).toBeGreaterThan(0);

    world.layEveryNote("one");
    expect(world.snapshot().pieces.length).toBe(grown + PIANO_KEYS);

    // And a tick later they are all still there: stocking steps over them.
    world.advance(1 / 60);
    expect(world.snapshot().pieces.length).toBe(grown + PIANO_KEYS);
  });

  it("can be eaten, and what is eaten does not come back", () => {
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.addJelly("one");
    settle(world, 1);

    world.layEveryNote("one");
    // By id rather than by count. The room goes on growing its own floor
    // while time passes, so the number of morsels on the floor says nothing
    // about what was eaten.
    const was = new Set(world.snapshot().pieces.map((piece) => piece.id));

    const eaten = eatSomething(world, "one");
    expect(eaten).not.toBeNull();
    expect(was.has(eaten!.id)).toBe(true);

    const standing = () => world.snapshot().pieces.filter((piece) => was.has(piece.id));
    expect(standing().length).toBeLessThan(was.size);
    expect(standing().some((piece) => piece.id === eaten!.id)).toBe(false);

    // And it does not come back: a hand-laid morsel is not a room's floor,
    // so nothing counts it as one and nothing puts it out again.
    for (let step = 0; step < 300; step++) world.advance(1 / 60);
    expect(standing().some((piece) => piece.id === eaten!.id)).toBe(false);
  });
});
