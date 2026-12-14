/**
 * Writing an explorer code out, and reading one back in.
 *
 * The code is made and checked on the server (`server/explorerCode.mjs`) and
 * this never sees a secret: what is here is only the shape of it, so a page
 * can show one in fours and tidy up what somebody types before sending it.
 * `server/explorer-code.test.mjs` holds the two to each other.
 */

/** Crockford's alphabet: ten digits and twenty-two letters, no I L O U. */
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** How many letters a code has. */
export const CODE_LENGTH = 16;
const GROUP = 4;

/** A code as it is shown: four letters at a time. */
export function codeGroups(code: string): string {
  const groups: string[] = [];
  for (let at = 0; at < code.length; at += GROUP) groups.push(code.slice(at, at + GROUP));
  return groups.join("-");
}

/**
 * What somebody typed, as the one code it can only have been - or null.
 *
 * The same reading the server does, so a page can tell at once that sixteen
 * letters have been typed. It is not a check: the server reads the code
 * again and only the server can say whether any record answers to it.
 */
export function normaliseCode(text: string): string | null {
  if (text.length > 64) return null;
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
