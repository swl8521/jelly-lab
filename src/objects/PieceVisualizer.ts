import * as THREE from "three";
import { morselScale, type JellyPiece } from "../physics/JellyPieces";
import { MORSEL_TIERS } from "../shared/Rooms";

/**
 * How a morsel of this tier is drawn.
 *
 * A morsel worth four of the smallest has to look like it. Otherwise the
 * tiers are a number on the wire that nobody playing can see, and walking to
 * one morsel rather than another is guesswork.
 *
 * Size carries most of it: the width is the cube root of the worth, so a
 * fourfold morsel really is four times the volume rather than four times as
 * wide. That alone is a subtle difference at a distance, so the colour warms
 * and brightens with it as well.
 */
export function morselLook(tier: number): { scale: number; color: number } {
  const steps = [0xdcd8c6, 0xeee6b4, 0xffd98a, 0xffc24d];
  const whole = Number.isFinite(tier) ? Math.round(tier) : 1;
  const safe = Math.min(MORSEL_TIERS, Math.max(1, whole));

  return { scale: morselScale(safe), color: steps[safe - 1] };
}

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
  private readonly tint = new THREE.Color();
  private readonly capacity: number;

  constructor(radius: number, capacity: number = 64) {
    this.capacity = capacity;

    const geometry = new THREE.SphereGeometry(radius, 12, 10);
    const material = new THREE.MeshStandardMaterial({
      // White, because each instance's own colour multiplies this one.
      color: 0xffffff,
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
      const look = morselLook(piece.tier);

      this.matrix.makeScale(look.scale, look.scale, look.scale);
      this.matrix.setPosition(piece.x, piece.y, piece.z);
      this.mesh.setMatrixAt(i, this.matrix);
      this.mesh.setColorAt(i, this.tint.setHex(look.color));
    }

    this.mesh.count = shown;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
