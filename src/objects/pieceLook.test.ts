import { describe, expect, it } from "vitest";
import { morselLook } from "./PieceVisualizer";
import { morselScale, JellyPieces } from "../physics/JellyPieces";
import { MORSEL_TIERS } from "../shared/Rooms";
import { PIANO_KEYS, noteColour } from "../shared/piano";

describe("what a morsel of each tier looks like", () => {
  it("is bigger the more it is worth", () => {
    const sizes = [1, 2, 3, 4].map((tier) => morselLook(tier).scale);

    expect(sizes[0]).toBe(1);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
    // Four times the volume, not four times the width: cube root, or the
    // largest morsel would be a boulder beside a jelly.
    expect(sizes[3]).toBeCloseTo(Math.cbrt(4), 9);
  });

  it("says nothing about worth with its colour any more", () => {
    // The colour used to run cool to hot with the worth, which made it a
    // second way of saying what the size already said. It now carries the
    // note instead, and the note is rolled apart from the worth: two morsels
    // of one colour can be worth different amounts, and one morsel's colour
    // does not change with what it is worth.
    const colours = [1, 2, 3, 4].map((tier) => morselLook(tier, 40).color);

    expect(new Set(colours).size).toBe(1);
  });

  it("takes its colour from the note it sounds", () => {
    const a0 = morselLook(1, 0).color;
    const c8 = morselLook(1, PIANO_KEYS - 1).color;

    expect(a0).not.toBe(c8);
    expect(a0).toBe(noteColour(0));
    expect(c8).toBe(noteColour(PIANO_KEYS - 1));
  });

  it("is coloured rather than merely bright, so a grey floor cannot hide it", () => {
    // The floor is grey, and grey covers the middle of the brightness range:
    // a pale morsel cannot out-contrast all of it, and the cream ones this
    // replaced vanished on the Moon. What a grey floor has none of is
    // chroma. Measured as the material colour, before the scene lights it.
    //
    // Every key of the keyboard, not four colours: the deep bass notes are
    // the ones at risk, and A0 is the darkest of them.
    for (let note = 0; note < PIANO_KEYS; note++) {
      const channels = [16, 8, 0].map((at) => (morselLook(1, note).color >> at) & 255);
      const chroma = Math.max(...channels) - Math.min(...channels);

      expect(chroma, `note ${note}`).toBeGreaterThan(100);
    }
  });

  it("falls back to the smallest for a tier that is not one", () => {
    for (const tier of [0, -3, 99, Number.NaN]) {
      const look = morselLook(tier);
      expect(look.scale).toBeGreaterThanOrEqual(1);
      expect(look.scale).toBeLessThanOrEqual(morselScale(MORSEL_TIERS));
    }
  });

  it("is drawn the size it is eaten at, so a touch is a touch", () => {
    // The drawing and the reach come from one place. Drawn bigger than it is
    // eaten, a morsel would sit under a jelly uneaten.
    const pieces = new JellyPieces({ radius: 0.2, tiers: MORSEL_TIERS });

    for (let tier = 1; tier <= MORSEL_TIERS; tier++) {
      expect(pieces.radiusOf(tier)).toBeCloseTo(0.2 * morselLook(tier).scale, 9);
    }
  });

  it("rests on the floor whatever it is worth", () => {
    const pieces = new JellyPieces({ count: 30, radius: 0.2, tiers: MORSEL_TIERS });
    pieces.refill();

    for (const piece of pieces.pieces) {
      expect(piece.y).toBeCloseTo(pieces.radiusOf(piece.tier), 9);
    }
  });
});
