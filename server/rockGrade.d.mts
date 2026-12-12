/** Rolls below this are rare, hero or legendary; above it, plain material. */
export const PRIZED_BELOW: number;

/** The seed of the pile a rock id belongs to, or null for an ordinary rock. */
export function eventSeedOf(id: unknown): number | null;

/** Whether a rock id is one the room shares: rare and above, or any pile rock. */
export function isPrized(id: unknown): boolean;
