import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";

export class PhysicsWorld {
  public readonly gravity: Vector3;
  public floorHeight: number = 0;
  public floorCollisionEnabled: boolean = false;

  private readonly particles: Particle[] = [];
  private readonly tempVector = new Vector3();

  constructor(
    gravity: Vector3 = new Vector3(0, -9.81, 0),
  ) {
    this.gravity = gravity.clone();
  }

  addParticle(particle: Particle): void {
    if (!this.particles.includes(particle)) {
      this.particles.push(particle);
    }
  }

  removeParticle(particle: Particle): void {
    const index = this.particles.indexOf(particle);

    if (index !== -1) {
      this.particles.splice(index, 1);
    }
  }

  getParticles(): readonly Particle[] {
    return this.particles;
  }

  get particleCount(): number {
    return this.particles.length;
  }

  clear(): void {
    this.particles.length = 0;
  }

  step(deltaTime: number): void {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error(
        "Delta time must be a finite positive number",
      );
    }

    this.predictPositions(deltaTime);
    this.solveFloorCollision();
    this.updatePositions(deltaTime);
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