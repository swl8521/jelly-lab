import { describe, expect, it } from "vitest";
import {
  NOTE_LABEL_LINGER, NoteLabels, noteLabelColour, noteLabelDrift, noteLabelText,
} from "./NoteLabels";
import { PIANO_KEYS, noteColour, noteOf } from "../shared/piano";

describe("what a note label says", () => {
  it("is the note's letter and octave, the way a piano is read", () => {
    // Middle C is C4, and the question being answered is "which note was
    // that": a key number from 0 to 87 answers nobody.
    expect(noteLabelText(noteOf(39).key, true)).toBe("C4");
    expect(noteLabelText(48, true)).toBe("A4");
    expect(noteLabelText(49, true)).toBe("A#4");
  });

  it("brackets a note that was found but never played", () => {
    // The whole point of the label. A morsel that vanished with no sound is
    // either one the page failed to pair up - no label at all - or one it
    // paired and could not play, which is this.
    expect(noteLabelText(48, false)).toBe("(A4)");
  });

  it("is written in the morsel's own colour, or grey when it did not sound", () => {
    expect(noteLabelColour(48, true))
      .toBe(`#${noteColour(48).toString(16).padStart(6, "0")}`);
    expect(noteLabelColour(48, false)).toBe(noteLabelColour(0, false));
  });

  it("writes every key of the piano", () => {
    for (let key = 0; key < PIANO_KEYS; key++) {
      expect(noteLabelText(key, true), `${key}`).toMatch(/^[A-G]#?-?\d$/);
      expect(noteLabelColour(key, true), `${key}`).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("how a label leaves", () => {
  it("starts where the morsel was, at full strength", () => {
    expect(noteLabelDrift(NOTE_LABEL_LINGER)).toEqual({ out: 0, opacity: 1 });
  });

  it("is still solid halfway through, and gone at the end", () => {
    // Read beside the morsel it names, then out of the way.
    expect(noteLabelDrift(NOTE_LABEL_LINGER / 2).opacity).toBe(1);
    expect(noteLabelDrift(0).opacity).toBe(0);
    expect(noteLabelDrift(0.2).opacity).toBeLessThan(1);
  });

  it("drifts away from the ground as it goes", () => {
    const half = noteLabelDrift(NOTE_LABEL_LINGER / 2).out;

    expect(half).toBeGreaterThan(0);
    expect(noteLabelDrift(0).out).toBeGreaterThan(half);
  });

  it("holds a nonsense time to the life it has", () => {
    for (const left of [Number.NaN, Number.POSITIVE_INFINITY, -5, 99]) {
      const { out, opacity } = noteLabelDrift(left);

      expect(Number.isFinite(out), `${left}`).toBe(true);
      expect(opacity, `${left}`).toBeGreaterThanOrEqual(0);
      expect(opacity, `${left}`).toBeLessThanOrEqual(1);
    }
  });
});

describe("the labels themselves", () => {
  it("print nothing where there is no canvas to print on", () => {
    // Which is here: these tests run without a document. The room must go on
    // running - a readout is not worth a thrown error - so this is the case
    // the class is asked to survive, not one it is asked to manage.
    const labels = new NoteLabels();

    labels.show(48, { x: 0, y: 0, z: 174 }, true);
    labels.update(1 / 60);

    expect(labels.group.children).toHaveLength(0);
  });

  it("ignores a place that is not a place", () => {
    const labels = new NoteLabels();

    labels.show(48, { x: Number.NaN, y: 0, z: 174 }, true);

    expect(labels.group.children).toHaveLength(0);
  });

  it("takes a step of no time, and a nonsense one, without moving", () => {
    const labels = new NoteLabels();

    expect(() => { labels.update(0); labels.update(Number.NaN); }).not.toThrow();
    expect(() => labels.clear()).not.toThrow();
  });
});
