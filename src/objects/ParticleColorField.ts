import { encodePigment, decodePigment, PIGMENT_CHANNELS } from "./PigmentMixing";
import { linearRgbToMaterial } from "./colorPreview";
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
 * A pigment mixture per particle, diffused across bonds and lattice links.
 *
 * Mixing is the one part of merging that makes two jellies read as a single
 * body: the lattices and meshes stay separate, so without it the seam is
 * always visible. The colour follows the bond's maturity, so a fresh contact
 * barely bleeds and a fully merged interface evens out.
 */
export class ParticleColorField {
  private readonly colors = new Map<Particle, {
    pigment: Float64Array; rgb: Rgb; material?: Rgb; dirty: boolean; pureKey: string | null;
  }>();
  private readonly blendBuffer = new Float64Array(PIGMENT_CHANNELS);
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

    for (const assignment of assignments) this.assign(assignment.particles, assignment.color);
    this._version = 0;
  }

  /** Changes whenever a colour moved, so meshes can skip untouched frames. */
  get version(): number {
    return this._version;
  }

  /** Resets these particles to one colour, discarding what they had mixed. */
  assign(particles: readonly Particle[], color: Rgb): void {
    const pigment = encodePigment(color);
    const pureKey = `${color.r},${color.g},${color.b}`;
    for (const particle of particles) {
      this.colors.set(particle, { pigment: pigment.slice(), rgb: { ...color }, dirty: false, pureKey });
    }
    this._version++;
  }

  /** Drops particles that are no longer in the scene. */
  forget(particles: readonly Particle[]): void {
    for (const particle of particles) this.colors.delete(particle);
  }

  colorOf(particle: Particle): Rgb | undefined {
    const entry = this.colors.get(particle);
    if (!entry) return undefined;
    if (entry.dirty) {
      decodePigment(entry.pigment, entry.rgb);
      entry.dirty = false;
      entry.material = undefined;
    }
    return entry.rgb;
  }

  /** A detached snapshot of the conserved mixture, useful for diagnostics/tests. */
  pigmentOf(particle: Particle): Float64Array | undefined {
    return this.colors.get(particle)?.pigment.slice();
  }

  evaluate(binding: VertexBinding, target: Rgb): Rgb {
    return this.blend(binding.particles, binding.weights, target);
  }

  /**
   * Render approximation: decode/tone-compensate each lattice particle once,
   * then interpolate material samples, just as the GPU interpolates vertices.
   * The simulation retains spectral mixtures, never these display colours.
   */
  evaluateSurface(binding: VertexBinding, target: Rgb): Rgb {
    target.r = target.g = target.b = 0;
    let totalWeight = 0;
    for (let i = 0; i < binding.particles.length; i++) {
      const entry = this.colors.get(binding.particles[i]);
      const weight = binding.weights[i];
      if (!entry || weight <= 0) continue;
      const rgb = this.colorOf(binding.particles[i])!;
      entry.material ??= linearRgbToMaterial(rgb, { r: 0, g: 0, b: 0 });
      target.r += entry.material.r * weight;
      target.g += entry.material.g * weight;
      target.b += entry.material.b * weight;
      totalWeight += weight;
    }
    if (totalWeight > 0 && totalWeight !== 1) {
      target.r /= totalWeight; target.g /= totalWeight; target.b /= totalWeight;
    }
    return target;
  }

  mean(particles: readonly Particle[], target: Rgb): Rgb {
    return this.blend(particles, undefined, target);
  }

  /** Interpolate mixtures before decoding, including at the rendered seam. */
  private blend(particles: readonly Particle[], weights: readonly number[] | undefined, target: Rgb): Rgb {
    let first: Particle | undefined;
    let pureKey: string | null = null;
    let uniform = true;
    for (let i = 0; i < particles.length; i++) {
      if (weights && weights[i] <= 0) continue;
      const entry = this.colors.get(particles[i]);
      if (!entry) continue;
      if (first === undefined) { first = particles[i]; pureKey = entry.pureKey; }
      if (pureKey === null || entry.pureKey !== pureKey) uniform = false;
    }
    if (first === undefined) { target.r = target.g = target.b = 0; return target; }
    if (uniform) {
      const color = this.colorOf(first)!;
      target.r = color.r; target.g = color.g; target.b = color.b;
      return target;
    }
    this.blendBuffer.fill(0);
    let totalWeight = 0;
    for (let i = 0; i < particles.length; i++) {
      const entry = this.colors.get(particles[i]);
      if (!entry) continue;
      const weight = weights?.[i] ?? 1;
      if (weight <= 0) continue;
      for (let channel = 0; channel < PIGMENT_CHANNELS; channel++) {
        this.blendBuffer[channel] += entry.pigment[channel] * weight;
      }
      totalWeight += weight;
    }
    if (totalWeight !== 1) {
      for (let i = 0; i < PIGMENT_CHANNELS; i++) this.blendBuffer[i] /= totalWeight;
    }
    return decodePigment(this.blendBuffer, target);
  }

  /**
   * Diffuses conserved pigment mixtures across every bonded pair.
   *
   * Pairs exchange absorption/scattering coefficients symmetrically. Their
   * mixture is conserved; decoded RGB is intentionally not conserved.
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

  /** Exchanges pigment coefficients symmetrically between two particles. True when anything moved. */
  private mixPair(first: Particle, second: Particle, rate: number): boolean {
    if (rate <= 0) return false;

    const a = this.colors.get(first);
    const b = this.colors.get(second);
    if (!a || !b) return false;

    if (a.pureKey !== null && a.pureKey === b.pureKey) return false;
    let changed = false;
    for (let i = 0; i < PIGMENT_CHANNELS; i++) {
      if (Math.abs(a.pigment[i] - b.pigment[i]) > 1e-9 * Math.max(1, Math.abs(a.pigment[i]), Math.abs(b.pigment[i]))) {
        changed = true;
        break;
      }
    }
    if (!changed) return false;
    for (let i = 0; i < PIGMENT_CHANNELS; i++) {
      const transfer = (b.pigment[i] - a.pigment[i]) * rate * 0.5;
      a.pigment[i] += transfer;
      b.pigment[i] -= transfer;
    }
    a.dirty = b.dirty = true;
    a.pureKey = b.pureKey = null;

    return true;
  }

  private requireDeltaTime(deltaTime: number): void {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error("Delta time must be a finite positive number");
    }
  }
}
