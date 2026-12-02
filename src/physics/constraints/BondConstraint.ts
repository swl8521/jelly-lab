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
  /** A matured bond holds further, like a healed interface. */
  maturedBreakStretch: number;
}

export const defaultBondSettings: BondSettings = {
  initialCompliance: 0.01,
  maturedCompliance: 0.001,
  maturitySeconds: 3,
  initialBreakStretch: 1.5,
  maturedBreakStretch: 2.5,
};

export function validateBondSettings(settings: BondSettings): void {
  const positive: (keyof BondSettings)[] = ["maturitySeconds"];
  const nonNegative: (keyof BondSettings)[] = ["initialCompliance", "maturedCompliance"];
  const atLeastOne: (keyof BondSettings)[] = ["initialBreakStretch", "maturedBreakStretch"];

  for (const key of nonNegative) {
    if (!Number.isFinite(settings[key]) || settings[key] < 0) {
      throw new Error(`Bond ${key} must be finite and non-negative`);
    }
  }
  for (const key of positive) {
    if (!Number.isFinite(settings[key]) || settings[key] <= 0) {
      throw new Error(`Bond ${key} must be finite and positive`);
    }
  }
  for (const key of atLeastOne) {
    if (!Number.isFinite(settings[key]) || settings[key] < 1) {
      throw new Error(`Bond ${key} must be at least 1`);
    }
  }
}

function mix(from: number, to: number, ratio: number): number {
  return from + (to - from) * ratio;
}

export class BondConstraint extends DistanceConstraint {
  private readonly settings: BondSettings;
  private age = 0;

  constructor(
    particleA: Particle,
    particleB: Particle,
    settings: BondSettings = defaultBondSettings,
  ) {
    validateBondSettings(settings);
    super(particleA, particleB, settings.initialCompliance);
    this.settings = settings;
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
  }

  get breakStretch(): number {
    return mix(
      this.settings.initialBreakStretch,
      this.settings.maturedBreakStretch,
      this.maturity,
    );
  }

  /** Current length over rest length. */
  get stretch(): number {
    const length = Math.hypot(
      this.particleB.position.x - this.particleA.position.x,
      this.particleB.position.y - this.particleA.position.y,
      this.particleB.position.z - this.particleA.position.z,
    );

    // A bond created between coincident particles would divide by zero.
    return length / Math.max(this.restLength, 1e-6);
  }

  isBroken(): boolean {
    return this.stretch > this.breakStretch;
  }
}
