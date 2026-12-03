/**
 * Picks out each swing of a wobble from a stream of levels.
 *
 * A jelly does not hum, it goes blub: the sound belongs to the moments the
 * wobble turns over, not to the whole time it is moving. This watches the
 * level rise and reports the top of each rise, which is one swing of the
 * jiggle. Holding a note across them is what makes a massager, not a jelly.
 */
export class WobblePulse {
  private readonly threshold: number;
  private readonly gap: number;
  private rising = false;
  private peak = 0;
  private since = Infinity;

  /**
   * `threshold` is the smallest swing worth a sound; `gap` is the least
   * time between two of them, so one shake is not a machine gun.
   */
  constructor(threshold = 0.1, gap = 0.08) {
    if (!Number.isFinite(threshold) || threshold <= 0) {
      throw new Error("Threshold must be finite and positive");
    }
    if (!Number.isFinite(gap) || gap < 0) {
      throw new Error("Gap must be finite and not negative");
    }

    this.threshold = threshold;
    this.gap = gap;
  }

  /** The size of a swing that just turned over, or 0 for nothing yet. */
  feed(level: number, deltaTime: number): number {
    if (!Number.isFinite(level) || level < 0) return 0;
    if (Number.isFinite(deltaTime) && deltaTime > 0) this.since += deltaTime;

    if (level > this.peak) {
      this.peak = level;
      this.rising = true;
      return 0;
    }

    // Falling again: whatever it reached is the swing.
    const reached = this.peak;
    const turned = this.rising;
    this.rising = false;
    this.peak = level;

    if (!turned || reached < this.threshold) return 0;
    if (this.since < this.gap) return 0;

    this.since = 0;
    return reached;
  }

  reset(): void {
    this.rising = false;
    this.peak = 0;
    this.since = Infinity;
  }
}
