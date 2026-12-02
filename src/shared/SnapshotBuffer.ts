import type { SharedSnapshot } from "./SharedWorld";

export class SnapshotBuffer {
  private previous: SharedSnapshot | null = null;
  private latest: SharedSnapshot | null = null;
  private receivedAt = 0;
  push(snapshot: SharedSnapshot, now: number): void {
    if (this.latest && snapshot.sequence <= this.latest.sequence && snapshot.epoch === this.latest.epoch) return;
    this.previous = this.latest?.epoch === snapshot.epoch ? this.latest : snapshot;
    this.latest = snapshot;
    this.receivedAt = now;
  }
  sample(now: number): number[] | null {
    if (!this.latest || !this.previous) return null;
    const duration = Math.max(1, (this.latest.simulationTime - this.previous.simulationTime) * 1000);
    const alpha = Math.min(1, Math.max(0, (now - this.receivedAt) / duration));
    return this.latest.positions.map((position, index) => this.previous!.positions[index] * (1 - alpha) + position * alpha);
  }
}
