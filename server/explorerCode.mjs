import { createHmac, randomBytes } from "node:crypto";

/**
 * The explorer code: the name of one record on this server.
 *
 * Not an account. There is no sign-in on the Moon and nothing about anybody
 * is asked for, so a code is the whole of what connects a browser to what it
 * has mined. Whoever holds it holds the record, and losing it loses the
 * record - there is no address to send a new one to.
 *
 * **Crockford Base32, sixteen letters, eighty bits.** Shown in fours
 * (`A1B2-C3D4-E5F6-G7H8`) and read back loosely: the alphabet leaves out
 * `I`, `L`, `O` and `U`, and {@link normaliseCode} folds the letters people
 * write for them back into the ones that are in it. Taking the confusable
 * letters out and *also* folding them in is what makes a code survive being
 * copied off a screen onto paper and typed back in on a phone.
 *
 * The server keeps **only a keyed hash** ({@link hashCode}). A code is in
 * one answer, once, and cannot be read back out of the file - which is why
 * the only way to replace one that was seen over a shoulder is to issue a
 * new one.
 */

/** Crockford's alphabet: ten digits and twenty-two letters, no I L O U. */
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** How many letters a code has. Sixteen of thirty-two is eighty bits. */
export const CODE_LENGTH = 16;
/** How many letters a group is shown in. */
const GROUP = 4;

/**
 * A code nobody has had before.
 *
 * Thirty-two is a power of two and a byte holds two hundred and fifty-six,
 * so one byte a letter is an even roll with nothing to reject.
 */
export function makeCode(bytes = randomBytes(CODE_LENGTH)) {
  let code = "";
  for (let at = 0; at < CODE_LENGTH; at++) code += CODE_ALPHABET[bytes[at] % CODE_ALPHABET.length];
  return code;
}

/**
 * What somebody typed, as the one code it can only have been - or null.
 *
 * Spaces and dashes go, lower case comes up, and the letters that are not in
 * the alphabet become the ones they were read as: `I` and `L` are ones, `O`
 * is a zero. Anything else at all, or the wrong length, is not a code.
 */
export function normaliseCode(text) {
  if (typeof text !== "string" || text.length > 64) return null;
  let code = "";
  for (const letter of text.toUpperCase()) {
    if (letter === " " || letter === "-" || letter === "_" || letter === "\t") continue;
    const read = letter === "I" || letter === "L" ? "1" : letter === "O" ? "0" : letter;
    if (!CODE_ALPHABET.includes(read)) return null;
    code += read;
    if (code.length > CODE_LENGTH) return null;
  }
  return code.length === CODE_LENGTH ? code : null;
}

/** A code as it is shown: four letters at a time. */
export function codeGroups(code) {
  const groups = [];
  for (let at = 0; at < code.length; at += GROUP) groups.push(code.slice(at, at + GROUP));
  return groups.join("-");
}

/**
 * The only form of a code this server keeps.
 *
 * The same secret that keys the browser tokens (`server/lab.mjs`), so losing
 * it loses every code and every record's key together: `data/lab.json` is
 * the file to back up.
 */
export function hashCode(secret, code) {
  return createHmac("sha256", secret).update(`code\n${code}`).digest("base64url").slice(0, 32);
}
