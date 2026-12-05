import * as THREE from "three";
import { morselScale, type JellyPiece } from "../physics/JellyPieces";
import { MORSEL_TIERS } from "../shared/Rooms";
import { MAX_VISIBLE_PIECES } from "../physics/WorldBounds";
import { noteColour } from "../shared/piano";

/**
 * How a morsel is drawn: its size from what it is worth, its colour from the
 * note it sounds.
 *
 * **Size is the worth.** A morsel worth four of the smallest has to look
 * like it, or the tiers are a number on the wire that nobody playing can
 * see and walking to one morsel rather than another is guesswork. The width
 * is the cube root, so a fourfold morsel is four times the volume rather
 * than four times as wide, which would be a boulder beside a jelly.
 *
 * **Colour is the note, and only the note.** It used to run cool to hot with
 * the worth, which made it a second way of saying the same thing. It now
 * says something the size does not: every morsel sounds one of the 88 keys
 * of a piano, every C is one hue and every F# another, and the lower the key
 * the deeper the colour. The note is rolled apart from the worth, so two
 * morsels of the same colour can be worth different amounts - the size is
 * what to read for that. See `shared/piano`.
 *
 * **Colour, not brightness.** The morsels used to be cream to amber - pale,
 * barely coloured things that read well on a green floor and **disappeared**
 * on the Moon's. The reason is measurable: the floor is grey and runs from
 * `#939393` to `#c9cac9`, which covers the middle of the brightness range,
 * so no morsel can out-contrast all of it. The smallest came to `#e0dfd8`
 * with 8 levels between its channels - the floor's own colour, give or take.
 *
 * What a grey floor cannot match is **chroma**, which is why the keyboard's
 * colours hold their saturation all the way down and only move in lightness.
 * The deepest bass note, A0, is `#4d0e8b`: dark, but 125 levels between its
 * highest and lowest channel against the floor's 1.
 */
export function morselLook(tier: number, note: number = 0): { scale: number; color: number } {
  const whole = Number.isFinite(tier) ? Math.round(tier) : 1;
  const safe = Math.min(MORSEL_TIERS, Math.max(1, whole));

  return { scale: morselScale(safe), color: noteColour(note) };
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

  constructor(radius: number, capacity: number = MAX_VISIBLE_PIECES) {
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
      const look = morselLook(piece.tier, piece.note);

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
