/** Every ISO 3166-1 alpha-2 code the room keeps score for. */
export const COUNTRY_CODES: Set<string>;

/** Whether a value is a country code this room keeps score for. */
export function isCountry(code: unknown): boolean;

/** A country code as the register stores it, or null for anything else. */
export function readCountry(code: unknown): string | null;
