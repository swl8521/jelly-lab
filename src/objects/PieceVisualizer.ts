import * as THREE from "three";
import type { JellyPiece } from "../physics/JellyPieces";

/**
 * Draws the morsels on the floor.
 *
 * One instanced mesh for all of them: they come and go constantly, and
 * building a mesh per piece would churn more than the pieces are worth. The
 * instance count is what changes, not the scene.
 */
export class PieceVisualizer {
  readonly mesh: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;

  private readonly matrix = new THREE.Matrix4();
  private readonly capacity: number;

  constructor(radius: number, capacity: number = 64) {
    this.capacity = capacity;

    const geometry = new THREE.SphereGeometry(radius, 12, 10);
    const material = new THREE.MeshStandardMaterial({
      color: 0xf3f0e4,
      roughness: 0.45,
      metalness: 0,
      emissive: 0x6a7a90,
      emissiveIntensity: 0.12,
    });

    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  update(pieces: readonly JellyPiece[]): void {
    const shown = Math.min(pieces.length, this.capacity);

    for (let i = 0; i < shown; i++) {
      const piece = pieces[i];
      this.matrix.makeTranslation(piece.x, piece.y, piece.z);
      this.mesh.setMatrixAt(i, this.matrix);
    }

    this.mesh.count = shown;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
