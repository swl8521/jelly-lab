import {
  albedoAt, HEIGHT_LIFT, type HeightGrid, type Heights, radiusAt,
} from "../world/moonHeight";
import { METRES_PER_UNIT, MOON_SPHERE_RADIUS, towards } from "../world/moon";
import * as THREE from "three";
import {
  type FloorLabel, NAME_SIZE, nameTexture,
} from "./floorNames";

/**
 * The Moon drawn as the ball it is.
 *
 * Two meshes, because one cannot do both jobs. The ground a jelly stands on
 * has to be as fine as the physics it is standing on - a crater wall is the
 * same shape to the eye as to the solver, which is the rule the flat floor
 * already kept. The ground on the horizon has to be cheap, because there is a
 * whole planet of it: the Moon's surface at the patch's spacing would be about
 * nine million quads.
 *
 * So: a fine `groundPatch` under the player, and a coarse `globeShell` for
 * everything else. The shell is drawn slightly inside the real radius so the
 * patch always wins where they overlap, rather than the two fighting over
 * which is nearer the camera.
 */

/** A triangle lattice, in the same shape `groundGrid` returns for the flat floor. */
export interface GlobeMesh {
  readonly positions: Float32Array;
  /** How light the ground is at each corner, in linear light. */
  readonly colours: Float32Array;
  readonly indices: Uint32Array;
  readonly columns: number;
  readonly rows: number;
}

interface Vector {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface GlobeTerrain {
  readonly baseRadius: number;
  sampleRadius(x: number, y: number, z: number): number;
}

/**
 * How far inside the true radius the coarse shell sits, in units.
 *
 * Six, not a hundredth. The shell's cells are 5.7 units across at 192
 * segments, and it crosses each one in a straight line; over that distance
 * the ground can swing the whole range the relief is drawn in - about 5.7
 * units from the deepest basin to the highest rim - so a shell laid a
 * hundredth of a unit under the true surface **comes up through the fine
 * ground**, and with it through anything standing there. That is what buried
 * the first globe's jelly to its shoulders and cut the bottoms off its
 * names: the pale ground in front of them was the shell.
 *
 * It can be sunk this far because it is no longer load-bearing. The fine
 * patch now reaches past the horizon, so the shell is only a backdrop
 * against which nothing is ever seen - a floor under the floor, there so
 * that a gap would show as ground rather than as space.
 */
export const SHELL_SINK = 6;

/**
 * How much of a patch's reach is spent on samples near the middle.
 *
 * The ground wanted underfoot and the ground wanted at the horizon are not
 * the same ground. Underfoot it has to be as fine as the physics - a quarter
 * of a unit, the flat floor's spacing - and at thirty units away a quarter of
 * a unit is far below one screen pixel. A patch fine enough underfoot and
 * wide enough to reach the horizon would be a hundred and thirty thousand
 * corners.
 *
 * So the samples are not evenly spread: their distance from the middle goes
 * as a blend of `t` and `t` cubed, which is dense in the middle and open at
 * the rim. At a third the patch is a quarter of a unit underfoot, about one
 * unit at twenty, and under two at the edge, for twenty-three thousand
 * corners - fewer than one room of the flat floor.
 *
 * One mesh, which is the other reason for doing it this way: rings of
 * different fineness meet along a seam that has to be stitched, and a seam
 * that is not stitched is a crack with space showing through it.
 */
export const PATCH_NEARNESS = 1 / 3;

/** Where a sample at `t`, from -1 to 1, lies across the patch. */
function spread(t: number): number {
  return PATCH_NEARNESS * t + (1 - PATCH_NEARNESS) * t * t * t;
}

/** How far apart the samples are at the middle of a patch, in units. */
export function patchSpacing(halfSize: number, across: number): number {
  return (halfSize * PATCH_NEARNESS * 2) / Math.max(1, across - 1);
}

/** sRGB to linear, for the one grey channel the ground is shaded with. */
const LINEAR_GREY = Array.from({ length: 256 }, (_, step) => {
  const channel = step / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
});

function unit(x: number, y: number, z: number): Vector {
  const length = Math.hypot(x, y, z);
  if (length === 0) return { x: 0, y: 1, z: 0 };
  return { x: x / length, y: y / length, z: z / length };
}

/**
 * Which way is up, east and north at a place on the ball.
 *
 * East is across the world's axis, which is what makes it east rather than
 * some arbitrary direction. Right on the axis - at a pole - there is no such
 * direction, so a fixed one is used: any basis will do there, and the
 * alternative is a zero vector that turns the mesh into NaN.
 */
export function basisAt(x: number, y: number, z: number): {
  up: Vector; east: Vector; north: Vector;
} {
  const up = unit(x, y, z);
  const across = Math.hypot(up.z, up.x);
  const east = across < 1e-9
    ? { x: 1, y: 0, z: 0 }
    : { x: up.z / across, y: 0, z: -up.x / across };

  return {
    up,
    east,
    // up x east, which comes out pointing at the near pole.
    north: {
      x: up.y * east.z - up.z * east.y,
      y: up.z * east.x - up.x * east.z,
      z: up.x * east.y - up.y * east.x,
    },
  };
}

/** The ground's height in real metres, from the radius it was drawn at. */
function metresOf(radius: number): number {
  return ((radius - MOON_SPHERE_RADIUS) * METRES_PER_UNIT) / HEIGHT_LIFT;
}

function greyOf(radius: number): number {
  const albedo = albedoAt(metresOf(radius));
  return LINEAR_GREY[Math.round(Math.min(1, Math.max(0, albedo)) * 255)];
}

/** Two triangles per cell, wound so the side facing away from the centre is the front. */
function knit(columns: number, rows: number): Uint32Array {
  const indices = new Uint32Array((columns - 1) * (rows - 1) * 6);

  for (let row = 0, at = 0; row < rows - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      const here = row * columns + column;
      const right = here + 1;
      const below = here + columns;

      indices[at++] = here;
      indices[at++] = below;
      indices[at++] = right;
      indices[at++] = right;
      indices[at++] = below;
      indices[at++] = below + 1;
    }
  }

