/** What a rock turns out to be, worked out with a key no browser has. */

export const PRIZED_BELOW: number;
export const SCORE_VALUE: Record<"common" | "rare" | "hero" | "legendary", number>;

export type RockGrade = "common" | "rare" | "hero" | "legendary";

export interface Judge {
  gradeOf(id: unknown): RockGrade;
  /** The roll an id stands for, from 0 to 1. For tests and for nothing else. */
  rollOf(id: string): number;
  isPrized(id: unknown): boolean;
  worthOf(ids: unknown): number;
  specimenOf(id: unknown): string | null;
}

export function createJudge(options?: { file?: string | null; secret?: string }): Judge;
