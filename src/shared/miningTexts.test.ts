import { describe, expect, it } from "vitest";
import { miningTexts } from "./miningTexts";
import { LANGS } from "./language";

const KO = miningTexts("ko");
const EN = miningTexts("en");

describe("what the page says", () => {
  it("says the same things in both languages", () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(KO).sort());
    for (const key of Object.keys(KO) as (keyof typeof KO)[]) {
      expect(typeof EN[key], key).toBe(typeof KO[key]);
    }
  });

  it("leaves nothing blank", () => {
    for (const lang of LANGS) {
      const text = miningTexts(lang);
      for (const [key, value] of Object.entries(text)) {
        if (typeof value === "string") expect(value, `${lang}.${key}`).not.toBe("");
        if (Array.isArray(value)) for (const line of value) expect(line, `${lang}.${key}`).not.toBe("");
      }
    }
  });

  it("counts the way each language counts", () => {
    expect(KO.creature.count(1234)).toBe("1,234마리");
    expect(EN.creature.count(1)).toBe("1 alive");
  });
});
