import { describe, expect, it } from "vitest";
import { NOTE_TEST_SPACING, SharedWorld, isSharedSnapshot } from "./SharedWorld";
import { decodeSnapshot, encodeSnapshot } from "./snapshotCodec";
import { PIANO_KEYS } from "./piano";
import {
  HAND_SPREAD, KEYBOARD_LAYOUT, TUNES, gapAfter, keysOf, morselsOf, tuneById,
  tuneSpan,
} from "./tunes";
import { MOON_SPHERE_RADIUS } from "../world/moon";
import { spherePartition } from "./partition";
import { HOME_ROOM, above, eatSomething, settle } from "./roundTesting";

/** How long the whole keyboard is, end to end, in units. */
const NOTE_TEST_SPAN = (PIANO_KEYS - 1) * NOTE_TEST_SPACING;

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

    expect(world.layTest("one")).toBe(PIANO_KEYS);

    const notes = notesOn(world);
    expect(new Set(notes).size).toBe(PIANO_KEYS);
    expect([...notes].sort((a, b) => a - b))
      .toEqual(Array.from({ length: PIANO_KEYS }, (_, key) => key));
  });

  it("lays them in one line, in order, climbing as the player walks east", () => {
    // The point of a line rather than a ring: a key heard out of place says
    // which key it was. The keyboard is longer than a room, so this is the
    // whole floor rather than one room's payload.
    for (const at of [above(0, 0, 2), above(-2.6, 2.6, 2), above(-40, 170, 2)]) {
      const world = new SharedWorld();
      world.setView("one", at);
      world.layTest("one");

      const pieces = [...world.snapshot().pieces].sort((a, b) => a.note - b.note);
      expect(pieces.length).toBe(PIANO_KEYS);

      const from = pieces[0];
      const along = pieces.map((piece) => Math.hypot(
        piece.x - from.x, piece.y - from.y, piece.z - from.z,
      ));

      // Each key further from the bottom one than the key below it, and by
      // about the spacing: a line, in order, not a heap in note order.
      for (let key = 1; key < pieces.length; key++) {
        expect(along[key], `key ${key}`).toBeGreaterThan(along[key - 1]);
      }
      // Straight-line across a ball bends a little; over a hundred units of
      // a one-hundred-and-seventy-unit ball that is a few units of chord.
      expect(along[PIANO_KEYS - 1]).toBeGreaterThan(0.85 * NOTE_TEST_SPAN);
      expect(along[PIANO_KEYS - 1]).toBeLessThan(NOTE_TEST_SPAN);
    }
  });

  it("walks the line downhill when it is laid back to front", () => {
    // The same eighty-eight, the other way round: east now falls instead of
    // climbing. A retrograde and not a mirror - for a tune this reverses
    // the rhythm with the notes, because the gap after a note is that
    // note's own length and travels with it.
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));

    expect(world.layTest("one", KEYBOARD_LAYOUT, true)).toBe(PIANO_KEYS);
    expect(world.testLaidFor("one")).toEqual({ what: KEYBOARD_LAYOUT, back: true });

    const pieces = [...world.snapshot().pieces].sort((a, b) => a.note - b.note);
    const top = pieces[pieces.length - 1];
    const along = pieces.map((piece) => Math.hypot(
      piece.x - top.x, piece.y - top.y, piece.z - top.z,
    ));

    // Measured from the highest key: every key below it is further away
    // than the key above it, which is the line turned round.
    for (let key = pieces.length - 2; key >= 0; key--) {
      expect(along[key], `key ${key}`).toBeGreaterThan(along[key + 1]);
    }
    expect(along[0]).toBeGreaterThan(0.85 * NOTE_TEST_SPAN);
  });

  it("turns a tune round with its rhythm, and forgets it was turned", () => {
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));

    const tune = tuneById("ode")!;
    world.layTest("one", "ode", true);

    const laid = world.snapshot().pieces;
    const first = tune.notes[tune.notes.length - 1];

    // The tune's last note is the first one down now, bass and all.
    expect(laid.slice(0, keysOf(first).length).map((piece) => piece.note).sort())
      .toEqual([...keysOf(first)].sort());

    // And the mode forgets the direction when it is turned off.
    world.endTest("one");
    expect(world.testLaidFor("one")).toBeNull();
  });

  it("gives each room the part of the line it holds, and all of it in all", () => {
    // A line this long is several rooms, so a player walks into the rest of
    // it. What matters is that no key is lost between the rooms.
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.layTest("one");

    const rooms = spherePartition();
    const keys = new Set(world.snapshot().pieces.map((piece) => piece.note));
    expect(keys.size).toBe(PIANO_KEYS);

    const held = new Set<string>();
    for (const piece of world.snapshot().pieces) held.add(rooms.keyOf(piece));
    expect(held.size).toBeGreaterThan(1);

    const sent = new Set<number>();
    for (const [, payload] of world.snapshotsByCell([...held])) {
      for (const piece of (payload as ReturnType<SharedWorld["snapshot"]>).pieces) {
        sent.add(piece.note);
      }
    }
    expect(sent.size).toBe(PIANO_KEYS);
  });

  it("spaces them so they are eaten one at a time", () => {
    // A jelly eats from its own width plus the morsel's, which is under a
    // unit. Morsels closer together than that go down in handfuls and the
    // notes come out as a chord nobody asked for.
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.layTest("one");

    for (const away of nearest(world)) expect(away).toBeGreaterThan(1);
  });

  it("lays them on the ground, whatever height the ground is", () => {
    const hill = (x: number, _y: number, z: number) =>
      MOON_SPHERE_RADIUS + 6 * Math.sin(Math.atan2(x, z));
    const world = new SharedWorld({ ground: hill });
    world.setView("one", above(0, 70, 2));
    world.layTest("one");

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

    world.layTest("one");
    const first = world.snapshot().pieces.length;
    world.layTest("one");

    expect(world.snapshot().pieces.length).toBe(first);
  });

  it("sweeps the rooms' own food away and stops them growing more", () => {
    // What is on the floor has to be what the test laid. A morsel of the
    // room's own between two notes of a tune sounds as part of it, and
    // then a tune that came out wrong says nothing about anything.
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.setWatchedCells([HOME_ROOM]);
    world.advance(1 / 60);

    expect(world.snapshot().pieces.length).toBeGreaterThan(0);
    expect(world.testLaid).toBeNull();

    world.layTest("one");
    expect(world.testLaid).toBe(KEYBOARD_LAYOUT);
    expect(world.snapshot().pieces.length).toBe(PIANO_KEYS);

    // And it stays that way: time passing does not put the floor back.
    for (let step = 0; step < 600; step++) world.advance(1 / 60);
    expect(world.snapshot().pieces.length).toBe(PIANO_KEYS);
  });

  it("gives the rooms their floors back when the test is let go", () => {
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.setWatchedCells([HOME_ROOM]);
    world.advance(1 / 60);
    expect(world.snapshot().pieces.length).toBeGreaterThan(0);

    world.layTest("one");
    expect(world.endTest()).toBe(PIANO_KEYS);
    expect(world.testLaid).toBeNull();
    // The keyboard goes with the mode.
    expect(world.snapshot().pieces.length).toBe(0);

    // And the rooms stock again. The one that was swept does not fill back
    // at once - a room grows its floor back on its own clock, a morsel at a
    // time - so what says stocking is running again is a room arrived at
    // now, which lays its first floor the moment it is looked at.
    const far = spherePartition().keyOf({ x: 0, y: 0, z: -MOON_SPHERE_RADIUS });
    world.setWatchedCells([far]);
    world.advance(1 / 60);

    expect(world.snapshot().pieces.length).toBeGreaterThan(0);
  });

  it("sends a payload the page will accept, keyboard and all", () => {
    // What the old limit of sixty-four morsels did: a payload over it was
    // thrown away whole by the page's check, and the room froze rather than
    // drawing fewer morsels. A limit on how much is drawn must not be a
    // limit on what is read.
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.setWatchedCells([HOME_ROOM]);
    world.advance(1 / 60);
    world.layTest("one");

    const whole = world.snapshot();
    // Over the old limit of sixty-four, which is the point of the test.
    expect(whole.pieces.length).toBeGreaterThan(64);
    expect(isSharedSnapshot(whole)).toBe(true);

    // And over the wire, where the count is two bytes and the same check
    // runs on the far side.
    const back = decodeSnapshot(encodeSnapshot(whole));
    expect(back).not.toBeNull();
    expect(back!.pieces.length).toBe(whole.pieces.length);
    expect(isSharedSnapshot(back)).toBe(true);

    // The room's own payload goes through as well, keyboard and floor.
    const payload = world.snapshotsByCell([HOME_ROOM]).get(HOME_ROOM);
    expect(isSharedSnapshot(payload)).toBe(true);
  });

  it("can be eaten, and what is eaten does not come back", () => {
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.addJelly("one");
    settle(world, 1);

    world.layTest("one");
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

describe("laying out a tune", () => {
  const tune = TUNES[0];
  const morsels = morselsOf(tune);

  /** Where each note's morsels are, the melody's first. */
  function byNote(world: SharedWorld) {
    const places = placesOn(world);
    const groups: { x: number; y: number; z: number }[][] = [];
    let at = 0;

    for (const note of tune.notes) {
      const wide = keysOf(note).length;
      groups.push(places.slice(at, at + wide));
      at += wide;
    }

    return groups;
  }

  /**
   * How far apart two morsels are as the ground between them is walked.
   *
   * Morsels float a little over the floor, so measuring from one to the other
   * reads a hair long - the arc at their height, not at the walker's. Both are
   * dropped to the surface first, which is where the pace the rhythm asks for
   * is walked.
   */
  const apart = (
    one: { x: number; y: number; z: number }, other: { x: number; y: number; z: number },
  ) => {
    const onGround = (at: { x: number; y: number; z: number }) => {
      const out = Math.hypot(at.x, at.y, at.z) / MOON_SPHERE_RADIUS;

      return { x: at.x / out, y: at.y / out, z: at.z / out };
    };
    const first = onGround(one);
    const second = onGround(other);

    return Math.hypot(first.x - second.x, first.y - second.y, first.z - second.z);
  };

  it("puts out one morsel for each note of it, in the tune's own order", () => {
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));

    expect(world.layTest("one", tune.id)).toBe(morsels);
    expect(world.testLaid).toBe(tune.id);
    // In the order they were laid, which is the order of the tune: a
    // morsel's note is chosen here rather than drawn from its id.
    expect(notesOn(world)).toEqual(tune.notes.flatMap(keysOf));
  });

  it("spaces them by the rhythm, so walking at a pace plays it in time", () => {
    // The morsels have no clock: the sound is struck when one is eaten, so
    // the only place the rhythm can live is the distance between them.
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.layTest("one", tune.id);

    const melody = byNote(world).map((group) => group[0]);
    const gaps = melody.slice(1).map((one, i) => apart(one, melody[i]));

    for (let i = 0; i < gaps.length; i++) {
      expect(gaps[i], `note ${i}`).toBeCloseTo(gapAfter(tune.notes[i].beats), 2);
    }
    // A half note is twice the walk of a quarter, which is the whole point.
    expect(Math.max(...gaps)).toBeGreaterThan(1.9 * Math.min(...gaps));
    // End to end, as the list the page shows says it is.
    const span = apart(melody[0], melody[melody.length - 1]);
    expect(span).toBeGreaterThan(0.9 * tuneSpan(tune));
    expect(span).toBeLessThanOrEqual(tuneSpan(tune));
  });

  it("puts the left hand across the line, not along it", () => {
    // Distance along the line is time; distance across it is not. A chord
    // has to be within one pass of a jelly, which is about a unit wide, or
    // it is rolled or missed instead of struck.
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.layTest("one", tune.id);

    const groups = byNote(world);
    const chords = groups.filter((group) => group.length > 1);
    expect(chords.length).toBeGreaterThan(0);

    for (const group of chords) {
      for (const other of group.slice(1)) {
        expect(apart(group[0], other)).toBeLessThan(1);
        expect(apart(group[0], other)).toBeCloseTo(HAND_SPREAD, 2);
      }
    }

    // And one note's handful is clear of the next note's, so the chords
    // are still eaten one after another.
    for (let at = 1; at < groups.length; at++) {
      const nearest = Math.min(...groups[at].flatMap(
        (one) => groups[at - 1].map((before) => apart(one, before)),
      ));

      expect(nearest, `note ${at}`).toBeGreaterThan(1);
    }
  });

  it("swaps one test for another rather than piling them up", () => {
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));

    world.layTest("one");
    world.layTest("one", tune.id);

    expect(world.snapshot().pieces.length).toBe(morsels);
    expect(world.testLaid).toBe(tune.id);
  });

  it("says no to a layout it does not know, and lays nothing", () => {
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));

    expect(world.layTest("one", "no-such-tune")).toBe(-1);
    expect(world.testLaid).toBeNull();
    expect(world.snapshot().pieces.length).toBe(0);
  });
});

