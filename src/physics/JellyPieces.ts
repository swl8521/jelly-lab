import type { PhysicsWorld } from "./PhysicsWorld";

export interface JellyPiece {
  id: number;
  x: number;
  y: number;
  z: number;
}

export interface JellyPiecesOptions {
  /** How many are out on the floor at once. */
  count?: number;
  /** How far from the middle they are scattered. */
  extent?: number;
  radius?: number;
  /** Volume each one adds, as a fraction of a jelly's own. */
  volumeFraction?: number;
  random?: () => number;
}

/**
 * Little morsels on the floor that a jelly grows by touching.
 *
 * They are not simulated. A jelly is 726 constraints and solving them is
 * almost the whole cost of a step, so a dozen simulated crumbs would cost a
 * dozen jellies. These are positions with a radius: they do not fall, roll,
 * or get pushed, and the only thing that happens to them is being eaten.
 */
export class JellyPieces {
  private readonly count: number;
  private readonly extent: number;
  private readonly random: () => number;
  readonly radius: number;
  readonly volumeFraction: number;

  private readonly live: JellyPiece[] = [];
  private nextId = 1;

  constructor(options: JellyPiecesOptions = {}) {
    this.count = options.count ?? 6;
    this.extent = options.extent ?? 5;
    this.radius = options.radius ?? 0.18;
    this.volumeFraction = options.volumeFraction ?? 0.12;
    this.random = options.random ?? Math.random;

    if (!Number.isInteger(this.count) || this.count < 0) {
      throw new Error("Piece count must be a non-negative integer");
    }
    if (!Number.isFinite(this.extent) || this.extent <= 0) {
      throw new Error("Piece extent must be finite and positive");
    }
    if (!Number.isFinite(this.radius) || this.radius <= 0) {
      throw new Error("Piece radius must be finite and positive");
    }
  }

  get pieces(): readonly JellyPiece[] {
    return this.live;
  }

  /** Puts out as many as are missing, at fresh places on the floor. */
  refill(): void {
    while (this.live.length < this.count) {
      this.live.push({
        id: this.nextId++,
        x: (this.random() * 2 - 1) * this.extent,
        y: this.radius,
        z: (this.random() * 2 - 1) * this.extent,
      });
    }
  }

  clear(): void {
    this.live.length = 0;
  }

  /**
   * Eats whatever the given bodies are touching, and returns which bodies ate.
   *
   * A piece goes to one body only: whoever is found touching it first. Two
   * jellies arriving together is a race, and splitting the morsel between
   * them would be stranger than one of them simply getting it.
   */
  collect(
    world: PhysicsWorld,
    bodyIds: readonly string[],
  ): string[] {
    const fed: string[] = [];

    for (let i = this.live.length - 1; i >= 0; i--) {
      const piece = this.live[i];
      const eater = this.bodyTouching(world, bodyIds, piece);
      if (!eater) continue;

      this.live.splice(i, 1);
      fed.push(eater);
    }

    return fed;
  }

  private bodyTouching(
    world: PhysicsWorld,
    bodyIds: readonly string[],
    piece: JellyPiece,
  ): string | null {
    for (const bodyId of bodyIds) {
      const reach = this.radius + world.bodyCollisionRadiusOf(bodyId);
      const reachSquared = reach * reach;

      for (const particle of world.getBodyParticles(bodyId)) {
        const dx = particle.position.x - piece.x;
        const dy = particle.position.y - piece.y;
        const dz = particle.position.z - piece.z;

        if (dx * dx + dy * dy + dz * dz <= reachSquared) return bodyId;
      }
    }

    return null;
  }
}
