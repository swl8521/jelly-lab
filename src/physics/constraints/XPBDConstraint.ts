import type { Particle } from "../Particle";
import type { Constraint } from "./Constraint";

/**
 * Compliance is inverse stiffness: zero is rigid, larger values are softer.
 * XPBD (Macklin et al., 2016): https://mmacklin.com/xpbd.pdf
 * Each step resets lambda; solver iterations accumulate it using alpha / dt².
 */
export abstract class XPBDConstraint implements Constraint {
  public readonly compliance: number;

  constructor(compliance: number = 0) {
    if (!Number.isFinite(compliance) || compliance < 0) {
      throw new Error("Compliance must be finite and non-negative");
    }
    this.compliance = compliance;
  }

  protected scaledCompliance(deltaTime: number): number {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error("Delta time must be a finite positive number");
    }
    return this.compliance / (deltaTime * deltaTime);
  }

  abstract beginStep(): void;
  abstract solve(deltaTime: number): void;
  abstract containsParticle(particle: Particle): boolean;
}
