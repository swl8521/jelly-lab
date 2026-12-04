import { describe, expect, it } from "vitest";
import {
  BRIGHTEST, DEEPEST, LOWEST_MIDI, PIANO, PIANO_KEYS, noteColour, noteOf, rollKey,
} from "./piano";

const channels = (colour: number) => [
  (colour >> 16) & 255, (colour >> 8) & 255, colour & 255,
];
/** How far from grey a colour is: what a grey floor cannot match. */
const chroma = (colour: number) => {
  const parts = channels(colour);
  return Math.max(...parts) - Math.min(...parts);
};
const lightness = (colour: number) => {
  const parts = channels(colour);
  return (Math.max(...parts) + Math.min(...parts)) / 2;
};

describe("the keyboard", () => {
  it("is a whole piano, A0 to C8", () => {
    expect(PIANO_KEYS).toBe(88);
    expect(PIANO).toHaveLength(88);
    expect(noteOf(0).name).toBe("A0");
    expect(noteOf(87).name).toBe("C8");
  });

  it("knows where middle C and concert A are", () => {
    const middleC = PIANO.find((one) => one.name === "C4");
    const concertA = PIANO.find((one) => one.name === "A4");

    expect(middleC?.midi).toBe(60);
    expect(concertA?.midi).toBe(69);
    expect(concertA?.hertz).toBeCloseTo(440, 9);
    expect(middleC?.hertz).toBeCloseTo(261.6256, 4);
  });

  it("doubles in pitch every octave", () => {
    for (const key of [0, 5, 20, 50]) {
      expect(noteOf(key + 12).hertz).toBeCloseTo(noteOf(key).hertz * 2, 9);
    }
  });

  it("holds both the white keys and the black", () => {
    const black = PIANO.filter((one) => one.black);

    // 36 black and 52 white on a full piano.
    expect(black).toHaveLength(36);
    expect(PIANO.length - black.length).toBe(52);
    expect(noteOf(1).name).toBe("A#0");
    expect(noteOf(1).black).toBe(true);
  });

  it("runs straight up in MIDI numbers with no gaps", () => {
    for (let key = 0; key < PIANO_KEYS; key++) {
      expect(PIANO[key].midi).toBe(LOWEST_MIDI + key);
      expect(PIANO[key].key).toBe(key);
    }
  });

  it("stays on the keyboard whatever it is given", () => {
    for (const asked of [-5, 1000, Number.NaN, Number.POSITIVE_INFINITY, 3.4]) {
      const note = noteOf(asked);

      expect(note.key, String(asked)).toBeGreaterThanOrEqual(0);
      expect(note.key, String(asked)).toBeLessThan(PIANO_KEYS);
    }

    expect(noteOf(3.4).key).toBe(3);
  });
});

describe("rolling a note for a morsel", () => {
  it("can reach either end of the keyboard", () => {
    expect(rollKey(() => 0)).toBe(0);
    expect(rollKey(() => 0.999999)).toBe(PIANO_KEYS - 1);
  });

  it("stays on the keyboard even for a roll that is not one", () => {
    expect(rollKey(() => Number.NaN)).toBe(0);
    expect(rollKey(() => 1)).toBe(PIANO_KEYS - 1);
    expect(rollKey(() => -1)).toBe(0);
  });

  it("spreads over the whole keyboard", () => {
    let seed = 1;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const seen = new Set<number>();

    for (let i = 0; i < 4000; i++) seen.add(rollKey(random));

    expect(seen.size).toBe(PIANO_KEYS);
  });
});

describe("what colour a note is", () => {
  it("gives every C the same hue, and every A", () => {
    // Same note, same colour: the rule the whole scheme is for.
    const hueOf = (colour: number) => {
      const [r, g, b] = channels(colour);
      const high = Math.max(r, g, b);
      const low = Math.min(r, g, b);
      if (high === low) return 0;
      const span = high - low;
      const turn = high === r ? ((g - b) / span + 6) % 6
        : high === g ? (b - r) / span + 2
          : (r - g) / span + 4;
      return turn / 6;
    };

    for (const name of ["C", "A", "F#"]) {
      const sameNote = PIANO.filter((one) => one.name.replace(/-?\d+$/, "") === name);

      expect(sameNote.length, name).toBeGreaterThan(3);

      const hues = sameNote.map((one) => hueOf(noteColour(one.key)));

      // Two decimal places: the colour has been through eight-bit channels
      // and back, which is worth about a thousandth of a turn.
      for (const hue of hues) expect(hue, name).toBeCloseTo(hues[0], 2);
    }
  });

  it("gives the twelve different hues from each other", () => {
    const hues = new Set<number>();

    for (let pitch = 0; pitch < 12; pitch++) {
      const note = PIANO.find((one) => one.pitch === pitch);
      expect(note, String(pitch)).toBeDefined();
      hues.add(noteColour(note?.key ?? 0) & 0xffffff);
    }

    expect(hues.size).toBe(12);
  });

  it("gets deeper the lower the note is", () => {
    // What the plan asks for: the same note, darker as it goes down.
    const cs = PIANO.filter((one) => one.name.replace(/-?\d+$/, "") === "C");

    for (let i = 1; i < cs.length; i++) {
      expect(lightness(noteColour(cs[i].key)), cs[i].name)
        .toBeGreaterThan(lightness(noteColour(cs[i - 1].key)));
    }

    expect(lightness(noteColour(0))).toBeCloseTo(DEEPEST * 255, 0);
    expect(lightness(noteColour(PIANO_KEYS - 1))).toBeCloseTo(BRIGHTEST * 255, 0);
  });

  it("keeps every note clear of the Moon's grey floor", () => {
    // The floor runs from #939393 to #c9cac9, which is 1 to 2 levels between
    // its highest and lowest channel. A morsel that competed on brightness
    // alone would lose somewhere on that range; chroma is what a grey floor
    // cannot match, so the deepest bass note must still be a colour.
    for (const note of PIANO) {
      expect(chroma(noteColour(note.key)), note.name).toBeGreaterThan(100);
    }
  });

  it("never runs out of range", () => {
    for (const note of PIANO) {
      for (const part of channels(noteColour(note.key))) {
        expect(part, note.name).toBeGreaterThanOrEqual(0);
        expect(part, note.name).toBeLessThanOrEqual(255);
      }
    }
  });

  it("gives the same answer for the same key, every time", () => {
    expect(noteColour(40)).toBe(noteColour(40));
    expect(noteColour(-10)).toBe(noteColour(0));
    expect(noteColour(Number.NaN)).toBe(noteColour(0));
  });
});
