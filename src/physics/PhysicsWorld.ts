import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import type { Constraint } from "./constraints/Constraint";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";
import { AngularMomentumCorrector } from "./corrections/AngularMomentumCorrector";

/**
 * The body a particle joins when the caller names none.
 * Every particle belongs to exactly one body, so a single-body world behaves
 * exactly as it did before bodies existed.
 */
export const DEFAULT_BODY_ID = "default";

export class PhysicsWorld {
  public readonly gravity: Vector3;
  public floorHeight: number = 0;
  public floorCollisionEnabled: boolean = false;
  public angularMomentumCorrectionEnabled: boolean = false;

  private readonly particles: Particle[] = [];
  private readonly tempVector = new Vector3();

  /** Particles grouped by body, in the order the bodies were first seen. */
  private readonly bodies = new Map<string, Particle[]>();
  private readonly bodyOf = new Map<Particle, string>();
  /** Bodies whose rotation is left alone, such as the one the user is pulling. */
  private readonly correctionDisabledBodies = new Set<string>();
  /** Reused every step: the bodies corrected this step and their targets. */
  private readonly correctedGroups: Particle[][] = [];
  private readonly angularTargetsY: number[] = [];

  private readonly constraints: Constraint[] = [];
  private _solverIterations: number = 5;
  private _floorFriction: number = 0;
  private readonly floorNormalCorrections = new Map<Particle, number>();

  get floorFriction(): number { return this._floorFriction; }

  set floorFriction(value: number) {
    if (!Number.isFinite(value) || value < 0) throw new Error("Floor friction must be finite and non-negative");
    this._floorFriction = value;
  }


  constructor(
    gravity: Vector3 = new Vector3(0, -9.81, 0),
  ) {
    this.gravity = gravity.clone();
  }

  get solverIterations(): number {
    return this._solverIterations;
  }

  set solverIterations(value: number) {
    if (!Number.isInteger(value) || value < 1) {
      throw new Error(
        "Solver iterations must be a positive integer",
      );
    }

    this._solverIterations = value;
  }

  addConstraint(constraint: Constraint): void {
    if (!this.constraints.includes(constraint)) {
      this.constraints.push(constraint);
    }
  }

  removeConstraint(constraint: Constraint): void {
    const index = this.constraints.indexOf(constraint);

    if (index !== -1) {
      this.constraints.splice(index, 1);
    }
  }

  getConstraints(): readonly Constraint[] {
    return this.constraints;
  }

  get constraintCount(): number {
    return this.constraints.length;
  }

  addParticle(particle: Particle, bodyId: string = DEFAULT_BODY_ID): void {
    if (bodyId.length === 0) {
      throw new Error("Body id must not be empty");
    }

    if (this.particles.includes(particle)) {
      return;
    }

    this.particles.push(particle);
    this.bodyOf.set(particle, bodyId);

    const group = this.bodies.get(bodyId);

    if (group) {
      group.push(particle);
    } else {
      this.bodies.set(bodyId, [particle]);
    }
  }

  /**
   * Adds every particle to one body. Reusing an id extends that body instead of
   * replacing it, because this is only grouped `addParticle`.
   */
  addBody(bodyId: string, particles: readonly Particle[]): void {
    for (const particle of particles) {
      this.addParticle(particle, bodyId);
    }
  }

  removeParticle(particle: Particle): void {
    const index = this.particles.indexOf(particle);

    if (index === -1) {
      return;
    }

    this.particles.splice(index, 1);
    this.floorNormalCorrections.delete(particle);

    const bodyId = this.bodyOf.get(particle);

    if (bodyId !== undefined) {
      this.bodyOf.delete(particle);

      const group = this.bodies.get(bodyId);

      if (group) {
        const groupIndex = group.indexOf(particle);

        if (groupIndex !== -1) {
          group.splice(groupIndex, 1);
        }

        if (group.length === 0) {
          this.bodies.delete(bodyId);
          this.correctionDisabledBodies.delete(bodyId);
        }
      }
    }

    for (let i = this.constraints.length - 1; i >= 0; i--) {
      if (this.constraints[i].containsParticle(particle)) {
        this.constraints.splice(i, 1);
      }
    }
  }

  /** Removes the body's particles and every constraint that touches them. */
  removeBody(bodyId: string): void {
    const group = this.bodies.get(bodyId);

    if (!group) {
      return;
    }

    for (const particle of [...group]) {
      this.removeParticle(particle);
    }
  }

  getParticles(): readonly Particle[] {
    return this.particles;
  }

  getBodyIds(): readonly string[] {
    return [...this.bodies.keys()];
  }

  /** The body's particles, or an empty array when no such body exists. */
  getBodyParticles(bodyId: string): readonly Particle[] {
    return this.bodies.get(bodyId) ?? [];
  }

  bodyIdOf(particle: Particle): string | null {
    return this.bodyOf.get(particle) ?? null;
  }

  /**
   * Leaves one body's rotation alone while the master switch stays on. Grabbing
   * a jelly must not stop the other jellies from being corrected.
   */
  setBodyCorrectionEnabled(bodyId: string, enabled: boolean): void {
    if (enabled) {
      this.correctionDisabledBodies.delete(bodyId);
    } else {
      this.correctionDisabledBodies.add(bodyId);
    }
  }