  return indices;
}

/**
 * The fine ground around a point on the ball.
 *
 * `halfSize` is measured along the ground in units, so a patch is the same
 * size wherever it is made - at a pole as on the equator. The samples are laid
 * out on the plane that touches the ball under the player and then pushed out
 * onto it, which puts them exactly on the sphere; they bunch very slightly
 * toward the middle of a wide patch, which costs nothing because the middle is
 * where the player is.
 */
export function groundPatch(
  centre: Vector,
  halfSize: number,
  /** How many samples across. Odd, so one of them is underfoot. */
  across: number,
  heights: Heights | null,
  grid?: HeightGrid,
  shellSegments?: number,
  terrain?: GlobeTerrain,
): GlobeMesh {
  const { up, east, north } = basisAt(centre.x, centre.y, centre.z);
  const wide = Math.max(2, Math.round(across));
  const last = wide - 1;

  const positions = new Float32Array(wide * wide * 3);
  const colours = new Float32Array(wide * wide * 3);
  const baseRadius = terrain?.baseRadius ?? MOON_SPHERE_RADIUS;

  for (let row = 0, at = 0; row < wide; row++) {
    // North first, going south as the row number grows. The same way round as
    // the flat floor's rows and the shell's, so one winding serves all three:
    // across a row is east, down the rows is south, and east cross south is
    // out of the ground.
    const b = -halfSize * spread((row / last) * 2 - 1);

    for (let column = 0; column < wide; column++, at += 3) {
      const a = halfSize * spread((column / last) * 2 - 1);
      const out = unit(
        up.x * baseRadius + east.x * a + north.x * b,
        up.y * baseRadius + east.y * a + north.y * b,
        up.z * baseRadius + east.z * a + north.z * b,
      );
      let radius = terrain ? terrain.sampleRadius(out.x, out.y, out.z) : heights
        ? radiusAt(heights, out.x, out.y, out.z, grid)
        : MOON_SPHERE_RADIUS;
      const grey = terrain ? 1 : greyOf(radius);
      if (shellSegments) {
        const edge = Math.max(Math.abs(a), Math.abs(b)) / halfSize;
        const t = Math.max(0, Math.min(1, (edge - 0.75) / 0.25));
        if (t > 0) radius += (shellRadius(out, shellSegments, heights, grid, terrain) - radius) * t * t * (3 - 2 * t);
      }

      positions[at] = out.x * radius;
      positions[at + 1] = out.y * radius;
      positions[at + 2] = out.z * radius;
      colours[at] = grey;
      colours[at + 1] = grey;
      colours[at + 2] = grey;
    }
  }

  return { positions, colours, indices: knit(wide, wide), columns: wide, rows: wide };
}

