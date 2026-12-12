/** Rolls below this are rare, hero or legendary; above it, plain material. */
export const PRIZED_BELOW: number;

/** The seed of the pile a rock id belongs to, or null for an ordinary rock. */
export function eventSeedOf(id: unknown): number | null;

/** The grade a rock id stands for; anything unreadable is common. */
export function gradeOf(id: unknown): "common" | "rare" | "hero" | "legendary";

/** What one rock of each grade is worth in shards, and so to a country. */
export const SHARD_VALUE: Record<"common" | "rare" | "hero" | "legendary", number>;

/** What these rock ids are worth to a country, read from the ids themselves. */
export function worthOf(ids: unknown): number;

/** Whether a rock id is one the room shares: rare and above, or any pile rock. */
export function isPrized(id: unknown): boolean;
