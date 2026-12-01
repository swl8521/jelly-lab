import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import type { Constraint } from "./constraints/Constraint";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";
import { AngularMomentumCorrector } from "./corrections/AngularMomentumCorrector";

export class PhysicsWorld {
  public readonly gravity: Vector3;
  public floorHeight: number = 0;
  public floorCollisionEnabled: boolean = false;
  public angularMomentumCorrectionEnabled: boolean = false;

  private readonly particles: Particle[] = [];
  private readonly tempVector = new Vector3();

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

  addParticle(particle: Particle): void {
    if (!this.particles.includes(particle)) {
      this.particles.push(particle);
    }
  }

  removeParticle(particle: Particle): void {
    const index = this.particles.indexOf(particle);

    if (index === -1) {
      return;
    }

    this.particles.splice(index, 1);
    this.floorNormalCorrections.delete(particle);

    for (let i = this.constraints.length - 1; i >= 0; i--) {
      if (this.constraints[i].containsParticle(particle)) {
        this.constraints.splice(i, 1);
      }
    }
  }

  getParticles(): readonly Particle[] {
    return this.particles;
  }

  get particleCount(): number {
    return this.particles.length;
  }

  clear(): void {
    this.constraints.length = 0;
    this.particles.length = 0;
    this.floorNormalCorrections.clear();
  }

  step(deltaTime: number): void {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error(
        "Delta time must be a finite positive number",
      );
    }

    const targetAngularMomentumY =
      this.angularMomentumCorrectionEnabled
        ? PhysicsDiagnostics.calculateAngularMomentum(
          this.particles,
        ).y
        : null;

    this.floorNormalCorrections.clear();
    this.predictPositions(deltaTime);
    for (const constraint of this.constraints) constraint.beginStep();

    for (let i = 0; i < this.solverIterations; i++) {
      this.solveConstraints(deltaTime, i % 2 !== 0);
      this.solveFloorCollision();
    }

    this.updatePositions(deltaTime);

    if (targetAngularMomentumY !== null) {
      AngularMomentumCorrector.correctY(
        this.particles,
        targetAngularMomentumY,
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