  isBodyCorrectionEnabled(bodyId: string): boolean {
    return !this.correctionDisabledBodies.has(bodyId);
  }

  /**
   * True when every body is being corrected. Diagnostics record this, because a
   * partially corrected world changes how the angular momentum columns read.
   */
  get correctionActiveForAllBodies(): boolean {
    if (!this.angularMomentumCorrectionEnabled) return false;

    for (const bodyId of this.bodies.keys()) {
      if (this.correctionDisabledBodies.has(bodyId)) return false;
    }

    return true;
  }

  get bodyCount(): number {
    return this.bodies.size;
  }

  get particleCount(): number {
    return this.particles.length;
  }

  clear(): void {
    this.constraints.length = 0;
    this.particles.length = 0;
    this.bodies.clear();
    this.bodyOf.clear();
    this.correctionDisabledBodies.clear();
    this.floorNormalCorrections.clear();
  }

  step(deltaTime: number): void {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error(
        "Delta time must be a finite positive number",
      );
    }

    // One target per body. A body must never be corrected against another
    // body's momentum: that would couple bodies which never touched.
    this.correctedGroups.length = 0;
    this.angularTargetsY.length = 0;

    if (this.angularMomentumCorrectionEnabled) {
      for (const [bodyId, group] of this.bodies) {
        if (this.correctionDisabledBodies.has(bodyId)) continue;

        this.correctedGroups.push(group);

        this.angularTargetsY.push(
          PhysicsDiagnostics.calculateAngularMomentum(group).y,
        );
      }
    }

    this.floorNormalCorrections.clear();
    this.predictPositions(deltaTime);
    for (const constraint of this.constraints) constraint.beginStep();

    for (let i = 0; i < this.solverIterations; i++) {
      this.solveConstraints(deltaTime, i % 2 !== 0);
      this.solveFloorCollision();
    }

    this.updatePositions(deltaTime);

    for (let i = 0; i < this.correctedGroups.length; i++) {
      AngularMomentumCorrector.correctY(
        this.correctedGroups[i],
        this.angularTargetsY[i],
      );
    }
    // Friction is an external torque. Apply it after correcting internal solver drift,
    // so its change to angular momentum becomes the next step's target.
    this.applyFloorFriction(deltaTime);
  }

  private applyFloorFriction(deltaTime: number): void {
    if (!this.floorCollisionEnabled || this.floorFriction === 0) return;
    for (const [particle, normalCorrection] of this.floorNormalCorrections) {
      if (particle.isFixed || particle.position.y > this.floorHeight + 1e-8) continue;
      const speed = Math.hypot(particle.velocity.x, particle.velocity.z);
      if (speed === 0) continue;
      // Coulomb velocity impulse, bounded by the normal contact correction / dt.
      const reduction = Math.min(1, this.floorFriction * normalCorrection / (deltaTime * speed));
      particle.velocity.x *= 1 - reduction;
      particle.velocity.z *= 1 - reduction;
    }
  }

  private solveConstraints(deltaTime: number, reverse: boolean = false): void {
    if (reverse) {
      for (let i = this.constraints.length - 1; i >= 0; i--) {
        this.constraints[i].solve(deltaTime);
      }
    } else {
      for (const constraint of this.constraints) {
        constraint.solve(deltaTime);
      }
    }
  }

  private predictPositions(deltaTime: number): void {
    for (const particle of this.particles) {
      particle.previousPosition.copy(particle.position);

      if (particle.isFixed) {
        particle.velocity.set(0, 0, 0);
        particle.predictedPosition.copy(particle.position);
        continue;
      }

      // 중력 적용
      particle.velocity.add(
        this.tempVector
          .copy(this.gravity)
          .multiplyScalar(deltaTime),
      );

      // 다음 위치 예측
      particle.predictedPosition
        .copy(particle.position)
        .add(
          this.tempVector
            .copy(particle.velocity)
            .multiplyScalar(deltaTime),
        );
    }
  }

  private updatePositions(deltaTime: number): void {
    for (const particle of this.particles) {
      if (particle.isFixed) {
        continue;
      }

      // 위치 변화량을 기반으로 속도 재계산
      particle.velocity
        .copy(particle.predictedPosition)
        .sub(particle.position)
        .multiplyScalar(1 / deltaTime);

      // 최종 위치 확정
      particle.position.copy(particle.predictedPosition);
    }
  }

  private solveFloorCollision(): void {
    if (!this.floorCollisionEnabled) {
      return;
    }

    for (const particle of this.particles) {
      if (particle.isFixed) {
        continue;
      }

      if (particle.predictedPosition.y < this.floorHeight) {
        if (this.floorFriction > 0) {
          const correction = this.floorHeight - particle.predictedPosition.y;
          this.floorNormalCorrections.set(particle, (this.floorNormalCorrections.get(particle) ?? 0) + correction);
        }
        particle.predictedPosition.y = this.floorHeight;
      }
    }
  }
}
