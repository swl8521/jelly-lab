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
 * wide. That alone is a subtle difference at a distance, so the colour runs
 * from cool to hot with it as well.
 *
 * **Colour, not brightness.** These used to be cream to amber - pale, barely
 * coloured things that read well on a green floor and **disappeared** on the
 * Moon's. The reason is measurable: the floor is grey and runs from `#939393`
 * to `#c9cac9`, which covers the middle of the brightness range, so no
 * morsel can out-contrast all of it. The smallest one came to `#e0dfd8` with
 * 8 levels between its channels - the floor's own colour, give or take.
 *
 * What a grey floor cannot match is **chroma**. Each of these reaches the
 * screen with about 200 levels between its highest and lowest channel
 * against the floor's 1, which is a difference that does not depend on how
 * light the ground under it happens to be.
 */
export function morselLook(tier: number): { scale: number; color: number } {
  const steps = [0x16b6d8, 0x1fc46b, 0xe3d216, 0xe8471f];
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
      // Neutral, and only enough to keep a morsel in shadow from going
      // black. It used to be a blue-grey, which tinted every instance's own
      // colour towards the blue - the thing the colours are now carrying.
      emissive: 0x6b6b6b,
      emissiveIntensity: 0.1,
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
