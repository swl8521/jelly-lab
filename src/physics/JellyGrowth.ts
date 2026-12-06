import type { JellyBody } from "./createDemoSimulation";
import type { PhysicsWorld } from "./PhysicsWorld";

/** How much bigger a jelly may get, measured along one edge. */
export const MAX_JELLY_SCALE = 2;
/** How much wider a jelly gets per second while it is growing. */
export const GROW_RATE = 0.6;

interface Growing {
  body: JellyBody;
  /** Applied so far, so each step only has to apply the difference. */
  applied: number;
  wanted: number;
  /**
   * The biggest it has ever been asked for: what has been paid for.
   *
   * Kept apart from `wanted` so a jelly can be turned down without losing
   * it. Eating and buying raise this; the dial only moves `wanted`, between
   * the size it was built at and this.
   */
  peak: number;
  /** How many morsels it has taken, for telling the eater how it is going. */
  fed: number;
}

/**
 * Makes a jelly bigger by stretching the shape it is trying to hold.
 *
 * The lattice is a fixed 4x4x4; its size lives entirely in the rest values of
 * its constraints. Scaling those is enough, and the surface follows because
 * it is bound to the lattice. Nothing is rebuilt and no particle is added.
 *
 * Growth is spread over a short time rather than applied at once. A rest
 * volume that jumps leaves every tetrahedron far from where it should be, and
 * the solver answers that with a shove big enough to turn one inside out.
 */
export class JellyGrowth {
  private readonly growing = new Map<string, Growing>();
  private readonly rate: number;
  private readonly maxScale: number;

  constructor(ratePerSecond: number = GROW_RATE, maxScale: number = MAX_JELLY_SCALE) {
    if (!Number.isFinite(ratePerSecond) || ratePerSecond <= 0) {
      throw new Error("Grow rate must be finite and positive");
    }
    if (!Number.isFinite(maxScale) || maxScale < 1) {
      throw new Error("Max scale must be at least 1");
    }

    this.rate = ratePerSecond;
    this.maxScale = maxScale;
  }

  /** Starts tracking a jelly at its built size. */
  add(bodyId: string, body: JellyBody): void {
    if (this.growing.has(bodyId)) return;
    this.growing.set(bodyId, { body, applied: 1, wanted: 1, peak: 1, fed: 0 });
  }

  forget(bodyId: string): void {
    this.growing.delete(bodyId);
  }

  /** Rebase after a topology change. Caller moves particles to match the new rest size atomically. */
  rebase(bodyId: string, scale: number): void {
    if (!Number.isFinite(scale) || scale < 1 || scale > this.maxScale) throw new Error("Invalid rebased scale");
    const state = this.growing.get(bodyId);
    if (!state) throw new Error("Unknown growing body");
    scaleRest(state.body, scale / state.applied);
    state.applied = scale;
    state.wanted = scale;
    state.peak = scale;
    state.fed = 0;
  }

  clear(): void {
    this.growing.clear();
  }

  /** Edge length relative to the size the jelly was built at. */
  scaleOf(bodyId: string): number {
    return this.growing.get(bodyId)?.applied ?? 1;
  }

  /** The biggest it has been asked for: as big as the dial may go. */
  peakOf(bodyId: string): number {
    return this.growing.get(bodyId)?.peak ?? 1;
  }

  /**
   * Sets a jelly anywhere between the size it was built at and the biggest
   * this world allows.
   *
   * The dial used to stop at `peak`, the biggest it had been fed or bought
   * up to. Nothing is earned here any more, so the whole range is open and
   * `peak` is left to say how far it has actually been. A smaller jelly
   * reaches less far, which is the point of being able to turn it down - a
   * big one takes two morsels of a tune in a pass where a small one takes
   * the one it is standing on.
   */
  setScale(bodyId: string, scale: number): boolean {
    const state = this.growing.get(bodyId);
    if (!state || !Number.isFinite(scale)) return false;

    state.wanted = Math.min(this.maxScale, Math.max(1, scale));
    state.peak = Math.max(state.peak, state.wanted);
    return true;
  }

  /** Morsels taken so far. */
  fedCountOf(bodyId: string): number {
    return this.growing.get(bodyId)?.fed ?? 0;
  }

  /**
   * How many morsels of this size make a jelly full.
   *
   * Volume goes as the cube of the edge, so each one widens the jelly by far
   * less than it adds: a count is the only honest way to say how far along
   * eating is, because the width barely moves per bite.
   */
  piecesToFull(volumeFraction: number): number {
    if (!Number.isFinite(volumeFraction) || volumeFraction <= 0) {
      throw new Error("Volume fraction must be finite and positive");
    }
    return Math.ceil(Math.log(this.maxScale) / (Math.log(1 + volumeFraction) / 3));
  }

  /** The widest a jelly here may get, measured along one edge. */
  get limit(): number {
    return this.maxScale;
  }

  isFull(bodyId: string): boolean {
    const state = this.growing.get(bodyId);
    return state !== undefined && state.peak >= this.maxScale;
  }

  /**
   * Asks for this much more volume. Volume goes as the cube of the edge, so
   * swallowing something half the jelly's size is nowhere near half again as
   * wide.
   */
  addVolume(bodyId: string, volumeFraction: number): boolean {
    const state = this.growing.get(bodyId);
    if (!state || !Number.isFinite(volumeFraction) || volumeFraction <= 0) return false;
    if (state.peak >= this.maxScale) return false;

    const wanted = state.peak * Math.cbrt(1 + volumeFraction);
    state.peak = Math.min(this.maxScale, wanted);
    state.wanted = state.peak;
    state.fed++;

    return true;
  }

  /**
   * Moves each jelly a step toward the size it was asked for, and keeps its
   * contact reach in step with it.
   */
  advance(world: PhysicsWorld, deltaTime: number, baseRadius: number): void {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error("Delta time must be a finite positive number");
    }

    for (const [bodyId, state] of this.growing) {
      if (state.applied === state.wanted) continue;
      // Nobody is watching this one and it is not being stepped, so it is not
      // growing either. What it has eaten is kept: it goes on from here when
      // somebody arrives.
      if (world.isBodyFrozen(bodyId)) continue;

      // A steady rate rather than an easing curve, so growing actually
      // finishes instead of creeping toward the size for ever.
      const remaining = state.wanted - state.applied;
      const step = Math.min(Math.abs(remaining), this.rate * deltaTime);
      const reached = state.applied + Math.sign(remaining) * step;

      scaleRest(state.body, reached / state.applied);
      state.applied = reached;

      world.setBodyCollisionRadius(bodyId, baseRadius * reached);
      // A sleeping jelly skips its constraints, so it would hold the old
      // shape and never actually grow.
      world.wakeBody(bodyId);
    }
  }
}

/** Stretches the rest shape of one jelly by an edge factor. */
export function scaleRest(body: JellyBody, factor: number): void {
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new Error("Scale factor must be finite and positive");
  }
  if (factor === 1) return;

  for (const group of [
    body.constraints.structural,
    body.constraints.shear,
    body.constraints.bending,
  ]) {
    for (const link of group) link.restLength *= factor;
  }

  const volumeFactor = factor ** 3;
  for (const tet of body.constraints.volume) tet.restVolume *= volumeFactor;
}
