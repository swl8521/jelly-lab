import { ParticleLattice } from "../ParticleLattice";
import { DistanceConstraint } from "./DistanceConstraint";
import { VolumeConstraint } from "./VolumeConstraint";

export class LatticeConstraintBuilder {
  static createVolumeConstraints(
    lattice: ParticleLattice,
    compliance: number = 0,
  ): VolumeConstraint[] {
    if (
      !Number.isFinite(compliance) ||
      compliance < 0
    ) {
      throw new Error("Compliance must be finite and non-negative");
    }

    const constraints: VolumeConstraint[] = [];

    const resolution = lattice.resolution;

    for (let z = 0; z < resolution - 1; z++) {
      for (let y = 0; y < resolution - 1; y++) {
        for (let x = 0; x < resolution - 1; x++) {
          const p000 = lattice.getParticle(x, y, z);
          const p100 = lattice.getParticle(x + 1, y, z);
          const p010 = lattice.getParticle(x, y + 1, z);
          const p110 = lattice.getParticle(x + 1, y + 1, z);

          const p001 = lattice.getParticle(x, y, z + 1);
          const p101 = lattice.getParticle(x + 1, y, z + 1);
          const p011 = lattice.getParticle(x, y + 1, z + 1);
          const p111 = lattice.getParticle(
            x + 1, y + 1, z + 1,
          );

          constraints.push(
            new VolumeConstraint(
              p000, p100, p110, p111, compliance,
            ),
            new VolumeConstraint(
              p000, p110, p010, p111, compliance,
            ),
            new VolumeConstraint(
              p000, p010, p011, p111, compliance,
            ),
            new VolumeConstraint(
              p000, p011, p001, p111, compliance,
            ),
            new VolumeConstraint(
              p000, p001, p101, p111, compliance,
            ),
            new VolumeConstraint(
              p000, p101, p100, p111, compliance,
            ),
          );
        }
      }
    }

    return constraints;
  }

  static createBendingConstraints(
    lattice: ParticleLattice,
    compliance: number = 0,
  ): DistanceConstraint[] {
    if (
      !Number.isFinite(compliance) ||
      compliance < 0
    ) {
      throw new Error("Compliance must be finite and non-negative");
    }

    const constraints: DistanceConstraint[] = [];
    const resolution = lattice.resolution;

    const offsets = [
      [2, 0, 0],
      [0, 2, 0],
      [0, 0, 2],
    ];

    for (let z = 0; z < resolution; z++) {
      for (let y = 0; y < resolution; y++) {
        for (let x = 0; x < resolution; x++) {
          const particle = lattice.getParticle(x, y, z);

          for (const [dx, dy, dz] of offsets) {
            const nx = x + dx;
            const ny = y + dy;
            const nz = z + dz;

            if (
              nx >= resolution ||
              ny >= resolution ||
              nz >= resolution
            ) {
              continue;
            }

            constraints.push(
              new DistanceConstraint(
                particle,
                lattice.getParticle(nx, ny, nz),
                compliance,
              ),
            );
          }
        }
      }
    }

    return constraints;
  }

  static createStructuralConstraints(
    lattice: ParticleLattice,
    compliance: number = 0,
  ): DistanceConstraint[] {
    if (!Number.isFinite(compliance) || compliance < 0) {
      throw new Error("Compliance must be finite and non-negative");
    }

    const constraints: DistanceConstraint[] = [];
    const resolution = lattice.resolution;

    for (let z = 0; z < resolution; z++) {
      for (let y = 0; y < resolution; y++) {
        for (let x = 0; x < resolution; x++) {
          const particle = lattice.getParticle(x, y, z);

          // X축 방향 연결
          if (x < resolution - 1) {
            constraints.push(
              new DistanceConstraint(
                particle,
                lattice.getParticle(x + 1, y, z),
                compliance,
              ),
            );
          }

          // Y축 방향 연결
          if (y < resolution - 1) {
            constraints.push(
              new DistanceConstraint(
                particle,
                lattice.getParticle(x, y + 1, z),
                compliance,
              ),
            );
          }

          // Z축 방향 연결
          if (z < resolution - 1) {
            constraints.push(
              new DistanceConstraint(
                particle,
                lattice.getParticle(x, y, z + 1),
                compliance,
              ),
            );
          }
        }
      }
    }

    return constraints;
  }

  static createShearConstraints(
    lattice: ParticleLattice,
    compliance: number = 0,
  ): DistanceConstraint[] {
    if (!Number.isFinite(compliance) || compliance < 0) {
      throw new Error("Compliance must be finite and non-negative");
    }

    const constraints: DistanceConstraint[] = [];
    const resolution = lattice.resolution;

    const offsets = [
      // XY plane
      [1, 1, 0],
      [1, -1, 0],

      // XZ plane
      [1, 0, 1],
      [1, 0, -1],

      // YZ plane
      [0, 1, 1],
      [0, 1, -1],

      // Body diagonals
      [1, 1, 1],
      [1, 1, -1],
      [1, -1, 1],
      [1, -1, -1],
    ];

    for (let z = 0; z < resolution; z++) {
      for (let y = 0; y < resolution; y++) {
        for (let x = 0; x < resolution; x++) {
          const particle = lattice.getParticle(x, y, z);

          for (const [dx, dy, dz] of offsets) {
            const nx = x + dx;
            const ny = y + dy;
            const nz = z + dz;

            if (
              nx < 0 || nx >= resolution ||
              ny < 0 || ny >= resolution ||
              nz < 0 || nz >= resolution
            ) {
              continue;
            }

            constraints.push(
              new DistanceConstraint(
                particle,
                lattice.getParticle(nx, ny, nz),
                compliance,
              ),
            );
          }
        }
      }
    }

    return constraints;
  }
}