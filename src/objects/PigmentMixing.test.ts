import { describe, expect, it } from "vitest";
import { Color, mix } from "spectral.js";
import { encodePigment, decodePigment, PIGMENT_CHANNELS } from "./PigmentMixing";

const target = () => ({ r: 0, g: 0, b: 0 });
function blend(a: Float64Array, b: Float64Array, fraction = 0.5): Float64Array {
  return a.map((value, i) => value * fraction + b[i] * (1 - fraction));
}
function pigment(hex: string): Float64Array {
  const [r, g, b] = new Color(hex).lRGB;
  return encodePigment({ r, g, b });
}

describe("Spectral pigment mixing", () => {
  it.each([NaN, Infinity, -0.1, 1.1])("rejects invalid pigment input %s", (value) => {
    expect(() => encodePigment({ r: value, g: 0, b: 0 })).toThrow("Pigment RGB");
  });
  it.each(["#000000", "#ffffff", "#ffff00", "#0000ff", "#ea86ad", "#7fc8d8"])("preserves a pure chosen colour %s", (hex) => {
    const [r, g, b] = new Color(hex).lRGB;
    const actual = decodePigment(encodePigment({ r, g, b }), target());
    expect(actual.r).toBeCloseTo(r, 12);
    expect(actual.g).toBeCloseTo(g, 12);
    expect(actual.b).toBeCloseTo(b, 12);
  });

  it("mixes yellow and blue into green instead of the RGB grey midpoint", () => {
    const actual = decodePigment(blend(pigment("#ffff00"), pigment("#0000ff")), target());
    const reference = mix([new Color("#ffff00"), 1], [new Color("#0000ff"), 1]).lRGB;
    expect(actual.g).toBeGreaterThan(actual.r * 2);
    expect(actual.g).toBeGreaterThan(actual.b * 2);
    expect(actual.r).toBeCloseTo(reference[0], 6);
    expect(actual.g).toBeCloseTo(reference[1], 6);
    expect(actual.b).toBeCloseTo(reference[2], 6);
  });

  it("does not lose composition when already mixed pigments are mixed again", () => {
    const a = pigment("#ffff00"), b = pigment("#0000ff"), c = pigment("#ff0000");
    const left = blend(blend(a, b), c, 2 / 3);
    const right = blend(a, blend(b, c), 1 / 3);
    expect(left).toHaveLength(PIGMENT_CHANNELS);
    left.forEach((value, i) => expect(value).toBeCloseTo(right[i], 10));
    const rgbA = decodePigment(left, target()), rgbB = decodePigment(right, target());
    expect(rgbA.r).toBeCloseTo(rgbB.r, 12);
    expect(rgbA.g).toBeCloseTo(rgbB.g, 12);
    expect(rgbA.b).toBeCloseTo(rgbB.b, 12);
  });

  it("supports black/white tinting without NaN and respects mixing endpoints", () => {
    const black = pigment("#000000"), white = pigment("#ffffff");
    const grey = decodePigment(blend(black, white), target());
    expect(grey.r).toBeGreaterThan(0);
    expect(grey.r).toBeLessThan(1);
    // The tabulated spectral integration has a sub-8-bit neutral-axis error.
    expect(grey.r).toBeCloseTo(grey.g, 3);
    expect(grey.r).toBeCloseTo(grey.b, 3);
    expect(decodePigment(blend(black, white, 1), target()).r).toBeCloseTo(0, 12);
    expect(decodePigment(blend(black, white, 0), target()).r).toBeCloseTo(1, 12);
  });

  it("does not modify encoded pigments while rendering", () => {
    const values = pigment("#f0d58c");
    const before = values.slice();
    decodePigment(values, target());
    expect(values).toEqual(before);
  });
});
