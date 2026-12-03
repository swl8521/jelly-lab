import type { Particle } from "../Particle";
import type { Constraint } from "./Constraint";

/**
 * Compliance is inverse stiffness: zero is rigid, larger values are softer.
 * XPBD (Macklin et al., 2016): https://mmacklin.com/xpbd.pdf
 * Each step resets lambda; solver iterations accumulate it using alpha / dt².
 */
export abstract class XPBDConstraint implements Constraint {
  private _compliance: number;
  /**
   * Alpha only changes when the step length or the compliance does, and the
   * solver asks for it on every constraint in every iteration: with 726
   * constraints a jelly and five iterations, the division and its checks were
   * a measurable part of a step.
   */
  private alphaForDeltaTime = Number.NaN;
  private alpha = 0;

  constructor(compliance: number = 0) {
    this._compliance = 0;
    this.compliance = compliance;
  }

  /**
   * Settable because a bond stiffens as it matures. Constraints built from the
   * lattice are given their value once and never change it.
   */
  get compliance(): number {
    return this._compliance;
  }

  set compliance(value: number) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error("Compliance must be finite and non-negative");
    }
    this._compliance = value;
    this.alphaForDeltaTime = Number.NaN;
  }

  protected scaledCompliance(deltaTime: number): number {
    // NaN never equals itself, so the empty cache and an invalid step length
    // both fall through to the checks below rather than answering from it.
    if (deltaTime === this.alphaForDeltaTime) return this.alpha;
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error("Delta time must be a finite positive number");
    }
    this.alphaForDeltaTime = deltaTime;
    this.alpha = this._compliance / (deltaTime * deltaTime);
    return this.alpha;
  }

  abstract beginStep(): void;
  abstract solve(deltaTime: number): void;
  abstract containsParticle(particle: Particle): boolean;
}
