import type { Particle } from "../physics/Particle";
import type { BondConstraint } from "../physics/constraints/BondConstraint";
import type { VertexBinding } from "../physics/deformation/LatticeDeformer";

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/**
 * Seconds for one neighbouring pair to even out.
 *
 * This is a per-link time, not the time for a whole jelly: diffusion slows
 * with the square of the distance, so evening out across two merged jellies
 * (about eight lattice links) takes roughly 36 times this. At 0.3 s that is
 * around ten seconds, which is slow enough to watch and fast enough to reach.
 *
 * Pigment really does diffuse through a gel, but over hours. Like the bond
 * maturity time this is compressed on purpose, and it is not a measured value.
 */
export const DEFAULT_COLOR_MIX_SECONDS = 0.3;

export interface ColorAssignment {
  particles: readonly Particle[];
  color: Rgb;
}

/**
 * A colour per particle, mixed across bonds.
 *
 * Mixing is the one part of merging that makes two jellies read as a single
 * body: the lattices and meshes stay separate, so without it the seam is
 * always visible. The colour follows the bond's maturity, so a fresh contact
 * barely bleeds and a fully merged interface evens out.
 */
export class ParticleColorField {
  private readonly colors = new Map<Particle, Rgb>();
  private readonly mixSeconds: number;
  private _version = 0;

  constructor(
    assignments: readonly ColorAssignment[] = [],
    mixSeconds: number = DEFAULT_COLOR_MIX_SECONDS,
  ) {
    if (!Number.isFinite(mixSeconds) || mixSeconds <= 0) {
      throw new Error("Colour mix seconds must be finite and positive");
    }

    this.mixSeconds = mixSeconds;

    for (const assignment of assignments) {
      for (const particle of assignment.particles) {
        this.colors.set(particle, { ...assignment.color });
      }
    }
  }

  /** Changes whenever a colour moved, so meshes can skip untouched frames. */
  get version(): number {
    return this._version;
  }

  /** Resets these particles to one colour, discarding what they had mixed. */
  assign(particles: readonly Particle[], color: Rgb): void {
    for (const particle of particles) {
      this.colors.set(particle, { ...color });
    }
    this._version++;
  }

  /** Drops particles that are no longer in the scene. */
  forget(particles: readonly Particle[]): void {
    for (const particle of particles) this.colors.delete(particle);
  }

  colorOf(particle: Particle): Rgb | undefined {
    return this.colors.get(particle);
  }

  /** The binding's weighted colour, using the same weights as its position. */
  evaluate(binding: VertexBinding, target: Rgb): Rgb {
    target.r = 0;
    target.g = 0;
    target.b = 0;

    let totalWeight = 0;

    for (let i = 0; i < binding.particles.length; i++) {
      const color = this.colors.get(binding.particles[i]);
      if (!color) continue;

      const weight = binding.weights[i];

      target.r += color.r * weight;
      target.g += color.g * weight;
      target.b += color.b * weight;
      totalWeight += weight;
    }

    // Guard against a binding whose particles have no colour assigned.
    if (totalWeight > 0 && Math.abs(totalWeight - 1) > 1e-9) {
      target.r /= totalWeight;
      target.g /= totalWeight;
      target.b /= totalWeight;
    }

    return target;
  }

  mean(particles: readonly Particle[], target: Rgb): Rgb {
    target.r = 0;
    target.g = 0;
    target.b = 0;

    let count = 0;

    for (const particle of particles) {
      const color = this.colors.get(particle);
      if (!color) continue;

      target.r += color.r;
      target.g += color.g;
      target.b += color.b;
      count++;
    }

    if (count > 0) {
      target.r /= count;
      target.g /= count;
      target.b /= count;
    }

    return target;
  }

  /**
   * Moves the colours of every bonded pair toward their average.
   *
   * Each pair moves symmetrically, so the sum of all colours is unchanged: no
   * colour is created or lost, it only spreads. A fully bonded pair therefore
   * settles on the average of what went in.
   */
  diffuse(bonds: readonly BondConstraint[], deltaTime: number): void {
    this.requireDeltaTime(deltaTime);
    if (bonds.length === 0) return;

    let moved = false;

    for (const bond of bonds) {
      const maturity = bond.maturity;
      if (maturity <= 0) continue;

      const rate = Math.min(1, (maturity * deltaTime) / this.mixSeconds);
      if (this.mixPair(bond.particleA, bond.particleB, rate)) moved = true;
    }

    if (moved) this._version++;
  }

  /**
   * Spreads colour through a single jelly, along the links of its own lattice.
   *
   * Without this the colour would only ever change at a seam: pigment that
   * crossed a bond would sit in the outer layer and never reach the inside, so
   * two merged jellies could not end up one colour. Diffusion happens through
   * the material, not only at the interface.
   */
  diffuseWithin(
    links: readonly { particleA: Particle; particleB: Particle }[],
    deltaTime: number,
  ): void {
    this.requireDeltaTime(deltaTime);
    if (links.length === 0) return;

    const rate = Math.min(1, deltaTime / this.mixSeconds);
    let moved = false;

    for (const link of links) {
      if (this.mixPair(link.particleA, link.particleB, rate)) moved = true;
    }

    if (moved) this._version++;
  }

  /** Moves two colours toward their average. True when anything moved. */
  private mixPair(first: Particle, second: Particle, rate: number): boolean {
    if (rate <= 0) return false;

    const a = this.colors.get(first);
    const b = this.colors.get(second);
    if (!a || !b) return false;

    const midR = (a.r + b.r) / 2;
    const midG = (a.g + b.g) / 2;
    const midB = (a.b + b.b) / 2;

    if (Math.abs(a.r - midR) + Math.abs(a.g - midG) + Math.abs(a.b - midB) < 1e-9) {
      return false;
    }

    a.r += (midR - a.r) * rate;
    a.g += (midG - a.g) * rate;
    a.b += (midB - a.b) * rate;

    b.r += (midR - b.r) * rate;
    b.g += (midG - b.g) * rate;
    b.b += (midB - b.b) * rate;

    return true;
  }

  private requireDeltaTime(deltaTime: number): void {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error("Delta time must be a finite positive number");
    }
  }
}
