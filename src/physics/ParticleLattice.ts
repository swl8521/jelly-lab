import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";

export class ParticleLattice {
  public readonly resolution: number;
  public readonly size: number;
  public readonly spacing: number;

  private readonly particles: Particle[] = [];

  constructor(
    resolution: number = 4,
    size: number = 1,
    center: Vector3 = new Vector3(),
    mass: number = 1,
  ) {
    if (!Number.isInteger(resolution) || resolution < 2) {
      throw new Error(
        "Resolution must be an integer greater than or equal to 2",
      );
    }

    if (!Number.isFinite(size) || size <= 0) {
      throw new Error(
        "Size must be a finite positive number",
      );
    }

    this.resolution = resolution;
    this.size = size;
    this.spacing = size / (resolution - 1);

    this.generateParticles(center, mass);
  }

  private generateParticles(
    center: Vector3,
    mass: number,
  ): void {
    const halfSize = this.size / 2;

    for (let z = 0; z < this.resolution; z++) {
      for (let y = 0; y < this.resolution; y++) {
        for (let x = 0; x < this.resolution; x++) {
          const position = new Vector3(
            center.x - halfSize + x * this.spacing,
            center.y - halfSize + y * this.spacing,
            center.z - halfSize + z * this.spacing,
          );

          this.particles.push(
            new Particle(position, mass),
          );
        }
      }
    }
  }

  getParticles(): readonly Particle[] {
    return this.particles;
  }

  get particleCount(): number {
    return this.particles.length;
  }

  getIndex(x: number, y: number, z: number): number {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      !Number.isInteger(z) ||
      x < 0 || x >= this.resolution ||
      y < 0 || y >= this.resolution ||
      z < 0 || z >= this.resolution
    ) {
      throw new Error("Lattice coordinates out of bounds");
    }

    return (
      x +
      y * this.resolution +
      z * this.resolution * this.resolution
    );
  }

  getParticle(x: number, y: number, z: number): Particle {
    return this.particles[this.getIndex(x, y, z)];
  }
}