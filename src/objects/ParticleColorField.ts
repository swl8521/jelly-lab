import type { Particle } from "../physics/Particle";
import type { BondConstraint } from "../physics/constraints/BondConstraint";
import type { VertexBinding } from "../physics/deformation/LatticeDeformer";

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/**
 * Seconds for a fully matured bond to even out the colours across it.
 *
 * Pigment really does diffuse through a gel, but over hours. Like the bond
 * maturity time this is compressed on purpose so the mixing is visible while
 * playing, and it is not a measured value.
 */
export const DEFAULT_COLOR_MIX_SECONDS = 2;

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
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error("Delta time must be a finite positive number");
    }
    if (bonds.length === 0) return;

    let moved = false;

    for (const bond of bonds) {
      const maturity = bond.maturity;
      if (maturity <= 0) continue;

      const first = this.colors.get(bond.particleA);
      const second = this.colors.get(bond.particleB);
      if (!first || !second) continue;

      const rate = Math.min(1, (maturity * deltaTime) / this.mixSeconds);
      if (rate <= 0) continue;

      const midR = (first.r + second.r) / 2;
      const midG = (first.g + second.g) / 2;
      const midB = (first.b + second.b) / 2;

      if (Math.abs(first.r - midR) + Math.abs(first.g - midG)
        + Math.abs(first.b - midB) < 1e-9) {
        continue;
      }

      first.r += (midR - first.r) * rate;
      first.g += (midG - first.g) * rate;
      first.b += (midB - first.b) * rate;

      second.r += (midR - second.r) * rate;
      second.g += (midG - second.g) * rate;
      second.b += (midB - second.b) * rate;

      moved = true;
    }

    if (moved) this._version++;
  }
}