describe("a tune is laid in a place, not over the whole Moon", () => {
  /** How many morsels lie in the room this client is looking at. */
  function morselsHere(world: SharedWorld, token: string): number {
    const key = world.cellKeyOf(token);
    const rooms = spherePartition();

    return world.snapshot().pieces
      .filter((piece) => rooms.keyOf(piece) === key).length;
  }

  it("leaves the floor of a room on the other side of the Moon alone", () => {
    // Two players, far apart. One lays a tune; the other should not notice
    // (the user's report - play mode swept everybody's floor away).
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.setView("two", above(-40, 170, 2));
    world.addJelly("two");
    world.advance(1);

    const theirs = morselsHere(world, "two");
    expect(theirs).toBeGreaterThan(0);

    expect(world.layTest("one", "ode")).toBeGreaterThan(0);
    world.advance(1);

    // Their room still has its own food, and no note of somebody else's
    // tune has turned up in it.
    expect(morselsHere(world, "two")).toBe(theirs);
    expect(world.testLaidFor("two")).toBeNull();
    expect(world.testLaidFor("one")).toEqual({ what: "ode", back: false });
  }, 20000);

  it("keeps growing food in that room while the tune is out", () => {
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.setView("two", above(-40, 170, 2));
    world.addJelly("two");
    world.advance(1);

    world.layTest("one", "ode");
    // Eating over there is answered the way it always was: the room that
    // is not staged goes on stocking itself.
    const before = morselsHere(world, "two");
    expect(before).toBeGreaterThan(0);
    world.advance(5);
    expect(morselsHere(world, "two")).toBeGreaterThan(0);
  }, 20000);

  it("takes away only the tune that this player laid", () => {
    const world = new SharedWorld();
    world.setView("one", above(0, 0, 2));
    world.setView("two", above(-40, 170, 2));

    world.layTest("one", "ode");
    world.layTest("two", "ode");
    const both = world.snapshot().pieces.length;

    const gone = world.endTest("one");
    expect(gone).toBeGreaterThan(0);
    // The other player's tune is still on the floor, note for note.
    expect(world.testLaidFor("two")).toEqual({ what: "ode", back: false });
    expect(world.snapshot().pieces.length).toBeLessThan(both);
    expect(world.testLaidFor("one")).toBeNull();
  }, 20000);
});
