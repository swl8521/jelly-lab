import type { SharedBodySnapshot, SharedSnapshot } from "./SharedWorld";

/**
 * Holds the last two snapshots so the view can run between them.
 *
 * Bodies are matched by id, not by position in the list: jellies come and go
 * while the room is running, and a new one must not be drawn with the
 * previous jelly's coordinates.
 */
export class SnapshotBuffer {
  private previous: SharedSnapshot | null = null;
  private latest: SharedSnapshot | null = null;
  private receivedAt = 0;

  push(snapshot: SharedSnapshot, now: number): void {
    if (this.latest
      && snapshot.sequence <= this.latest.sequence
      && snapshot.epoch === this.latest.epoch) return;

    this.previous = this.latest?.epoch === snapshot.epoch ? this.latest : snapshot;
    this.latest = snapshot;
    this.receivedAt = now;
  }

  sample(now: number): SharedBodySnapshot[] | null {
    const latest = this.latest;
    const previous = this.previous;
    if (!latest || !previous) return null;

    const duration = Math.max(
      1,
      (latest.simulationTime - previous.simulationTime) * 1000,
    );
    const alpha = Math.min(1, Math.max(0, (now - this.receivedAt) / duration));

    const before = new Map(previous.bodies.map((body) => [body.id, body]));

    return latest.bodies.map((body) => {
      const start = before.get(body.id);

      // A jelly that was not in the previous snapshot has nothing to come
      // from, so it appears where it is rather than sliding in.
      if (!start) return body;

      return {
        id: body.id,
        owner: body.owner,
        color: body.color,
        positions: body.positions.map(
          (position, index) => start.positions[index] * (1 - alpha) + position * alpha,
        ),
        // Size is a readout rather than something drawn, so the latest value
        // is what to show. Sliding it between frames would only lag it.
        scale: body.scale,
        fed: body.fed,
        // The name over the jelly is not interpolated either - and it has to
        // be carried, or it reaches the scene only in the one frame a body
        // first appears in and the label is never drawn again.
        ...(body.name === undefined ? {} : { name: body.name }),
      };
    });
  }
}
