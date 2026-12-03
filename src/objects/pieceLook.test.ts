import { describe, expect, it } from "vitest";
import { morselLook } from "./PieceVisualizer";
import { morselScale, JellyPieces } from "../physics/JellyPieces";
import { MORSEL_TIERS } from "../shared/Rooms";

describe("what a morsel of each tier looks like", () => {
  it("is bigger the more it is worth", () => {
    const sizes = [1, 2, 3, 4].map((tier) => morselLook(tier).scale);

    expect(sizes[0]).toBe(1);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
    // Four times the volume, not four times the width: cube root, or the
    // largest morsel would be a boulder beside a jelly.
    expect(sizes[3]).toBeCloseTo(Math.cbrt(4), 9);
  });

  it("has its own colour per tier, so they tell apart at a glance", () => {
    const colors = [1, 2, 3, 4].map((tier) => morselLook(tier).color);

    expect(new Set(colors).size).toBe(MORSEL_TIERS);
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
