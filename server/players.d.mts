import type { PlayerRecord } from "./shared-api.d.mts";

/** The id as it is stored (lower case, letters/digits/-/_), or null. */
export function tidyId(value: unknown): string | null;

/** The nickname as it is stored, trimmed and capped, or null. */
export function tidyName(value: unknown): string | null;

/** A tune's name as it is stored, or null if it is not one. */
export function tidyTune(value: unknown): string | null;

export function createPlayers(options?: {
  /** Where the records are kept. Defaults to `data/players.json`. */
  file?: string;
  now?: () => number;
  /** How long to wait for more changes before writing the file. */
  saveAfterMs?: number;
}): {
  readonly size: number;
  read(id: unknown): PlayerRecord | null;
  claim(id: unknown): PlayerRecord | null;
  rename(id: unknown, to: unknown): PlayerRecord | null;
  record(id: unknown, patch?: {
    secondsMore?: number;
    tunesMore?: number;
    morselsMore?: number;
    rooms?: number;
    at?: { x: number; y: number; z: number } | null;
    code?: string;
    color?: number;
    form?: "jelly" | "blob";
    played?: string;
  }): PlayerRecord | null;
  mark(
    id: unknown,
    tune: unknown,
    what: "liked" | "starred",
    want: boolean,
  ): PlayerRecord | null;
  likes(): Record<string, number>;
  save(): void;
  close(): void;
};
