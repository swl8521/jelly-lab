import { describe, expect, it } from "vitest";
import { miningTexts } from "./miningTexts";
import { LANGS } from "./language";
import { kindAbout, kindName, rarityName, ROCK_KINDS, ROCK_RARITIES } from "./rockCatalog";

const KO = miningTexts("ko");
const EN = miningTexts("en");

describe("what the page says", () => {
  it("says the same things in both languages", () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(KO).sort());
    for (const key of Object.keys(KO) as (keyof typeof KO)[]) {
      expect(typeof EN[key], key).toBe(typeof KO[key]);
    }
  });

  it("leaves nothing blank, bar the counting word English does not use", () => {
    for (const lang of LANGS) {
      const text = miningTexts(lang);
      for (const [key, value] of Object.entries(text)) {
        if (typeof value === "string") {
          if (key === "pieces") continue;
          expect(value, `${lang}.${key}`).not.toBe("");
        }
        if (Array.isArray(value)) for (const line of value) expect(line, `${lang}.${key}`).not.toBe("");
      }
    }
    expect(KO.pieces).toBe("개");
    expect(EN.pieces).toBe("");
  });

  it("counts the way each language counts", () => {
    expect(KO.rocksBadge(1234)).toBe("돌멩이 1,234개");
    expect(EN.rocksBadge(1234)).toBe("1,234 rocks");
    // One of a thing is singular in English and unmarked in Korean.
    expect(EN.rocksBadge(1)).toBe("1 rock");
    expect(KO.rocksBadge(1)).toBe("돌멩이 1개");
  });

  it("says what the lab is doing, without adding the three numbers together", () => {
    // Ready first: it is the one that asks to be pressed.
    expect(KO.lab.badge(6, 20, 4)).toBe("결과 4개");
    // Six slots running and twenty waiting is "six", not "twenty-six".
    expect(KO.lab.badge(6, 20, 0)).toBe("분석 중 6개");
    expect(EN.lab.badge(6, 20, 0)).toBe("6 in analysis");
    // Nothing running, something waiting: say what it is waiting for.
    expect(KO.lab.badge(0, 3, 0)).toBe("대기 3개");
    expect(KO.lab.badge(0, 0, 0)).toBe("비어 있음");
    expect(EN.lab.badge(0, 0, 0)).toBe("Empty");
  });
});

describe("naming the rocks", () => {
  it("names every kind and grade in both languages", () => {
    for (const lang of LANGS) {
      for (const kind of ROCK_KINDS) {
        expect(kindName(kind.id, lang)).not.toBe("");
        expect(kindAbout(kind.id, lang)).not.toBe("");
      }
      for (const rarity of ROCK_RARITIES) expect(rarityName(rarity.id, lang)).not.toBe("");
    }
    expect(kindName("basalt", "ko")).toBe("현무암");
    expect(kindName("basalt", "en")).toBe("Basalt");
    expect(rarityName("hero", "ko")).toBe("영웅");
    expect(rarityName("hero", "en")).toBe("Hero");
  });
});
