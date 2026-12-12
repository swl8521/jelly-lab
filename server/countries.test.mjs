import { expect, it } from "vitest";
import { COUNTRY_CODES, isCountry, readCountry } from "./countries.mjs";
import { COUNTRIES, countryName, searchCountries } from "../src/shared/countries";

it("keeps the server's codes and the picker's list the same", () => {
  expect(COUNTRY_CODES.size).toBe(249);
  expect(COUNTRIES).toHaveLength(COUNTRY_CODES.size);
  // Neither side may hold a country the other does not: the server would
  // refuse a choice the picker offers, or keep score nobody can read.
  expect([...COUNTRIES.map(country => country.code)].sort())
    .toEqual([...COUNTRY_CODES].sort());
  for (const country of COUNTRIES) {
    expect(country.name).not.toBe("");
    expect(country.english).not.toBe("");
    expect(countryName(country.code)).toBe(country.name);
  }
});

it("reads a country code, and refuses anything that is not one", () => {
  expect(isCountry("KR")).toBe(true);
  expect(readCountry("kr")).toBe("KR");
  for (const nonsense of ["", "ZZ", "KOR", "K", null, 7, {}, "KR;DROP"]) {
    expect(isCountry(nonsense)).toBe(false);
    expect(readCountry(nonsense)).toBe(null);
  }
});

it("finds a country by Korean name, English name or code", () => {
  expect(searchCountries("kr")[0].code).toBe("KR");
  expect(searchCountries("대한")[0].code).toBe("KR");
  expect(searchCountries("korea").map(country => country.code)).toContain("KP");
  // A name that starts with what was typed comes first.
  expect(searchCountries("미국")[0].code).toBe("US");
  expect(searchCountries("")).toHaveLength(COUNTRIES.length);
  expect(searchCountries("없는나라")).toEqual([]);
});
