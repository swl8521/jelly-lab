export const CLICKS_PER_ROCK = 5;
export const HOLD_DURATION_MS = 1500;

/** Partial damage survives camera movement, but is not persisted across reloads. */
export class MiningHealth {
  private remaining = new Map<string, number>();
  hp(id: string): number { return this.remaining.get(id) ?? 1; }
  /** Returns the health left, 0 once the rock is ready to collect. */
  damage(id: string, amount: number): number {
    if (!Number.isFinite(amount) || amount <= 0) return this.hp(id);
    let next = Math.max(0, this.hp(id) - amount);
    if (next < 1e-8) next = 0;
    this.remaining.set(id, next);
    return next;
  }
  /** Drops collected rocks so the map does not grow over a long session. */
  forget(ids: readonly string[]) { for (const id of ids) this.remaining.delete(id); }
}
