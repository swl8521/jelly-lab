import { describe, expect, it } from "vitest";
import {
  BARE_WALK, BEAT_UNITS, HAND_SPREAD, KEYBOARD_LAYOUT, LEAST_GAP, TEST_LAYOUTS,
  TOP_WALK, TUNES, gapAfter, handOffsets, keysOf, layoutById, morselsOf,
  keyOfName, paceOf, tuneById, tuneSpan, written,
  COMPOSERS, KEYBOARD_MAKER, composerOf, layoutMatches,
} from "./tunes";
import { SCORED } from "./scoredTunes";
import { PIANO_KEYS, noteOf } from "./piano";
import { ROOM_OVERLAP } from "../physics/WorldBounds";

describe("writing a tune out by name", () => {
  it("reads a note's name as a key of the piano", () => {
    expect(keyOfName("A0")).toBe(0);
    expect(keyOfName("C4")).toBe(39);
    expect(keyOfName("C8")).toBe(PIANO_KEYS - 1);
    // Spelled either way, the same key: a tune is written in the key it is
    // in, and a piano has one note there whichever name it is given.
    expect(keyOfName("A#3")).toBe(keyOfName("Bb3"));
    expect(keyOfName("C#5")).toBe(keyOfName("Db5"));
  });

  it("throws on a name it cannot read, rather than guessing a key", () => {
    // A tune is typed out by hand, so a name that is not a note is a typo.
    // One that threw when the module loaded is one somebody fixes; one that
    // quietly became key zero is a wrong note nobody can find.
    expect(() => keyOfName("H4")).toThrow("Not a note");
    expect(() => keyOfName("C")).toThrow("Not a note");
    expect(() => keyOfName("")).toThrow("Not a note");
    expect(() => keyOfName("C9")).toThrow("Off the keyboard");
    expect(() => keyOfName("A-1")).toThrow("Off the keyboard");
    expect(() => written("C4~0")).toThrow("Not a length");
    expect(() => written("C4~fast")).toThrow("Not a length");
  });

  it("writes out a line of notes, their lengths and what is under them", () => {
    expect(written("C4 E4~2")).toEqual([
      { key: 39, beats: 1 }, { key: 43, beats: 2 },
    ]);
    // `&` is the left hand: beside the melody note, not after it.
    expect(written("G4&C3&E3~1.5")).toEqual([
      { key: 46, beats: 1.5, with: [27, 31] },
    ]);
    // Written across lines, which is how a tune is read.
    expect(written(`
      C4
      D4
    `)).toHaveLength(2);
  });
});

describe("how far apart a tune's morsels go", () => {
  it("is how far a jelly walks while the note is held", () => {
    expect(gapAfter(1)).toBe(BEAT_UNITS);
    expect(gapAfter(2)).toBe(2 * BEAT_UNITS);
    expect(gapAfter(0.5)).toBe(BEAT_UNITS / 2);
  });

  it("never closes to where two go down as one", () => {
    // A jelly eats from its own width plus the morsel's, under a unit. Two
    // morsels closer than that are a chord nobody wrote.
    expect(gapAfter(0.01)).toBe(LEAST_GAP);
    expect(gapAfter(0)).toBe(LEAST_GAP);
    expect(gapAfter(Number.NaN)).toBe(LEAST_GAP);
    expect(LEAST_GAP).toBeGreaterThan(1);
  });

  it("never leaves a hole a player cannot see across", () => {
    // A morsel comes into the snapshot `ROOM_OVERLAP` units away, so a gap
    // is bare ground for all but the last three units of it. Up to a dotted
    // half the line still reads as a line - Fur Elise's held A is the worst
    // of them, at three beats. A whole note is 11.2 units and does not: the
    // Fantaisie's middle section showed three morsels and nothing else, and
    // read as a tune that had stopped being laid.
    expect(3 * BEAT_UNITS).toBeGreaterThan(ROOM_OVERLAP);

    for (const tune of TUNES) {
      for (const note of tune.notes.slice(0, -1)) {
        expect(gapAfter(note.beats), tune.id).toBeLessThanOrEqual(3 * BEAT_UNITS);
      }
    }
  });

  it("leaves the shortest note of every tune wide enough on its own", () => {
    // Without the floor doing the work: a tune whose quick notes only clear
    // because they were clamped has lost its rhythm there.
    for (const tune of TUNES) {
      const shortest = Math.min(...tune.notes.map((note) => note.beats));

      expect(shortest * BEAT_UNITS, tune.id).toBeGreaterThan(1);
    }
  });
});

