import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";

/**
 * How far a point of the lattice is moved towards the ball it sits in.
 *
 * Zero leaves the grid as the cube it has always been; one puts every
 * shell of it on a sphere. In between is a solid with its corners taken
 * off - rounder to look at and to squash, and still with corners, which a
 * ball has not got: a ball on a slope rolls, and a jelly that rolls away
 * is a different game from the one this is.
 *
 * Each shell of the grid goes to its own sphere (`L-infinity` is the shell
 * it is on, `L2` is how far out that corner reaches), so the inside of the
 * lattice is carried along with the outside instead of being flattened
 * into it.
 */
export function towardsBall(
  x: number,
  y: number,
  z: number,
  roundness: number,
): { x: number; y: number; z: number } {
  if (roundness <= 0) return { x, y, z };

  const shell = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  const away = Math.hypot(x, y, z);
  // The middle of the lattice, which has no direction to be pushed in.
  if (shell === 0 || away === 0) return { x, y, z };

  const pull = 1 - roundness + (roundness * shell) / away;

  return { x: x * pull, y: y * pull, z: z * pull };
}

export class ParticleLattice {
  public readonly resolution: number;
  public readonly size: number;
  public readonly spacing: number;
  /** How far towards a ball the grid was moved. See `towardsBall`. */
  public readonly roundness: number;

  private readonly particles: Particle[] = [];

  constructor(
    resolution: number = 4,
    size: number = 1,
    center: Vector3 = new Vector3(),
    mass: number = 1,
    roundness: number = 0,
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

    if (!Number.isFinite(roundness) || roundness < 0 || roundness > 1) {
      throw new Error("Roundness must be a number from 0 to 1");
    }

    this.resolution = resolution;
    this.size = size;
    this.spacing = size / (resolution - 1);
    this.roundness = roundness;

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
          // Placed about the middle and then moved out to the centre it was
          // asked for: the rounding is about the body's own middle.
          const at = towardsBall(
            -halfSize + x * this.spacing,
            -halfSize + y * this.spacing,
            -halfSize + z * this.spacing,
            this.roundness,
          );
          const position = new Vector3(
            center.x + at.x,
            center.y + at.y,
            center.z + at.z,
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