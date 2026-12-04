import { MOON_HEIGHT_BAND, MOON_HEIGHT_GRID, MOON_HEIGHT_URL } from "./moonHeightGrid";
import { MOON_SPHERE_RADIUS, latLonOf, placeOf } from "./moon";

/**
 * How high the ground is, for the floor the jellies stand on and the mesh
 * they see.
 *
 * One grid, read through one function, which is the whole point: a crater a
 * player can roll into has to be the same shape to the physics as it is to
 * the eye. Before this the height was a shade baked into a picture - the
 * ground was one flat square with a drawing of craters on it - and a drawing
 * is something a jelly walks straight across.
 *
 * It replaced the picture rather than joining it. Real geometry lights
 * itself: the normals come from the triangles, so a crater catches the lamp
 * on one side and shades on the other and goes on doing it when the lighting
 * changes. A baked shade on top of that would be the same hill drawn twice.
 *
 * The shade also had a limit geometry does not. At the zoom a player looks
 * from, one cell of a five-kilometre grid came to twenty screen pixels, and
 * the craters looked like blocks; the best global LOLA product is 1.9 km and
 * the screen is 250 m, so no texture was going to be sharp. A mesh reads
 * between its samples and is as smooth as the screen.
 */

/** Where a height grid starts, how far apart its samples are, and how many. */
export interface HeightGrid {
  readonly minX: number;
  readonly minZ: number;
  readonly step: number;
  readonly width: number;
  readonly height: number;
}

/**
 * How much taller than life the ground is drawn and felt.
 *
 * The Moon is nearly flat at this scale. One unit is ten kilometres, so
 * Copernicus - 96 km across and 3.3 km deep - is a dish ten jelly widths
 * wide and **a third of a jelly deep**; the deepest named thing on the near
 * side, Grimaldi, is half a jelly. Left at life size there is nothing for a
 * jelly to roll into.
 *
 * Three, measured rather than chosen. Slopes across the whole near side at
 * this grid's spacing come to a median of 3.7 degrees at life size: flat.
 * Multiplied:
 *
 * | lift | median | 90th | 99th |
 * |------|--------|------|------|
 * | x1   | 3.7    | 11   | 19   |
 * | x3   | 10.9   | 30   | 46   |
 * | x5   | 17.7   | 44   | 60   |
 *
 * At five, a tenth of the surface is steeper than 44 degrees - a world a
 * jelly slides down rather than walks on. At three the ordinary ground is a
 * gentle 11 degrees, a tenth of it is hills at 30, and the steepest hundredth
 * is crater wall at 46 that a jelly really cannot climb. That last part is
 * terrain, not a fault.
 *
 * Turning this does not need the asset rebuilt: the grid is raw metres.
 */
export const HEIGHT_LIFT = 3;

/** Metres in one world unit, as `moon.ts` has it. Kept here to avoid a cycle. */
const METRES_PER_UNIT = 10_000;

export type Heights = Int16Array;

/**
 * The height of the ground under a point, in world units, lifted.
 *
 * Read between the samples rather than from the nearest one. Nearest would
 * make the floor a staircase of five-kilometre steps, which a jelly would
 * trip over and the mesh would show as facets; between them the ground is a
 * surface. Outside the grid it is flat - there is no Moon out there.
 */
export function heightAt(
  heights: Heights,
  x: number,
  z: number,
  grid: HeightGrid = MOON_HEIGHT_GRID,
  lift: number = HEIGHT_LIFT,
): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;

  const atX = (x - grid.minX) / grid.step - 0.5;
  const atZ = (z - grid.minZ) / grid.step - 0.5;
  const column = Math.floor(atX);
  const row = Math.floor(atZ);
  if (column < -1 || row < -1 || column > grid.width - 1 || row > grid.height - 1) return 0;

  const alongX = atX - column;
  const alongZ = atZ - row;
  const held = (c: number, r: number) => {
    const cc = Math.min(grid.width - 1, Math.max(0, c));
    const rr = Math.min(grid.height - 1, Math.max(0, r));

    return heights[rr * grid.width + cc];
  };

  const north = held(column, row) * (1 - alongX) + held(column + 1, row) * alongX;
  const south = held(column, row + 1) * (1 - alongX) + held(column + 1, row + 1) * alongX;

  return ((north * (1 - alongZ) + south * alongZ) * lift) / METRES_PER_UNIT;
}

