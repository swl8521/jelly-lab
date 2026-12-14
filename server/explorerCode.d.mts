/** The explorer code: the name of one record on this server. */

export const CODE_ALPHABET: string;
export const CODE_LENGTH: number;

/** A code nobody has had before: sixteen letters, eighty bits. */
export function makeCode(bytes?: Uint8Array): string;
/** What somebody typed, as the one code it can only have been - or null. */
export function normaliseCode(text: unknown): string | null;
/** A code as it is shown: four letters at a time. */
export function codeGroups(code: string): string;
/** The only form of a code this server keeps. */
export function hashCode(secret: string, code: string): string;
