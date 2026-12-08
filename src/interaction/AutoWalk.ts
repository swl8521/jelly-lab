import { walkPush } from "../engine/walkTo";
import { SEED_REST_RADIUS } from "../shared/awakening";

type Spot = { x: number; y: number; z: number };

/** Stops on arrival, after five seconds without progress, or after a long trip. */
export class AutoWalk {
  private target: Spot | null = null;
  private started = 0;
  private progressed = 0;
  private best = Infinity;

  start(target: Spot, now: number): void {
    this.target = { ...target };
    this.started = this.progressed = now;
    this.best = Infinity;
  }

  cancel(): void { this.target = null; }
  get active(): boolean { return this.target !== null; }

  push(from: Spot, now: number): { x: number; z: number } | null {
    if (!this.target) return null;
    const length = Math.hypot(from.x, from.y, from.z);
    const targetLength = Math.hypot(this.target.x, this.target.y, this.target.z);
    const distance = Math.hypot(from.x / length - this.target.x / targetLength,
      from.y / length - this.target.y / targetLength, from.z / length - this.target.z / targetLength) * length;
    if (distance < this.best - 0.15) { this.best = distance; this.progressed = now; }
    if (distance < SEED_REST_RADIUS || now - this.progressed > 5000 || now - this.started > 30000) {
      this.cancel();
      return null;
    }
    return walkPush(from, this.target);
  }
}