describe("the tunes on offer", () => {
  it("names each one once, and the keyboard among them", () => {
    const ids = TEST_LAYOUTS.map((layout) => layout.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(KEYBOARD_LAYOUT);
    expect(layoutById(KEYBOARD_LAYOUT)?.notes).toBe(PIANO_KEYS);
    expect(layoutById("no-such-tune")).toBeNull();
    expect(tuneById(KEYBOARD_LAYOUT)).toBeNull();
  });

  it("says how fast each one wants to be walked", () => {
    for (const tune of TUNES) expect(paceOf(tune), tune.id).toBeGreaterThan(0);

    // The Ode is the pace BEAT_UNITS was chosen for, within rounding.
    expect(paceOf(tuneById("ode")!)).toBeCloseTo(BARE_WALK, 1);
    // Slower than the bare walk is fine: that is a stroll, and the key need
    // not be held down.
    expect(paceOf(tuneById("moonlight")!)).toBeLessThan(BARE_WALK);
    expect(paceOf(tuneById("fantaisie")!)).toBeLessThan(BARE_WALK);
    // Fur Elise wants speed bought, and the four steps in the shop reach it.
    expect(paceOf(tuneById("elise")!)).toBeGreaterThan(BARE_WALK);
    expect(paceOf(tuneById("elise")!)).toBeLessThanOrEqual(TOP_WALK);
  });

  it("owns up to the tunes no walk can reach", () => {
    // Presto agitato is sixteenths at better than six hundred to the minute:
    // thirty-odd units of ground a second against a top walk of eight. The
    // shape is laid and heard at about a quarter speed, which is the price
    // of putting a presto on a floor at all - and why the first movement is
    // still on the list.
    expect(paceOf(tuneById("moonlight3")!) / TOP_WALK).toBeGreaterThan(3);

    const over = TUNES.filter((tune) => paceOf(tune) > TOP_WALK);

    // Listed by id rather than counted, so a tune that drifts out of reach
    // shows up here as a name and not as a number that moved.
    expect(over.map((tune) => tune.id).sort()).toEqual([
      "adieu", "courant-limpide", "el-capitan", "english-1-bourree-1",
      "english-1-bourree-2", "english-2-bourree-1", "english-2-bourree-2",
      "etude-10-1", "etude-25-2", "fantaisie-opening", "fifth", "gladiator",
      "hands-across-the-sea", "horn-trio", "invention-10", "invincible-eagle",
      "king-cotton", "kreutzer-1", "kreutzer-3", "liberty-bell",
      "minute-waltz", "moonlight3", "pathetique", "pathetique-1",
      "quartet-4-3", "sonata-1-1", "sonata-1-4", "sonata-2-4",
      "spirit-of-liberty", "stars-and-stripes", "tempest-1",
      "transit-of-venus", "turkish", "violin-7-4",
    ]);

    // And none of them by much, the Moonlight's finale aside: the rest play
    // somewhere between a sixth and twice as slow as written, which is still
    // the tune.
    for (const tune of over) {
      if (tune.id === "moonlight3") continue;

      expect(paceOf(tune) / TOP_WALK, tune.id).toBeLessThan(2.1);
    }

    // Most of the list is inside what the shop sells.
    expect(TUNES.length - over.length).toBeGreaterThan(250);
  });

  it("says how many morsels and how long a walk each one is", () => {
    for (const layout of TEST_LAYOUTS) {
      expect(layout.notes, layout.id).toBeGreaterThan(0);
      expect(layout.span, layout.id).toBeGreaterThan(0);

      const tune = tuneById(layout.id);
      if (tune) {
        expect(layout.notes).toBe(morselsOf(tune));
        expect(layout.span).toBeCloseTo(tuneSpan(tune), 6);
      }
    }
  });

  it("keeps every note of every tune on the piano", () => {
    for (const tune of TUNES) {
      for (const note of tune.notes) {
        expect(Number.isInteger(note.key), tune.id).toBe(true);
        expect(note.key).toBeGreaterThanOrEqual(0);
        expect(note.key).toBeLessThan(PIANO_KEYS);
        expect(note.beats).toBeGreaterThan(0);
      }
    }
  });
});

describe("the Ode to Joy", () => {
  const ode = tuneById("ode");

  /** The three bars the theme is made of, each with its own ending. */
  const OPENING = [
    "E4", "E4", "F4", "G4",
    "G4", "F4", "E4", "D4",
    "C4", "C4", "D4", "E4",
    "E4", "D4", "D4",
  ];
  const ANSWER = [
    "E4", "E4", "F4", "G4",
    "G4", "F4", "E4", "D4",
    "C4", "C4", "D4", "E4",
    "D4", "C4", "C4",
  ];
  const MIDDLE = [
    "D4", "D4", "E4", "C4",
    "D4", "E4", "F4", "E4", "C4",
    "D4", "E4", "F4", "E4", "D4",
    "C4", "D4", "G3",
  ];

  it("is the tune, note for note", () => {
    // Written out as it is sung, so a wrong key is read here rather than
    // heard once and argued about.
    expect(ode).not.toBeNull();
    expect(ode!.notes.map((note) => noteOf(note.key).name)).toEqual([
      ...OPENING, ...ANSWER, ...MIDDLE, ...ANSWER, ...MIDDLE, ...ANSWER,
    ]);
  });

  it("is about a minute's walk, end to end", () => {
    // Twenty-four bars of four beats, and a beat is a stride: the whole of
    // it goes down in one line a jelly can walk at a steady pace.
    const beats = ode!.notes.reduce((all, note) => all + note.beats, 0);

    expect(beats).toBe(96);
    expect(tuneSpan(ode!) / BEAT_UNITS).toBeCloseTo(beats - 2, 6);
  });

  it("holds the long notes at the end of each phrase", () => {
    const beats = ode!.notes.map((note) => note.beats);
    // Three bars of plain quarters, then a dotted quarter, an eighth and a
    // half note - the same shape whichever way the phrase ends.
    const phrase = [...Array.from({ length: 12 }, () => 1), 1.5, 0.5, 2];
    // The middle phrase instead: a pair of eighths in the second and third
    // bars, and a half note to finish.
    const middle = [
      1, 1, 1, 1,
      1, 0.5, 0.5, 1, 1,
      1, 0.5, 0.5, 1, 1,
      1, 1, 2,
    ];

    expect(beats).toEqual([
      ...phrase, ...phrase, ...middle, ...phrase, ...middle, ...phrase,
    ]);
  });

  it("drops below middle C once, and only in the middle phrase", () => {
    // The one place the melody leaves the octave it otherwise lives in.
    const low = ode!.notes.filter((note) => noteOf(note.key).name === "G3");

    expect(low).toHaveLength(2);
    for (const note of low) expect(note.beats).toBe(2);
  });
});

describe("Fur Elise", () => {
  const elise = tuneById("elise");

  /** The eight sixteenths every phrase opens with. */
  const TURN = ["E5", "D#5", "E5", "D#5", "E5", "B4", "D5", "C5"];
  const OPENING = [
    ...TURN, "A4", "C4", "E4", "A4", "B4", "E4", "G#4", "B4", "C5", "E4",
  ];
  const ANSWER = [
    ...TURN, "A4", "C4", "E4", "A4", "B4", "E4", "C5", "B4", "A4",
  ];

  it("is the tune, note for note", () => {
    expect(elise).not.toBeNull();
    expect(elise!.notes.map((note) => noteOf(note.key).name)).toEqual([
      ...OPENING, ...ANSWER, ...OPENING, ...ANSWER,
    ]);
  });

  it("counts in eighths, the beat of its 3/8", () => {
    // Which is what makes it layable at all: the sixteenths it is nearly
    // all made of are half a beat here, and half a beat clears LEAST_GAP.
    // Counted as quarters they would be 0.7 of a unit and go down in pairs.
    const shortest = Math.min(...elise!.notes.map((note) => note.beats));

    expect(shortest).toBe(0.5);
    expect(gapAfter(shortest)).toBeGreaterThan(LEAST_GAP);
    expect(elise!.tempo).toBe(150);
  });

  it("holds the long notes over the rests after them", () => {
    // A rest is no morsel, so there is nothing to strike and nothing to
    // eat: the note before it is written as long as the silence it owns.
    const long = elise!.notes.filter((note) => note.beats > 0.5);

    expect(long.map((note) => note.beats)).toEqual([
      2, 2, 2, 1.5, 2, 2, 3,
      2, 2, 2, 1.5, 2, 2, 3,
    ]);
  });

  it("puts a bass under each held note, and nowhere else", () => {
    const under = elise!.notes.filter((note) => (note.with ?? []).length > 0);

    // Three to a phrase, on the A, the B and the one that ends it.
    expect(under).toHaveLength(12);
    for (const note of under) {
      expect(note.with).toHaveLength(1);
      expect(note.beats).toBeGreaterThan(0.5);
      for (const key of note.with!) expect(key).toBeLessThan(note.key);
    }
    expect(new Set(under.map((note) => noteOf(note.with![0]).name)))
      .toEqual(new Set(["A2", "E2"]));
  });
});

describe("the two reductions", () => {
  // Melody lines, not transcriptions: the version chosen is written out here
  // so a note can be argued with and changed from one place. What the
  // sources agree on is anchored - the Moonlight's repeated G sharp, the
  // Fantaisie's trilled B flat - and the rest is set by ear.
  it("is the Moonlight's melody, note for note", () => {
    const moon = tuneById("moonlight")!;
    const period = [
      "G#4", "G#4", "G#4",
      "G#4", "G#4", "G#4",
      "A4", "G#4", "G#4",
      "F#4", "E4", "E4",
    ];

    expect(moon.notes.map((note) => noteOf(note.key).name))
      .toEqual([...period, ...period, ...period, ...period]);
    // The long-short tread, held through the bar after it.
    expect(moon.notes.slice(0, 3).map((note) => note.beats)).toEqual([1.5, 0.5, 2]);
    // Nothing shorter than an eighth: the triplets of the real accompaniment
    // are a third of a beat and could not be laid at all.
    expect(Math.min(...moon.notes.map((note) => note.beats))).toBe(0.5);
  });

  it("is the Fantaisie's middle section, note for note", () => {
    const chopin = tuneById("fantaisie")!;
    // D flat major, so every name comes back as its sharp: B flat is A#4,
    // A flat is G#4, G flat is F#4, E flat is D#4, D flat is C#4.
    const period = [
      "A#4", "A#4", "G#4",
      "F#4", "G#4", "A#4",
      "G#4", "F#4", "F4",
      "F#4", "F4", "D#4",
      "A#4", "A#4", "G#4",
      "F#4", "G#4", "A#4",
      "G#4", "F#4", "F4",
      "D#4", "C#4",
    ];

    expect(chopin.notes.map((note) => noteOf(note.key).name))
      .toEqual([...period, ...period]);
    // It opens on the B flat that bar 43 trills, and ends on the tonic.
    expect(chopin.notes[0].beats).toBe(2);
    expect(noteOf(chopin.notes[chopin.notes.length - 1].key).name).toBe("C#4");
    // Eight bars of four, twice over.
    expect(chopin.notes.reduce((all, note) => all + note.beats, 0)).toBe(64);
    // Nothing held longer than a half: a whole note is 11.2 units of gap,
    // and a player sees three units ahead - so the line would read as three
    // morsels and bare ground.
    expect(Math.max(...chopin.notes.map((note) => note.beats))).toBe(2);
  });

  it("puts a hand under each bar of them", () => {
    for (const id of ["moonlight", "fantaisie"]) {
      const tune = tuneById(id)!;
      const bars = tune.notes.reduce((all, note) => all + note.beats, 0) / 4;
      const under = tune.notes.filter((note) => (note.with ?? []).length > 0);

      expect(under, id).toHaveLength(bars);
      for (const note of under) {
        // Under the melody, as a left hand is.
        for (const key of note.with!) expect(key, id).toBeLessThan(note.key);
      }
    }

    // The Moonlight's is an octave, the Fantaisie's a root and a fifth -
    // three morsels abreast, which is what a jelly takes in one pass.
    expect(tuneById("moonlight")!.notes.filter((note) => note.with).every(
      (note) => note.with!.length === 1,
    )).toBe(true);
    expect(tuneById("fantaisie")!.notes.filter((note) => note.with).every(
      (note) => note.with!.length === 2,
    )).toBe(true);
  });

  it("strikes the third movement's answering chords three abreast", () => {
    const presto = tuneById("moonlight3")!;
    const struck = presto.notes.filter((note) => (note.with ?? []).length > 0);

    // Two to a sweep, six sweeps.
    expect(struck).toHaveLength(12);
    for (const note of struck) {
      // Three sounding at once: the melody and two under it, which is as
      // wide as HAND_SPREAD puts them and still inside a jelly.
      expect(keysOf(note)).toHaveLength(3);
      expect(2 * HAND_SPREAD).toBeLessThan(1);
      for (const key of note.with!) expect(key).toBeLessThan(note.key);
    }
  });

  it("is the third movement's sweep, note for note", () => {
    const presto = tuneById("moonlight3")!;
    const tonic = [
      "C#3", "E3", "G#3", "C#4", "E4", "G#4", "C#5", "E5", "G#5",
      "C#6", "C#6",
    ];
    const upper = ["E3", "G#3", "B3", "E4", "G#4", "B4", "E5", "G#5", "G#5"];

    expect(presto.notes.map((note) => noteOf(note.key).name)).toEqual([
      ...tonic, ...upper, ...tonic, ...upper, ...tonic, ...upper,
    ]);
    // A beat is a sixteenth here: the sweep is one a beat, the chords two.
    expect(presto.notes[0].beats).toBe(1);
    expect(presto.notes[9].beats).toBe(2);
  });
});

describe("the Fantaisie's opening", () => {
  const run = tuneById("fantaisie-opening")!;

  it("is the figure, note for note", () => {
    // A reduction off a letter-note transcription, not a score - so it is
    // written out here, where a wrong note is one line to change. The G
    // naturals are F double sharps and the C naturals are B sharps: this
    // is C sharp minor turning chromatically around its own notes.
    const rise = [
      "G#4", "A4", "G#4", "G4",
      "C#5", "E5", "D#5", "C#5",
      "D#5", "C#5", "C5", "C#5",
      "E5", "G#5", "C#6", "G#5",
    ];
    const fall = [
      "B5", "A5", "G#5", "F#5",
      "E5", "D#5", "F#5", "C#5",
      "C5", "D#5", "C#5", "B4",
      "G#4", "A4", "G#4", "G4",
    ];

    expect(run.notes.map((note) => noteOf(note.key).name)).toEqual([
      ...rise, ...fall, ...rise, ...fall, ...rise, ...fall,
    ]);
  });

  it("is even sixteenths all the way, which is what it is", () => {
    // No long notes anywhere: the right hand does not stop in this section.
    expect(new Set(run.notes.map((note) => note.beats))).toEqual(new Set([1]));
    // Six bars of sixteen.
    expect(run.notes).toHaveLength(96);
  });

  it("puts the left hand's arpeggio under it, twice to the bar", () => {
    const under = run.notes.filter((note) => (note.with ?? []).length > 0);

    expect(under).toHaveLength(12);
    for (const note of under) {
      // Root and fifth: three morsels abreast, struck together.
      expect(keysOf(note)).toHaveLength(3);
      for (const key of note.with!) expect(key).toBeLessThan(note.key);
    }
  });
});

describe("the left hand", () => {
  it("sits the chord across the line, either side of the melody", () => {
    // The melody keeps the line: the rhythm is the distance along it.
    expect(handOffsets(1)).toEqual([0]);
    expect(handOffsets(2)).toEqual([0, HAND_SPREAD]);
    expect(handOffsets(3)).toEqual([0, HAND_SPREAD, -HAND_SPREAD]);
    // Inside the width of a jelly, or the chord is not taken in one pass.
    expect(2 * HAND_SPREAD).toBeLessThan(1);
  });

  it("puts a bass under the Ode to Joy, two to the bar", () => {
    const ode = tuneById("ode")!;
    const under = ode.notes.filter((note) => (note.with ?? []).length > 0);

    // Twenty-four bars, two chords in each.
    expect(under).toHaveLength(48);
    // One bass note at a time: three morsels abreast is as much as a jelly
    // picks up cleanly, and the melody with a bass is already two hands.
    for (const note of under) expect(note.with).toHaveLength(1);
    // Under the melody, not over it.
    for (const note of under) {
      for (const key of note.with!) expect(key).toBeLessThan(note.key);
    }
    expect(morselsOf(ode)).toBe(ode.notes.length + 48);
    expect(keysOf(under[0])).toHaveLength(2);
  });
});

describe("the tunes taken off the score", () => {
  const scored = SCORED.map(({ id }) => tuneById(id)!);

  it("is on the list, every one of them, and is most of the list", () => {
    for (const [at, tune] of scored.entries()) {
      expect(tune, SCORED[at].id).not.toBeUndefined();
      expect(tune.name, SCORED[at].id).toBe(SCORED[at].name);
    }

    expect(scored.length).toBeGreaterThan(280);
    expect(scored.length).toBe(TUNES.length - 15);
  });

  it("names each piece once, and says where each came from", () => {
    const ids = SCORED.map(({ id }) => id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(SCORED.map(({ name }) => name)).size).toBe(ids.length);
    // Every one is a published edition's own notes, so every one says which
    // edition in the comment above it - checked by hand, not from here.
    for (const { name } of SCORED) expect(name).toMatch(/\(.+\)$/);
  });

  it("is one voice, laid out as a line and nothing abreast", () => {
    // A left hand would be a second reading of the same MIDI. The top voice
    // is what these are: whatever note sounds highest, and the gap to the
    // next onset as its length.
    for (const tune of scored) {
      for (const note of tune.notes) expect(note.with, tune.id).toBeUndefined();
      expect(morselsOf(tune)).toBe(tune.notes.length);
    }
  });

  it("holds nothing shorter than half a beat, which is the grid they are on", () => {
    // The onsets were rounded to the eighth or the sixteenth, whichever kept
    // the shortest note at half a beat. Under that, two morsels land inside
    // one jelly and are eaten as a chord instead of in time.
    for (const tune of scored) {
      for (const note of tune.notes) {
        expect(note.beats, tune.id).toBeGreaterThanOrEqual(0.5);
        expect(note.beats, tune.id).toBeLessThanOrEqual(3);
        expect(note.beats * 4, tune.id).toBe(Math.round(note.beats * 4));
      }
      expect(tune.notes.length, tune.id).toBeGreaterThanOrEqual(56);
      expect(tune.notes.length, tune.id).toBeLessThanOrEqual(128);
    }
  });

  it("walks each of them in somewhere between a quarter minute and two", () => {
    // A tune nobody will finish is not on the list. The span is what the
    // walk costs; the pace is what the tempo asks for.
    for (const tune of scored) {
      const seconds = tuneSpan(tune) / paceOf(tune);

      expect(seconds, tune.id).toBeGreaterThan(10);
      expect(seconds, tune.id).toBeLessThan(130);
    }
  });

  it("opens the Turkish march on its own turn, not on the tonic", () => {
    // The one note in all of this worth pinning: the rondo's theme begins a
    // tone above the key and turns down to it, which is what the score says
    // and not what it is usually remembered as. If a later edit ever
    // "corrects" it to an A, this is the test that says no.
    const turkish = tuneById("turkish")!;

    expect(turkish.notes.slice(0, 5).map((note) => note.key)).toEqual(
      ["B4", "A4", "G#4", "A4", "C5"].map(keyOfName),
    );
  });
});

describe("finding one tune among the many", () => {
  it("reads the composer out of the name's own brackets", () => {
    expect(composerOf("터키 행진곡 (모차르트)")).toBe("모차르트");
    // Brackets inside the name do not fool it: the last pair is the one.
    expect(composerOf("연습곡 Op.10-5 '흑건' (쇼팽)")).toBe("쇼팽");
    expect(composerOf("아름답고 푸른 도나우 (요한 슈트라우스 2세)")).toBe("요한 슈트라우스 2세");
    // The keyboard has no composer, and lands under its own heading rather
    // than under an empty one.
    expect(composerOf("음 88개")).toBe(KEYBOARD_MAKER);
    expect(composerOf("")).toBe(KEYBOARD_MAKER);
  });

  it("counts everybody on the list, the keyboard first and the rest by weight", () => {
    expect(COMPOSERS[0].who).toBe(KEYBOARD_MAKER);
    expect(COMPOSERS[0].count).toBe(1);
    // Bach is the biggest of them, the inventions and the suites between them.
    expect(COMPOSERS[1].who).toBe("바흐");
    expect(COMPOSERS[1].count).toBeGreaterThan(20);

    for (let at = 2; at < COMPOSERS.length; at++) {
      expect(COMPOSERS[at].count).toBeLessThanOrEqual(COMPOSERS[at - 1].count);
    }

    // Everything on the list belongs to exactly one of them.
    const all = COMPOSERS.reduce((sum, one) => sum + one.count, 0);
    expect(all).toBe(TEST_LAYOUTS.length);
    expect(COMPOSERS.length).toBeGreaterThan(50);
  });

  it("matches on anything typed, spacing and dots thrown away", () => {
    const turkish = layoutById("turkish")!;

    expect(layoutMatches(turkish, "")).toBe(true);
    expect(layoutMatches(turkish, "터키")).toBe(true);
    // The composer is part of the name, so typing a name narrows to them.
    expect(layoutMatches(turkish, "모차르트")).toBe(true);
    expect(layoutMatches(turkish, "쇼팽")).toBe(false);
    // Dots and spaces are not worth typing exactly.
    expect(layoutMatches(layoutById("etude-10-5")!, "op105")).toBe(true);
    expect(layoutMatches(layoutById("haydn-27-1")!, "hobxvi27")).toBe(true);
    // And a search that finds nothing finds nothing.
    expect(TEST_LAYOUTS.filter((one) => layoutMatches(one, "없는곡"))).toHaveLength(0);
  });
});