/**
 * How light the ground is where it stands this high, from 0 to 1.
 *
 * Dark maria against bright highlands: see `MOON_HEIGHT_BAND`. Never below
 * 0.45 - a mare is darker than the highlands, not black, and a jelly
 * standing in one still has to be seen against it.
 */
export function albedoAt(metres: number, band = MOON_HEIGHT_BAND): number {
  const span = band.high - band.low || 1;
  const lie = Math.max(0, Math.min(1, (metres - band.low) / span));

  return 0.45 + 0.55 * lie;
}

/**
 * One request per page. A missing asset leaves the floor flat, which is a
 * worse map and a working room.
 */
let pending: Promise<Heights | null> | undefined;

export function loadHeights(url: string = MOON_HEIGHT_URL): Promise<Heights | null> {
  pending ??= fetch(url, { cache: "force-cache" }).then(async (response) => {
    if (!response.ok) throw new Error("Missing height asset");

    return readHeights(await response.arrayBuffer());
  }).catch(() => {
    pending = undefined;

    return null;
  });

  return pending;
}

/**
 * The grid out of the bytes it was written as.
 *
 * Copied rather than viewed when the buffer is not aligned to two bytes: a
 * typed array has to start on its own boundary, and a server reading a file
 * into a pooled buffer has no reason to oblige.
 */
export function readHeights(
  buffer: ArrayBuffer,
  byteOffset: number = 0,
  byteLength: number = buffer.byteLength - byteOffset,
  grid: HeightGrid = MOON_HEIGHT_GRID,
): Heights | null {
  if (byteLength !== grid.width * grid.height * 2) return null;

  if (byteOffset % 2 === 0) return new Int16Array(buffer, byteOffset, byteLength / 2);

  return new Int16Array(buffer.slice(byteOffset, byteOffset + byteLength));
}

/**
 * The ground as one function of where you are standing, or null.
 *
 * What the physics wants: `PhysicsWorld.floorField` asks only how high the
 * floor is under a point and does not care that the answer came from an
 * altimeter. Null where the bytes are not the grid, so a server with a
 * missing or half-written asset runs a flat room rather than a wrong one.
 */
export function groundFrom(
  buffer: ArrayBuffer,
  byteOffset?: number,
  byteLength?: number,
): ((x: number, z: number) => number) | null {
  const heights = readHeights(buffer, byteOffset, byteLength);
  if (!heights) return null;

  return (x, z) => heightAt(heights, x, z);
}

/**
 * How far the ground is from the Moon's centre, out along a direction.
 *
 * The round world's answer to `heightAt`, and it reads the same grid through
 * the same function. That is not a convenience: the grid was built by walking
 * longitude and latitude in the first place, so a direction is closer to how
 * the samples were taken than the flat map's (x, z) ever was. Nothing new is
 * generated, and the lift is applied once, where it always was.
 */
export function radiusAt(
  heights: Heights,
  x: number,
  y: number,
  z: number,
  grid: HeightGrid = MOON_HEIGHT_GRID,
  lift = HEIGHT_LIFT,
): number {
  const { lat, lon } = latLonOf(x, y, z);
  const at = placeOf(lat, lon);

  return MOON_SPHERE_RADIUS + heightAt(heights, at.x, at.z, grid, lift);
}

/**
 * The round ground as one function, or null, for `PhysicsWorld.roundWorld`.
 *
 * The same contract `groundFrom` keeps for the flat floor: null where the
 * bytes are not the grid, so a server with a missing asset runs a smooth ball
 * rather than a wrong one.
 */
export function roundGroundFrom(
  buffer: ArrayBuffer,
  byteOffset?: number,
  byteLength?: number,
): ((x: number, y: number, z: number) => number) | null {
  const heights = readHeights(buffer, byteOffset, byteLength);
  if (!heights) return null;

  return (x, y, z) => radiusAt(heights, x, y, z);
}

export { MOON_HEIGHT_BAND, MOON_HEIGHT_GRID, MOON_HEIGHT_URL };
