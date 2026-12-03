interface Positioned {
  position: { x: number; y: number; z: number };
}

/**
 * How much a jelly is wobbling, as opposed to travelling.
 *
 * The whole body sliding across the floor is not a wobble, so each
 * particle's movement is measured against the body's own: what is left is
 * the jelly shaking inside itself. That is the part you can hear.
 *
 * Positions rather than velocities, because the room's jellies have none:
 * they arrive as coordinates interpolated between two snapshots.
 */
export class WobbleMeter {
  private readonly previous = new Map<string, Float64Array>();

  /** Mean internal speed, in world units a second. */
  sample(bodyId: string, particles: readonly Positioned[], deltaTime: number): number {
    const count = particles.length;
    if (count === 0 || !Number.isFinite(deltaTime) || deltaTime <= 0) return 0;

    const current = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) {
      const { position } = particles[i];
      current[i * 3] = position.x;
      current[i * 3 + 1] = position.y;
      current[i * 3 + 2] = position.z;
    }

    const before = this.previous.get(bodyId);
    this.previous.set(bodyId, current);

    // Nothing to compare the first frame with, and a jelly that has just
    // been added has not moved yet whatever its coordinates say.
    if (!before || before.length !== current.length) return 0;

    let driftX = 0;
    let driftY = 0;
    let driftZ = 0;
    for (let i = 0; i < count; i++) {
      driftX += current[i * 3] - before[i * 3];
      driftY += current[i * 3 + 1] - before[i * 3 + 1];
      driftZ += current[i * 3 + 2] - before[i * 3 + 2];
    }
    driftX /= count;
    driftY /= count;
    driftZ /= count;

    let total = 0;
    for (let i = 0; i < count; i++) {
      const x = current[i * 3] - before[i * 3] - driftX;
      const y = current[i * 3 + 1] - before[i * 3 + 1] - driftY;
      const z = current[i * 3 + 2] - before[i * 3 + 2] - driftZ;
      total += Math.hypot(x, y, z);
    }

    return total / count / deltaTime;
  }

  forget(bodyId: string): void {
    this.previous.delete(bodyId);
  }

  clear(): void {
    this.previous.clear();
  }
}
