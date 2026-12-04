import * as THREE from "three";

/**
 * A name printed on the floor, following the ground the way a decal does.
 *
 * Three things here were each causing a wrong-coloured fringe around every
 * letter, and all three are needed: see the comments in `nameTexture`. They
 * were found on a map of Korean towns and they are nothing to do with what
 * the word says, so this is kept apart from the map that uses it.
 */

/** How tall the letters of a name are, in jelly widths. */
export const NAME_SIZE = 2.4;

/**
 * A name drawn once and kept: names do not change.
 *
 * Null where there is nothing to write on. A map with no names is still a
 * map, and a browser that cannot give out a drawing surface should lose the
 * labels rather than the floor.
 */
/** The size the picture of a name is drawn at, before it is laid on the floor. */
const LETTER_PIXELS = 64;

/** Measured once each: the same names come back every time a room is built. */
const measured = new Map<string, number>();

/**
 * How wide a name is when it is printed on the floor, in world units.
 *
 * Wanted before the picture exists, so a caller can tell whether two names
 * would land on top of each other. Guessed from the letter count where there
 * is no drawing surface to measure with - a test, or a browser that refuses
 * a canvas - which is near enough to lay names out by and never used to draw.
 */
export function nameWidth(name: string, size: number = NAME_SIZE): number {
  let letters = measured.get(name);

  if (letters === undefined) {
    const paper = typeof document === "undefined"
      ? null
      : document.createElement("canvas").getContext("2d");

    if (paper) {
      paper.font = `600 ${LETTER_PIXELS}px sans-serif`;
      letters = Math.ceil(paper.measureText(name).width);
    } else {
      letters = Math.ceil(name.length * LETTER_PIXELS * 0.55);
    }

    measured.set(name, letters);
  }

  // The picture carries half a letter of air either side, and is two letters
  // tall: see `nameTexture`.
  return (size * (letters + LETTER_PIXELS)) / (LETTER_PIXELS * 2);
}

export function nameTexture(
  name: string,
  sharpness: number,
  colour: string,
): THREE.CanvasTexture | null {
  const scale = LETTER_PIXELS;
  if (typeof document === "undefined") return null;

  const canvas = document.createElement("canvas");
  const measuring = canvas.getContext("2d");
  if (!measuring) return null;

  measuring.font = `600 ${scale}px sans-serif`;
  canvas.width = Math.ceil(measuring.measureText(name).width) + scale;
  canvas.height = scale * 2;

  const paper = canvas.getContext("2d");
  if (!paper) return null;

  paper.font = `600 ${scale}px sans-serif`;
  paper.textAlign = "center";
  paper.textBaseline = "middle";
  // No outline. It was there to keep a name readable on a floor of any
  // colour, but each floor is chosen to be a colour names stand out against,
  // and at this size the outline read as a smudge around every word.
  paper.fillStyle = colour;
  paper.fillText(name, canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);

  // A canvas texture arrives with no colour space of its own, so the sRGB
  // values written on it were being read as if they were already linear:
  // every colour came out wrong, the near-transparent edge pixels most of all.
  texture.colorSpace = THREE.SRGBColorSpace;
  // The background of the canvas is transparent *black*. Shrinking the
  // texture for a mipmap averages the letter's soft edge against it, and
  // without premultiplied alpha that average is part black - a dark fringe
  // tracing every letter.
  texture.premultiplyAlpha = true;
  // A name lies flat on the floor and the camera looks across it, which is
  // the one case mipmaps are worst at: the level changes from one step of
  // the surface to the next, and the fringe came and went along the letter
  // in dashes. As many samples as this machine will give.
  texture.anisotropy = sharpness;

  return texture;
}

export type FloorLabel = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

/**
 * How far apart the corners of a name's own lattice are, in world units.
 *
 * A name is laid over ground that is not flat, so it is cut up and draped
 * over it rather than laid on at one height. A quarter, which is how finely
 * the floor itself is cut: a coarser cut leaves the name a chord across
 * ground that bows up through it on a crater rim.
 */
const DRAPE_STEP = 0.25;

/**
 * The rectangle a name is printed on, cut up and laid over the ground.
 *
 * This used to be one flat `PlaneGeometry` at the height of the ground under
 * the name's middle, and on the Moon it was **buried**: the ground rises
 * more than the clearance within half a unit on any ordinary slope, so the
 * letters were sunk into the hillside they were naming and only the parts
 * over the low side showed. Draped, every part of a name sits the same small
 * distance over the ground beneath that part.
 *
 * Exported for its test: a name needs a drawing surface and the tests have
 * none, so the shape is checked without the picture on it.
 */
export function drapedOver(
  at: { x: number; z: number },
  width: number,
  depth: number,
  clearance: number,
  groundAt?: (x: number, z: number) => number,
): THREE.BufferGeometry {
  const columns = Math.max(2, Math.ceil(width / DRAPE_STEP) + 1);
  const rows = Math.max(2, Math.ceil(depth / DRAPE_STEP) + 1);
  const alongX = width / (columns - 1);
  const alongZ = depth / (rows - 1);

  const positions = new Float32Array(columns * rows * 3);
  const uvs = new Float32Array(columns * rows * 2);

  for (let row = 0, at3 = 0, at2 = 0; row < rows; row++) {
    const z = at.z - depth / 2 + row * alongZ;
    for (let column = 0; column < columns; column++, at3 += 3, at2 += 2) {
      const x = at.x - width / 2 + column * alongX;
      const ground = groundAt?.(x, z) ?? 0;

      positions[at3] = x;
      positions[at3 + 1] = (Number.isFinite(ground) ? ground : 0) + clearance;
      positions[at3 + 2] = z;
      uvs[at2] = column / (columns - 1);
      // The picture's own up is north, which is where a laid-down plane used
      // to put it: the name reads the way the map does.
      uvs[at2 + 1] = 1 - row / (rows - 1);
    }
  }

  const indices = new Uint32Array((columns - 1) * (rows - 1) * 6);
  for (let row = 0, next = 0; row < rows - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      const here = row * columns + column;
      // Wound upper side front, as the ground is.
      indices[next++] = here;
      indices[next++] = here + columns;
      indices[next++] = here + 1;
      indices[next++] = here + 1;
      indices[next++] = here + columns;
      indices[next++] = here + columns + 1;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.computeBoundingSphere();

  return geometry;
}

/**
 * The name laid over the floor, `clearance` above the ground, or null.
 *
 * `groundAt` is how high the ground is at a point. Without it the floor is
 * flat and the name is one rectangle on it.
 */
export function floorLabel(
  name: string,
  at: { x: number; z: number },
  clearance: number,
  sharpness: number,
  colour: string,
  groundAt?: (x: number, z: number) => number,
): FloorLabel | null {
  const texture = nameTexture(name, sharpness, colour);
  if (!texture) return null;

  const shape = texture.image as { width: number; height: number };
  const label: FloorLabel = new THREE.Mesh(
    drapedOver(at, (NAME_SIZE * shape.width) / shape.height, NAME_SIZE, clearance, groundAt),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      // To match the texture above: tell the blend the colours have already
      // been multiplied by their alpha, or the fringe comes back.
      premultipliedAlpha: true,
    }),
  );

  // Drawn after the floor it sits on, so the two do not fight over a
  // hundredth of a unit.
  label.renderOrder = 2;

  return label;
}

/** Takes a label apart: its lattice, its picture and the material holding both. */
export function disposeLabel(label: FloorLabel): void {
  label.geometry.dispose();
  label.material.map?.dispose();
  label.material.dispose();
}
