import { ParticleLattice } from "../ParticleLattice";
import { Vector3 } from "../math/Vector3";
import type { Particle } from "../Particle";

export interface VertexBinding {
  readonly particles: readonly Particle[];
  readonly weights: readonly number[];
}

export class LatticeDeformer {
  private readonly lattice: ParticleLattice;

  private readonly c00 = new Vector3();
  private readonly c10 = new Vector3();
  private readonly c01 = new Vector3();
  private readonly c11 = new Vector3();

  private readonly c0 = new Vector3();
  private readonly c1 = new Vector3();

  constructor(lattice: ParticleLattice) {
    this.lattice = lattice;
  }

  evaluateBinding(
    binding: VertexBinding,
    target: Vector3,
  ): Vector3 {
    target.set(0, 0, 0);

    for (let i = 0; i < binding.particles.length; i++) {
      const position = binding.particles[i].position;
      const weight = binding.weights[i];

      target.x += position.x * weight;
      target.y += position.y * weight;
      target.z += position.z * weight;
    }

    return target;
  }

  createBinding(
    u: number,
    v: number,
    w: number,
  ): VertexBinding {
    const maxIndex = this.lattice.resolution - 1;

    const gx = Math.max(0, Math.min(1, u)) * maxIndex;
    const gy = Math.max(0, Math.min(1, v)) * maxIndex;
    const gz = Math.max(0, Math.min(1, w)) * maxIndex;

    const x0 = Math.min(Math.floor(gx), maxIndex - 1);
    const y0 = Math.min(Math.floor(gy), maxIndex - 1);
    const z0 = Math.min(Math.floor(gz), maxIndex - 1);

    const x1 = x0 + 1;
    const y1 = y0 + 1;
    const z1 = z0 + 1;

    const tx = gx - x0;
    const ty = gy - y0;
    const tz = gz - z0;

    const sx = 1 - tx;
    const sy = 1 - ty;
    const sz = 1 - tz;

    return {
      particles: [
        this.lattice.getParticle(x0, y0, z0),
        this.lattice.getParticle(x1, y0, z0),
        this.lattice.getParticle(x0, y1, z0),
        this.lattice.getParticle(x1, y1, z0),
        this.lattice.getParticle(x0, y0, z1),
        this.lattice.getParticle(x1, y0, z1),
        this.lattice.getParticle(x0, y1, z1),
        this.lattice.getParticle(x1, y1, z1),
      ],
      weights: [
        sx * sy * sz,
        tx * sy * sz,
        sx * ty * sz,
        tx * ty * sz,
        sx * sy * tz,
        tx * sy * tz,
        sx * ty * tz,
        tx * ty * tz,
      ],
    };
  }

  interpolate(
    u: number,
    v: number,
    w: number,
    target: Vector3,
  ): Vector3 {
    const maxIndex = this.lattice.resolution - 1;

    const gx = Math.max(0, Math.min(1, u)) * maxIndex;
    const gy = Math.max(0, Math.min(1, v)) * maxIndex;
    const gz = Math.max(0, Math.min(1, w)) * maxIndex;

    const x0 = Math.min(Math.floor(gx), maxIndex - 1);
    const y0 = Math.min(Math.floor(gy), maxIndex - 1);
    const z0 = Math.min(Math.floor(gz), maxIndex - 1);

    const x1 = x0 + 1;
    const y1 = y0 + 1;
    const z1 = z0 + 1;

    const tx = gx - x0;
    const ty = gy - y0;
    const tz = gz - z0;

    const p000 = this.lattice.getParticle(x0, y0, z0).position;
    const p100 = this.lattice.getParticle(x1, y0, z0).position;
    const p010 = this.lattice.getParticle(x0, y1, z0).position;
    const p110 = this.lattice.getParticle(x1, y1, z0).position;

    const p001 = this.lattice.getParticle(x0, y0, z1).position;
    const p101 = this.lattice.getParticle(x1, y0, z1).position;
    const p011 = this.lattice.getParticle(x0, y1, z1).position;
    const p111 = this.lattice.getParticle(x1, y1, z1).position;

    // X-axis interpolation
    this.c00.copy(p000).lerp(p100, tx);
    this.c10.copy(p010).lerp(p110, tx);
    this.c01.copy(p001).lerp(p101, tx);
    this.c11.copy(p011).lerp(p111, tx);

    // Y-axis interpolation
    this.c0.copy(this.c00).lerp(this.c10, ty);
    this.c1.copy(this.c01).lerp(this.c11, ty);

    // Z-axis interpolation
    return target.copy(this.c0).lerp(this.c1, tz);
  }
}