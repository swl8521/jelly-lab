import * as THREE from "three";
import type { ParticleLattice } from "../physics/ParticleLattice";
import { Vector3 } from "../physics/math/Vector3";
import {
  LatticeDeformer,
  type VertexBinding,
} from "../physics/deformation/LatticeDeformer";

export class Jelly {
  readonly mesh: THREE.Mesh<
    THREE.BoxGeometry,
    THREE.MeshStandardMaterial
  >;

  private readonly deformer: LatticeDeformer;
  private readonly bindings: VertexBinding[] = [];
  private readonly targetPosition = new Vector3();

  constructor(lattice: ParticleLattice) {
    const geometry = new THREE.BoxGeometry(1, 1, 1, 10, 10, 10);
    this.deformer = new LatticeDeformer(lattice);
    const positions = geometry.attributes.position;

    for (let i = 0; i < positions.count; i++) {
      const u = positions.getX(i) + 0.5;
      const v = positions.getY(i) + 0.5;
      const w = positions.getZ(i) + 0.5;

      this.bindings.push(
        this.deformer.createBinding(u, v, w),
      );
    }

    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    position.setUsage(THREE.DynamicDrawUsage);

    const material = new THREE.MeshStandardMaterial({
      color: 0xe86b9e,
      roughness: 0.3,
      metalness: 0,
      wireframe: false,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.position.set(0, 0, 0);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.update();
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  update(): void {
    const geometry = this.mesh.geometry;
    const positions = geometry.attributes.position;

    for (let i = 0; i < this.bindings.length; i++) {
      this.deformer.evaluateBinding(
        this.bindings[i],
        this.targetPosition,
      );

      positions.setXYZ(
        i,
        this.targetPosition.x,
        this.targetPosition.y,
        this.targetPosition.z,
      );
    }

    positions.needsUpdate = true;

    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
}