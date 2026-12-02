import type { Particle } from "../Particle";
import { DistanceConstraint } from "./DistanceConstraint";

/**
 * A bond between particles of two different bodies.
 *
 * Real gelatin sticks in two stages. On contact the wet surfaces hold each
 * other by capillary action, which is immediate and weak: the adhesion stress
 * of a water meniscus is roughly 0.1-1 kPa against the gel's own few kPa.
 * If the surfaces stay together the polymer chains interdiffuse and the
 * interface heals toward the strength of the bulk, which is what "fully
 * merged" means.
 *
 * So one bond covers both: it starts soft and stiffens toward the jelly's own
 * structural compliance. The real healing time is minutes to hours; this model
 * compresses it to seconds on purpose, the same kind of time-scale choice as
 * the playback speed control. It is not a measured value.
 */
export interface BondSettings {
  /** Compliance of a fresh bond. Softer than the lattice, so it peels. */
  initialCompliance: number;
  /** Compliance of a fully matured bond. At the structural value it reads as merged. */
  maturedCompliance: number;
  /** Seconds of unbroken contact to reach full maturity. */
  maturitySeconds: number;
  /** A fresh bond breaks past this multiple of its rest length. */
  initialBreakStretch: number;
  /**
   * Threshold of a fully matured bond, where `Infinity` means it cannot break.
   *
   * Infinity is the consistent choice here. A healed gelatin interface gives
   * way by tearing, but that is the bulk tearing, and the lattice's own
   * distance constraints never break: this model has no fracture. An interface
   * declared as stiff as the bulk must therefore be as unbreakable as the bulk,
   * or it is not really merged. Releasing a merged pair is an explicit action,
   * not something a pull can do.
   */
  maturedBreakStretch: number;
  /**
   * Rest length of a fully matured bond, as a fraction of the distance the
   * contact settled at. Zero pulls the two surfaces flush.
   *
   * Contact alone holds the surfaces one particle diameter apart, which leaves
   * a visible gap down the seam: the merged pair measures longer than the two
   * jellies put together even though their volume is unchanged. Pressing clay
   * together squeezes that gap out, so a maturing bond shortens toward it.
   */
  maturedRestLengthRatio: number;
}

export const defaultBondSettings: BondSettings = {
  initialCompliance: 0.01,
  maturedCompliance: 0.001,
  maturitySeconds: 3,
  initialBreakStretch: 1.5,
  maturedBreakStretch: Infinity,
  maturedRestLengthRatio: 0,
};

export function validateBondSettings(settings: BondSettings): void {
  const nonNegative: (keyof BondSettings)[] = ["initialCompliance", "maturedCompliance"];

  for (const key of nonNegative) {
    if (!Number.isFinite(settings[key]) || settings[key] < 0) {
      throw new Error(`Bond ${key} must be finite and non-negative`);
    }
  }

  if (!Number.isFinite(settings.maturitySeconds) || settings.maturitySeconds <= 0) {
    throw new Error("Bond maturitySeconds must be finite and positive");
  }

  if (!Number.isFinite(settings.initialBreakStretch) || settings.initialBreakStretch < 1) {
    throw new Error("Bond initialBreakStretch must be finite and at least 1");
  }

  // Infinity is allowed and means a matured bond never breaks.
  if (Number.isNaN(settings.maturedBreakStretch)
    || settings.maturedBreakStretch < settings.initialBreakStretch) {
    throw new Error("Bond maturedBreakStretch must be at least initialBreakStretch");
  }

  if (!Number.isFinite(settings.maturedRestLengthRatio)
    || settings.maturedRestLengthRatio < 0 || settings.maturedRestLengthRatio > 1) {
    throw new Error("Bond maturedRestLengthRatio must be between 0 and 1");
  }
}

function mix(from: number, to: number, ratio: number): number {
  return from + (to - from) * ratio;
}

export class BondConstraint extends DistanceConstraint {
  private readonly settings: BondSettings;
  /** The distance the contact settled at. Breaking is measured against this. */
  public readonly contactLength: number;
  private age = 0;

  constructor(
    particleA: Particle,
    particleB: Particle,
    settings: BondSettings = defaultBondSettings,
  ) {
    validateBondSettings(settings);
    super(particleA, particleB, settings.initialCompliance);
    this.settings = settings;
    this.contactLength = this.restLength;
  }

  /** 0 on contact, 1 once fully merged. */
  get maturity(): number {
    return Math.min(1, this.age / this.settings.maturitySeconds);
  }

  get ageSeconds(): number {
    return this.age;
  }

  /** Ages the bond and stiffens it. Called once per physics step. */
  advance(deltaTime: number): void {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error("Delta time must be a finite positive number");
    }
    if (this.maturity === 1) return;

    this.age += deltaTime;
    this.compliance = mix(
      this.settings.initialCompliance,
      this.settings.maturedCompliance,
      this.maturity,
    );
    // Shortening pulls the two surfaces flush, closing the seam.
    this.restLength = this.contactLength
      * mix(1, this.settings.maturedRestLengthRatio, this.maturity);
  }

  get breakStretch(): number {
    const { initialBreakStretch, maturedBreakStretch } = this.settings;

    if (Number.isFinite(maturedBreakStretch)) {
      return mix(initialBreakStretch, maturedBreakStretch, this.maturity);
    }

    // Growing without bound keeps the approach to "unbreakable" continuous,
    // rather than jumping there at the last moment. Mixing with Infinity
    // directly would be NaN at maturity zero.
    const maturity = this.maturity;
    return maturity >= 1 ? Infinity : initialBreakStretch / (1 - maturity);
  }

  /**
   * Current length over the distance the contact settled at.
   *
   * Measured against the contact length, not the shrinking rest length:
   * breaking is about being pulled apart, and a bond that is busy drawing the
   * surfaces together must not read as over-stretched while it does so.
   */
  get stretch(): number {
    const length = Math.hypot(
      this.particleB.position.x - this.particleA.position.x,
      this.particleB.position.y - this.particleA.position.y,
      this.particleB.position.z - this.particleA.position.z,
    );

    // A bond created between coincident particles would divide by zero.
    return length / Math.max(this.contactLength, 1e-6);
  }

  isBroken(): boolean {
    return this.stretch > this.breakStretch;
  }
}
