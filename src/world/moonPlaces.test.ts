import { describe, expect, it } from "vitest";
import { MOON_PLACES } from "./moonPlaces";

/**
 * The names come out of a web page, so they can arrive as web page.
 *
 * Sixty-two of them hold an apostrophe, and the gazetteer writes it as
 * `&#39;`. That went into the file as it came and was drawn on the ground
 * letter by letter - `van&#39;t Hoff N` (2026-12-15 사용자 발견). The script
 * turns the codes back now; this is what says so afterwards.
 */
describe("the Moon's names", () => {
  it("holds no web page escapes", () => {
    const escaped = MOON_PLACES.filter(one => /&[#a-z][a-z0-9]*;?/i.test(one.name));
    expect(escaped.map(one => one.name)).toEqual([]);
  });

  it("keeps the apostrophes they stand for", () => {
    expect(MOON_PLACES.some(one => one.name === "van't Hoff N")).toBe(true);
    expect(MOON_PLACES.some(one => one.name === "d'Alembert")).toBe(true);
  });
});
