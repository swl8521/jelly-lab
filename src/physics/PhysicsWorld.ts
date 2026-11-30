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

    this.predictPositions(deltaTime);

    for (let i = 0; i < this.solverIterations; i++) {
      this.solveConstraints(i % 2 !== 0);
      this.solveFloorCollision();
    }

    this.updatePositions(deltaTime);

    if (targetAngularMomentumY !== null) {
      AngularMomentumCorrector.correctY(
        this.particles,
        targetAngularMomentumY,
      );
    }
  }

  private solveConstraints(reverse: boolean = false): void {
    if (reverse) {
      for (let i = this.constraints.length - 1; i >= 0; i--) {
        this.constraints[i].solve();
      }
    } else {
      for (const constraint of this.constraints) {
        constraint.solve();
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
        particle.predictedPosition.y = this.floorHeight;
      }
    }
  }
}