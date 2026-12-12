import { describe, expect, it } from "vitest";
import { miningTexts } from "./miningTexts";
import { LANGS } from "./language";
import { kindAbout, kindName, rarityName, ROCK_KINDS, ROCK_RARITIES } from "./rockCatalog";
import { countryName, countryLabel, countryOf, flagUrl, searchCountries } from "./countries";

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
    expect(KO.rankOf(0)).toBe("-");
    expect(EN.rankOf(3)).toBe("#3");
    expect(KO.rankOf(3)).toBe("3위");
  });
});

describe("naming the rocks and the countries", () => {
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

  it("names a country in the language the page is speaking", () => {
    expect(countryName("KR", "ko")).toBe("대한민국");
    expect(countryName("KR", "en")).toBe("South Korea");
    expect(countryName("ZZ", "en")).toBe("Unknown");
    expect(countryName("ZZ")).toBe("알 수 없음");
    expect(countryLabel(countryOf("JP")!, "en")).toBe("Japan");
  });

  it("searches both languages whichever one it is speaking", () => {
    // Typed in the other language, found all the same.
    expect(searchCountries("대한", "en")[0].code).toBe("KR");
    expect(searchCountries("south korea", "ko")[0].code).toBe("KR");
    expect(searchCountries("kr", "en")[0].code).toBe("KR");
    // The untyped list follows the language it is shown in.
    expect(searchCountries("", "en")[0].english.localeCompare(searchCountries("", "en")[1].english, "en"))
      .toBeLessThan(0);
    expect(searchCountries("", "ko")[0].name.localeCompare(searchCountries("", "ko")[1].name, "ko"))
      .toBeLessThan(0);
  });
});

it("points at the drawing of a country's flag", () => {
  // The drawings are copied into public/flags/ before the site is built.
  expect(flagUrl("KR")).toBe("/flags/kr.svg");
  expect(flagUrl("kr")).toBe(flagUrl("KR"));
  expect(flagUrl("K1")).toBe("");
  expect(flagUrl(null)).toBe("");
});
