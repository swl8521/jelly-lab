import {
  albedoAt, HEIGHT_LIFT, type HeightGrid, type Heights, radiusAt,
} from "../world/moonHeight";
import { METRES_PER_UNIT, MOON_SPHERE_RADIUS, towards } from "../world/moon";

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

/** How far inside the true radius the coarse shell sits, in units. */
export const SHELL_SINK = 0.08;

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
  step: number,
  heights: Heights | null,
  grid?: HeightGrid,
): GlobeMesh {
  const { up, east, north } = basisAt(centre.x, centre.y, centre.z);
  const across = Math.max(2, Math.round((halfSize * 2) / step) + 1);
  const spacing = (halfSize * 2) / (across - 1);

  const positions = new Float32Array(across * across * 3);
  const colours = new Float32Array(across * across * 3);

  for (let row = 0, at = 0; row < across; row++) {
    // North first, going south as the row number grows. The same way round as
    // the flat floor's rows and the shell's, so one winding serves all three:
    // across a row is east, down the rows is south, and east cross south is
    // out of the ground.
    const b = halfSize - row * spacing;

    for (let column = 0; column < across; column++, at += 3) {
      const a = -halfSize + column * spacing;
      const out = unit(
        up.x * MOON_SPHERE_RADIUS + east.x * a + north.x * b,
        up.y * MOON_SPHERE_RADIUS + east.y * a + north.y * b,
        up.z * MOON_SPHERE_RADIUS + east.z * a + north.z * b,
      );
      const radius = heights
        ? radiusAt(heights, out.x, out.y, out.z, grid)
        : MOON_SPHERE_RADIUS;
      const grey = greyOf(radius);

      positions[at] = out.x * radius;
      positions[at + 1] = out.y * radius;
      positions[at + 2] = out.z * radius;
      colours[at] = grey;
      colours[at + 1] = grey;
      colours[at + 2] = grey;
    }
  }

  return { positions, colours, indices: knit(across, across), columns: across, rows: across };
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
      const radius = (heights
        ? radiusAt(heights, out.x, out.y, out.z, grid)
        : MOON_SPHERE_RADIUS) - SHELL_SINK;
      const grey = greyOf(radius + SHELL_SINK);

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
