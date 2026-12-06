import * as THREE from "three";
import { nameTexture } from "./floorNames";

/**
 * 젤리 위에 뜨는 닉네임.
 *
 * Asked for so a room full of jellies is a room full of people: a colour
 * says which one is yours and nothing says who the other ones are.
 *
 * Black, with no outline (the user asked for both). The outline is what
 * `nameTexture` already leaves off for floor names, and black is what reads
 * on the Moon's pale ground - the one colour that is not also a jelly's.
 *
 * A sprite per jelly, kept between frames and moved, rather than one made
 * each time: the name does not change while the jelly walks around, and a
 * texture is a canvas.
 */

/** How tall the letters are in world units. */
const LETTER_HEIGHT = 0.62;

/** How far over the jelly's middle the name floats, in units. */
const CLEARANCE = 1.5;

/** The colour the user asked for: black, and no outline behind it. */
const NAME_COLOUR = "#141414";

/** One texture per name. A room has few names and they rarely change. */
const textures = new Map<string, THREE.CanvasTexture | null>();

/** How many names' textures are kept before the oldest are let go. */
const MOST_TEXTURES = 64;

function textureFor(name: string): THREE.CanvasTexture | null {
  const found = textures.get(name);
  if (found !== undefined) return found;

  const made = nameTexture(name, 4, NAME_COLOUR);

  if (made) {
    // No mipmaps, for the reason `NoteLabels` gives: a sprite that always
    // faces the camera has no use for them, and what the smaller levels do
    // to a few letters is average them into a grey smudge.
    made.generateMipmaps = false;
    made.minFilter = THREE.LinearFilter;
    made.premultiplyAlpha = false;
    made.needsUpdate = true;
  }

  if (textures.size >= MOST_TEXTURES) {
    // Oldest first. A map keeps insertion order, so this is the one that
    // has been here longest rather than the one least looked at - which is
    // near enough when the cap is this far above a room's worth of players.
    const oldest = textures.keys().next();
    if (!oldest.done) {
      textures.get(oldest.value)?.dispose();
      textures.delete(oldest.value);
    }
  }

  textures.set(name, made);
  return made;
}

/** Where a name goes: over the jelly, away from the Moon's middle. */
export function nameAbove(
  centre: { x: number; y: number; z: number },
  scale: number,
): { x: number; y: number; z: number } | null {
  if (![centre.x, centre.y, centre.z].every(Number.isFinite)) return null;
  if (!Number.isFinite(scale) || scale <= 0) return null;

  const far = Math.hypot(centre.x, centre.y, centre.z);
  // At the very middle of the Moon there is no up. Nothing stands there,
  // and straight up will do rather than a division by zero.
  const up = far === 0
    ? { x: 0, y: 1, z: 0 }
    : { x: centre.x / far, y: centre.y / far, z: centre.z / far };
  const out = CLEARANCE * scale;

  return {
    x: centre.x + up.x * out,
    y: centre.y + up.y * out,
    z: centre.z + up.z * out,
  };
}

export class JellyNames {
  readonly group = new THREE.Group();

  /** One sprite per jelly that has a name, by the room's own body id. */
  private readonly shown = new Map<string, { sprite: THREE.Sprite; name: string }>();

  /**
   * Puts every named jelly's label where that jelly is.
   *
   * Called with the whole room each frame: a label belongs to a body, and a
   * body that has gone, lost its name or changed it is dealt with here
   * rather than by anybody remembering to say so.
   */
  place(
    bodies: readonly {
      id: string;
      name?: string;
      scale: number;
      centre: { x: number; y: number; z: number };
    }[],
  ): void {
    const here = new Set<string>();

    for (const body of bodies) {
      if (body.name === undefined || body.name.length === 0) continue;

      const at = nameAbove(body.centre, body.scale);
      if (!at) continue;

      let one = this.shown.get(body.id);

      if (one && one.name !== body.name) {
        this.remove(body.id);
        one = undefined;
      }

      if (!one) {
        const texture = textureFor(body.name);
        if (!texture) continue;

        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
          map: texture,
          transparent: true,
          // Over the jellies: a name hidden behind the jelly it belongs to
          // is a name nobody can read.
          depthTest: false,
          depthWrite: false,
        }));
        const image = texture.image as { width: number; height: number };
        sprite.scale.set(
          (LETTER_HEIGHT * 2 * image.width) / image.height, LETTER_HEIGHT * 2, 1,
        );
        sprite.renderOrder = 2;
        this.group.add(sprite);
        one = { sprite, name: body.name };
        this.shown.set(body.id, one);
      }

      one.sprite.position.set(at.x, at.y, at.z);
      here.add(body.id);
    }

    for (const id of [...this.shown.keys()]) {
      if (!here.has(id)) this.remove(id);
    }
  }

  clear(): void {
    for (const id of [...this.shown.keys()]) this.remove(id);
  }

  dispose(): void {
    this.clear();
  }

  private remove(id: string): void {
    const one = this.shown.get(id);
    if (!one) return;

    this.group.remove(one.sprite);
    // The texture is shared between every label of this name, so only the
    // material goes.
    one.sprite.material.dispose();
    this.shown.delete(id);
  }
}
