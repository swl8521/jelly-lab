import { Vector3 } from "./math/Vector3";

export class Particle {
  public readonly position: Vector3;
  public readonly previousPosition: Vector3;
  public readonly predictedPosition: Vector3;
  public readonly velocity: Vector3;

  public inverseMass: number;

  constructor(position: Vector3, mass: number = 1) {
    if (!Number.isFinite(mass) || mass < 0) {
      throw new Error("Mass must be a finite non-negative number");
    }

    this.position = position.clone();
    this.previousPosition = position.clone();
    this.predictedPosition = position.clone();

    this.velocity = new Vector3();

    this.inverseMass = mass === 0 ? 0 : 1 / mass;
  }

  get isFixed(): boolean {
    return this.inverseMass === 0;
  }
}