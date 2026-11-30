import { ParticleLattice } from "../ParticleLattice";
import { DistanceConstraint } from "./DistanceConstraint";

export class LatticeConstraintBuilder {
  static createStructuralConstraints(
    lattice: ParticleLattice,
    stiffness: number = 1,
  ): DistanceConstraint[] {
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
                stiffness,
              ),
            );
          }

          // Y축 방향 연결
          if (y < resolution - 1) {
            constraints.push(
              new DistanceConstraint(
                particle,
                lattice.getParticle(x, y + 1, z),
                stiffness,
              ),
            );
          }

          // Z축 방향 연결
          if (z < resolution - 1) {
            constraints.push(
              new DistanceConstraint(
                particle,
                lattice.getParticle(x, y, z + 1),
                stiffness,
              ),
            );
          }
        }
      }
    }

    return constraints;
  }
}