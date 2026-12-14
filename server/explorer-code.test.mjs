import { expect, it } from "vitest";
import { CODE_ALPHABET, CODE_LENGTH, codeGroups, hashCode, makeCode, normaliseCode } from "./explorerCode.mjs";
import {
  CODE_ALPHABET as PAGE_ALPHABET, CODE_LENGTH as PAGE_LENGTH,
  codeGroups as pageGroups, normaliseCode as pageNormalise,
} from "../src/shared/explorerCode";

it("makes a code of sixteen letters, all of them in the alphabet", () => {
  // The alphabet leaves out the four letters Crockford leaves out, so a code
  // cannot hold a letter that could be read as another.
  expect(CODE_ALPHABET).toHaveLength(32);
  expect(new Set(CODE_ALPHABET).size).toBe(32);
  for (const letter of "ILOU") expect(CODE_ALPHABET).not.toContain(letter);

  for (let tries = 0; tries < 50; tries++) {
    const code = makeCode();
    expect(code).toHaveLength(CODE_LENGTH);
    for (const letter of code) expect(CODE_ALPHABET).toContain(letter);
  }
  // Sixteen of thirty-two is eighty bits: two codes are never the same one.
  const many = new Set(Array.from({ length: 200 }, () => makeCode()));
  expect(many.size).toBe(200);
});

it("reads back a code however it was written down", () => {
  const code = "0123456789ABCDEF";
  expect(codeGroups(code)).toBe("0123-4567-89AB-CDEF");
  // Lower case, the dashes it is shown with, spaces somebody typed, and the
  // letters people write for the ones that are not in the alphabet.
  for (const written of ["0123-4567-89AB-CDEF", "0123 4567 89ab cdef", "0123456789abcdef",
    " 0123-4567-89AB-CDEF ", "o123-4567-89ab-cdef".replace("o", "O")]) {
    expect(normaliseCode(written)).toBe(code);
  }
  // `I` and `l` are ones; `O` is a zero. That is the whole of the folding.
  expect(normaliseCode("IlO3-4567-89AB-CDEF")).toBe("1103456789ABCDEF");
  // Anything else at all is not a code.
  for (const wrong of ["", "0123456789ABCDE", "0123456789ABCDEFG", "0123-4567-89AB-CDE!",
    "U123456789ABCDEF", null, 7, {}, "x".repeat(200)]) {
    expect(normaliseCode(wrong)).toBe(null);
  }
});

it("keeps a code only as a hash, and a different secret opens nothing", () => {
  const code = makeCode();
  const hashed = hashCode("a-key-for-the-tests-only-0123456789", code);
  expect(hashed).not.toContain(code);
  // The same code hashes the same way however it was written down.
  expect(hashCode("a-key-for-the-tests-only-0123456789", normaliseCode(codeGroups(code).toLowerCase())))
    .toBe(hashed);
  // Lose the secret and every code is lost with it.
  expect(hashCode("another-key-entirely-0123456789ab", code)).not.toBe(hashed);
});

it("writes and reads a code the same way on the page as on the server", () => {
  // The page shows a code and tidies up what is typed; the server is the only
  // one that makes or checks them. Both have to spell it the same.
  expect(PAGE_ALPHABET).toBe(CODE_ALPHABET);
  expect(PAGE_LENGTH).toBe(CODE_LENGTH);
  for (let tries = 0; tries < 20; tries++) {
    const code = makeCode();
    expect(pageGroups(code)).toBe(codeGroups(code));
    expect(pageNormalise(codeGroups(code).toLowerCase())).toBe(normaliseCode(codeGroups(code)));
  }
  for (const wrong of ["", "nope", "0123456789ABCDE"]) {
    expect(pageNormalise(wrong)).toBe(normaliseCode(wrong));
  }
});
