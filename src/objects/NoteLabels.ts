import * as THREE from "three";
import { nameTexture } from "./floorNames";
import { noteOf, noteColour } from "../shared/piano";

/**
 * The note a morsel was, printed over the place it was eaten.
 *
 * Asked for to settle a question the ear could not: a player heard morsels go
 * without a sound and could not tell which half of the chain had dropped it.
 * There are two halves. Working out *which* morsel was eaten happens on this
 * page from what the room sends (`shared/eaten.ts`), and sounding it needs an
 * audio context that is awake. A label that appears says the first half
 * found the morsel; how it is written says what the second half did with it.
 *
 * So: `C4` in the morsel's own colour is a note that sounded. `(C4)` in grey
 * is one that was found and not played - the page has not been touched yet,
 * or the morsel sound is switched off. Nothing at all over a morsel that
 * vanished means the pairing missed it, which is the room's end of the
 * problem and not the ear's.
 */

/** How long a label stays, in seconds. */
export const NOTE_LABEL_LINGER = 1.1;
/** The same number, read by the drift. */
const LINGER = NOTE_LABEL_LINGER;
/** How far it drifts away from the ground while it does, in units. */
const DRIFT = 1.6;
/** How far off the ground it starts. A morsel is about a quarter of a unit. */
const CLEARANCE = 0.6;
/** How tall the letters are in world units at the label's own distance. */
const LETTER_HEIGHT = 0.9;
/** A note that was found but not played. */
const SILENT_COLOUR = "#9aa3ad";

interface Shown {
  readonly sprite: THREE.Sprite;
  /** Out from the middle of the Moon, which is the way the label drifts. */
  readonly up: THREE.Vector3;
  readonly from: THREE.Vector3;
  left: number;
}

/** One texture per note and state: there are 88 notes and two states. */
const textures = new Map<string, THREE.CanvasTexture | null>();

/**
 * What a label says.
 *
 * Bracketed when it did not sound, as well as grey: a grey label at arm's
 * length on grey ground is one nobody is sure they saw, and the question
 * being asked is exactly whether there was a sound.
 */
export function noteLabelText(key: number, sounded: boolean): string {
  const { name } = noteOf(key);
  return sounded ? name : `(${name})`;
}

/** And in what colour: the morsel's own, so the label matches the food. */
export function noteLabelColour(key: number, sounded: boolean): string {
  if (!sounded) return SILENT_COLOUR;

  return `#${noteColour(key).toString(16).padStart(6, "0")}`;
}

/**
 * Where a label is and how solid, from how long it has left.
 *
 * Full strength for the first half of its life and then away, so the note is
 * read while it is still beside the morsel it names.
 */
export function noteLabelDrift(left: number): { out: number; opacity: number } {
  const held = Math.min(LINGER, Math.max(0, Number.isFinite(left) ? left : 0));
  const gone = 1 - held / LINGER;

  return { out: DRIFT * gone, opacity: Math.min(1, 2 * (1 - gone)) };
}

function textureFor(key: number, sounded: boolean): THREE.CanvasTexture | null {
  const token = `${key}:${sounded}`;
  const found = textures.get(token);
  if (found !== undefined) return found;

  const made = nameTexture(
    noteLabelText(key, sounded), 4, noteLabelColour(key, sounded),
  );

  if (made) {
    // No mipmaps. A floor name lies flat and is read across, so it needs
    // them; a label is a sprite that always faces the camera and is a few
    // letters wide. What the smaller levels did was average the whole word
    // into one grey smudge and lay it over the sprite - the grey box behind
    // the letters, which is what a mipmap of text looks like.
    made.generateMipmaps = false;
    made.minFilter = THREE.LinearFilter;
    // And not premultiplied, unlike a floor name. A label fades out by its
    // material's opacity, and opacity scales the alpha alone - premultiplied
    // blending wants the colour scaled with it, so a fading label kept full
    // colour against falling alpha and went additive: a white ghost in the
    // last moments of every note. Straight alpha fades the way the shader
    // expects, and the fringe premultiplying was for came from the mipmaps
    // that are off above.
    made.premultiplyAlpha = false;
    made.needsUpdate = true;
  }

  textures.set(token, made);
  return made;
}

export class NoteLabels {
  readonly group = new THREE.Group();

  private readonly shown: Shown[] = [];

  /**
   * Prints this note over a place.
   *
   * `sounded` is whether the page actually played it, which is the thing
   * being asked about and not something the label can work out for itself.
   */
  show(key: number, at: { x: number; y: number; z: number }, sounded: boolean): void {
    if (![at.x, at.y, at.z].every(Number.isFinite)) return;

    const texture = textureFor(key, sounded);
    if (!texture) return;

    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      // Over the ground and over the jellies: the label is a readout, and one
      // hidden behind the jelly that just ate is a readout nobody can use.
      depthTest: false,
      depthWrite: false,
    }));
    // The texture is as wide as the word and two letters tall, so the sprite
    // keeps that ratio or the letters come out stretched.
    const image = texture.image as { width: number; height: number };
    sprite.scale.set(
      (LETTER_HEIGHT * 2 * image.width) / image.height, LETTER_HEIGHT * 2, 1,
    );
    // Drawn after everything else, so `depthTest: false` does not let the
    // ground paint over it.
    sprite.renderOrder = 2;

    const up = new THREE.Vector3(at.x, at.y, at.z);
    // At the middle of the Moon there is no up; straight up will do, and
    // nothing is ever eaten there.
    if (up.lengthSq() === 0) up.set(0, 1, 0);
    up.normalize();

    const from = new THREE.Vector3(at.x, at.y, at.z).addScaledVector(up, CLEARANCE);
    sprite.position.copy(from);

    this.group.add(sprite);
    this.shown.push({ sprite, up, from, left: LINGER });
  }

  /** Drifts the labels off the ground and fades them out. */
  update(deltaTime: number): void {
    if (this.shown.length === 0) return;
    const step = Number.isFinite(deltaTime) ? Math.max(0, deltaTime) : 0;

    for (let at = this.shown.length - 1; at >= 0; at--) {
      const one = this.shown[at];
      one.left -= step;

      if (one.left <= 0) {
        this.remove(at);
        continue;
      }

      const { out, opacity } = noteLabelDrift(one.left);
      one.sprite.position.copy(one.from).addScaledVector(one.up, out);
      (one.sprite.material as THREE.SpriteMaterial).opacity = opacity;
    }
  }

  clear(): void {
    for (let at = this.shown.length - 1; at >= 0; at--) this.remove(at);
  }

  dispose(): void {
    this.clear();
  }

  private remove(at: number): void {
    const [one] = this.shown.splice(at, 1);
    this.group.remove(one.sprite);
    // The texture is shared between every label of this note, so only the
    // material goes.
    (one.sprite.material as THREE.SpriteMaterial).dispose();
  }
}
