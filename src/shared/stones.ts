/**
 * The stones standing on the Moon.
 *
 * One is placed where a person lands and nothing takes it away but a
 * creature (2026-12-15 사용자 결정). Each carries a number, counting from
 * one, because the number is the point: it says how many have come here.
 */
export interface MoonStone {
  /** The number a person reads, as `MoonStone 1428`. */
  n: number;
  lat: number;
  lon: number;
  /** When it was placed, by the server's clock. */
  at: number;
}

/**
 * What a stone is called, in both languages.
 *
 * A proper name, so it is not translated - the ground already says
 * `Apollo 11 · Tranquility Base` in Latin letters in Korean. No thousands
 * separator: this is a number, not a quantity.
 */
export function stoneName(n: number): string {
  return `MoonStone ${n}`;
}

/** One stone as the server sends it, or null if that is not a stone. */
export function readStone(value: unknown): MoonStone | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const n = Number(row.n);
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) return null;
  return {
    n,
    lat: Math.max(-90, Math.min(90, Number(row.lat))),
    lon: Math.max(-180, Math.min(180, Number(row.lon))),
    at: Math.max(0, Math.floor(Number(row.at) || 0)),
  };
}