/**
 * The whole ball, coarsely, for the horizon and for seeing the planet.
 *
 * `segments` is how many steps of longitude go right round; latitude gets half
 * as many, which keeps the cells roughly square. The seam at the antimeridian
 * is a seam in the mesh only - its two columns hold the same place, so the
 * ground is continuous across it, which is the whole gain over the flat map.
 */
export function globeShell(
  segments: number,
  heights: Heights | null,
  grid?: HeightGrid,
  sink = SHELL_SINK,
  terrain?: GlobeTerrain,
): GlobeMesh {
  const columns = Math.max(4, Math.round(segments)) + 1;
  const rows = Math.max(2, Math.round(segments / 2)) + 1;

  const positions = new Float32Array(columns * rows * 3);
  const colours = new Float32Array(columns * rows * 3);

  for (let row = 0, at = 0; row < rows; row++) {
    // North pole to south pole.
    const lat = 90 - (row * 180) / (rows - 1);

    for (let column = 0; column < columns; column++, at += 3) {
      const lon = -180 + (column * 360) / (columns - 1);
      const out = towards(lat, lon);
      const radius = (terrain ? terrain.sampleRadius(out.x, out.y, out.z) : heights
        ? radiusAt(heights, out.x, out.y, out.z, grid)
        : MOON_SPHERE_RADIUS) - sink;
      const grey = terrain ? 1 : greyOf(radius + sink);

      positions[at] = out.x * radius;
      positions[at + 1] = out.y * radius;
      positions[at + 2] = out.z * radius;
      colours[at] = grey;
      colours[at + 1] = grey;
      colours[at + 2] = grey;
    }
  }

  return { positions, colours, indices: knit(columns, rows), columns, rows };
}

/** Intersects the actual shell triangles, rather than resampling the height grid. */
export function shellRadius(
  direction: Vector, segments: number, heights: Heights | null, grid?: HeightGrid, terrain?: GlobeTerrain,
): number {
  const columns = Math.max(4, Math.round(segments));
  const rows = Math.max(2, Math.round(segments / 2));
  const lon = Math.atan2(direction.x, direction.z) * 180 / Math.PI;
  const lat = Math.asin(Math.max(-1, Math.min(1, direction.y))) * 180 / Math.PI;
  const column = Math.min(columns - 1, Math.floor((lon + 180) / 360 * columns));
  const row = Math.min(rows - 1, Math.floor((90 - lat) / 180 * rows));
  const corner = (x: number, y: number) => {
    const d = towards(90 - y * 180 / rows, -180 + x * 360 / columns);
    const r = terrain ? terrain.sampleRadius(d.x, d.y, d.z)
      : heights ? radiusAt(heights, d.x, d.y, d.z, grid) : MOON_SPHERE_RADIUS;
    // Match the shell's float32 vertex positions.
    return new THREE.Vector3(Math.fround(d.x * r), Math.fround(d.y * r), Math.fround(d.z * r));
  };
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(direction.x, direction.y, direction.z));
  const hit = new THREE.Vector3();
  // A latitude line bows between vertices; its triangle can belong to the
  // neighbouring row even when the direction's latitude belongs to this one.
  for (const y of [row, row - 1, row + 1]) {
    if (y < 0 || y >= rows) continue;
    for (const offset of [0, -1, 1]) {
      const x = (column + offset + columns) % columns;
      const a = corner(x, y), b = corner(x + 1, y);
      const c = corner(x, y + 1), d = corner(x + 1, y + 1);
      if (ray.intersectTriangle(a, c, b, false, hit) || ray.intersectTriangle(b, c, d, false, hit)) return hit.length();
    }
  }
  return terrain ? terrain.sampleRadius(direction.x, direction.y, direction.z)
    : heights ? radiusAt(heights, direction.x, direction.y, direction.z, grid) : MOON_SPHERE_RADIUS;
}

/**
 * A name laid over the round ground, cut up and draped over what is under it.
 *
 * The flat floor's `drapedOver` cuts a name into a lattice and lifts each
 * part to the ground beneath that part, because a name is up to twenty units
 * long and the ground under it is a hillside; laid on at one height the
 * letters get buried in the high side. The same is needed here, with "up"
 * read as "out from the centre": the lattice is laid out on the plane that
 * touches the ball under the name and each corner is pushed out to the ground
 * it is over, plus the clearance.
 *
 * Pure, so a test can check the shape without a drawing surface to put a
 * picture on.
 */
export interface DrapedName {
  readonly positions: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly columns: number;
  readonly rows: number;
}

/** How finely a name is cut up, in units. As finely as the ground itself. */
export const DRAPE_STEP = 0.25;

export function drapedOnGlobe(
  centre: Vector,
  width: number,
  depth: number,
  clearance: number,
  radius?: (x: number, y: number, z: number) => number,
): DrapedName {
  const { up, east, north } = basisAt(centre.x, centre.y, centre.z);
  const columns = Math.max(2, Math.ceil(width / DRAPE_STEP) + 1);
  const rows = Math.max(2, Math.ceil(depth / DRAPE_STEP) + 1);
  const alongEast = width / (columns - 1);
  const alongNorth = depth / (rows - 1);

  const positions = new Float32Array(columns * rows * 3);
  const uvs = new Float32Array(columns * rows * 2);

  for (let row = 0, at3 = 0, at2 = 0; row < rows; row++) {
    // North first, going south as the row grows, as the ground's rows do.
    const b = depth / 2 - row * alongNorth;

    for (let column = 0; column < columns; column++, at3 += 3, at2 += 2) {
      const a = -width / 2 + column * alongEast;
      const out = unit(
        up.x * MOON_SPHERE_RADIUS + east.x * a + north.x * b,
        up.y * MOON_SPHERE_RADIUS + east.y * a + north.y * b,
        up.z * MOON_SPHERE_RADIUS + east.z * a + north.z * b,
      );
      const ground = radius?.(out.x, out.y, out.z) ?? MOON_SPHERE_RADIUS;
      const at = (Number.isFinite(ground) ? ground : MOON_SPHERE_RADIUS) + clearance;

      positions[at3] = out.x * at;
      positions[at3 + 1] = out.y * at;
      positions[at3 + 2] = out.z * at;
      uvs[at2] = column / (columns - 1);
      // The picture's own up is north, so the name reads the way the map does.
      uvs[at2 + 1] = 1 - row / (rows - 1);
    }
  }

  return { positions, uvs, indices: knit(columns, rows), columns, rows };
}

/**
 * The name as something to draw, or null where there is nothing to draw on.
 *
 * `radius` is how far the ground is out along a direction. Without it the ball
 * is smooth and the name is laid on a sphere of one radius.
 */
export function globeLabel(
  name: string,
  centre: Vector,
  clearance: number,
  sharpness: number,
  colour: string,
  radius?: (x: number, y: number, z: number) => number,
): FloorLabel | null {
  const texture = nameTexture(name, sharpness, colour);
  if (!texture) return null;

  const shape = texture.image as { width: number; height: number };
  const draped = drapedOnGlobe(
    centre,
    (NAME_SIZE * shape.width) / shape.height,
    NAME_SIZE,
    clearance,
    radius,
  );

  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(draped.indices, 1));
  geometry.setAttribute("position", new THREE.BufferAttribute(draped.positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(draped.uvs, 2));
  geometry.computeBoundingSphere();

  const label: FloorLabel = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    // The picture's colours are already multiplied by their alpha: see
    // `nameTexture`, or the fringe comes back.
    premultipliedAlpha: true,
  }));

  // Drawn after the ground it sits on, so the two do not fight over a
  // hundredth of a unit.
  label.renderOrder = 2;

  return label;
}
