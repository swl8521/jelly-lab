import { AOI_CELL_SIZE } from "./aoi";
import { MOON_SPHERE_RADIUS } from "../world/moon";

/**
 * Rooms cut out of a ball instead of a grid.
 *
 * The flat world's rooms are squares of a plane: `cellKeyOf(x, z)` rounds a
 * point to one. A ball has no such plane, and the two obvious ways of
 * pretending it does both fail.
 *
 * Keying by the flat map's own coordinates - longitude across, latitude down -
 * keeps every line of code that follows, and collapses at the poles. A room
 * 16 units wide at the equator is 1.4 units wide at 85 degrees and **0.14
 * units at 89.5**, which is a seventh of a jelly: a player walking near the
 * pole would cross rooms several times per step, rebuilding the map and
 * changing payload each time.
 *
 * A cube sphere fixes that and costs the cell key, the neighbour arithmetic,
 * the interest test and the room box all at once, because a cube's six faces
 * share no 2D space.
 *
 * What is here is the third way, and the cheapest of the three: **bands of
 * latitude, each with as many columns as fit round it**. The band height is
 * one room; the number of columns in a band falls with the cosine of its
 * latitude, so a room stays about square from the equator to the cap. There
 * is no pole singularity - the top band is a small ring of three - and the
 * seam is no seam at all, because a band's columns tile the whole way round
 * and the last is next to the first.
 *
 * | | equator | 76 deg | 82 deg | 87 deg |
 * |---|---|---|---|---|
 * | columns | 68 | 16 | 9 | 3 |
 * | room width | 16.0 | 15.6 | 16.8 | 16.8 |
 *
 * 1,478 rooms for the whole Moon.
 *
 * The widths above are measured at a band's middle. How many columns a band
 * is cut into is settled by the latitude there, so a band's equatorward edge
 * is wider than its nominal sixteen - about 20 units at 80 degrees south,
 * which is 1.7 times. What went wrong before was rooms getting *narrower*
 * than a jelly, so this is the side to err on.
 */

/** How wide a room is meant to be, along the ground, in units. */
export const SPHERE_CELL_SIZE = AOI_CELL_SIZE;

/** A band of latitude and a column of longitude: the room itself. */
export interface SphereCell {
  readonly key: string;
  readonly band: number;
  readonly column: number;
  /** The corners, in degrees. `minLat` is the southern edge. */
  readonly minLat: number;
  readonly maxLat: number;
  readonly minLon: number;
  readonly maxLon: number;
  /** The middle, which is what the room is named and drawn around. */
  readonly centre: { readonly lat: number; readonly lon: number };
}

/** How many bands of latitude a ball of this size is cut into. */
export function bandCount(
  size: number = SPHERE_CELL_SIZE,
  radius: number = MOON_SPHERE_RADIUS,
): number {
  return Math.max(2, Math.round((Math.PI * radius) / size));
}

/** The latitude at the middle of a band, in degrees. */
function bandCentre(band: number, bands: number): number {
  return 90 - ((band + 0.5) * 180) / bands;
}

/** How many columns go right round a band. One at the very least. */
export function columnCount(
  band: number,
  size: number = SPHERE_CELL_SIZE,
  radius: number = MOON_SPHERE_RADIUS,
): number {
  const bands = bandCount(size, radius);
  const held = Math.min(bands - 1, Math.max(0, Math.floor(band)));
  const ring = 2 * Math.PI * radius * Math.cos((bandCentre(held, bands) * Math.PI) / 180);

  return Math.max(1, Math.round(ring / size));
}

/** Brings a longitude into -180 up to but not including 180. */
export function wrapLongitude(lon: number): number {
  if (!Number.isFinite(lon)) return 0;

  const turned = ((lon + 180) % 360 + 360) % 360;

  return turned - 180;
}

/**
 * Which room a latitude and longitude is in.
 *
 * A latitude or longitude that is not a number means a client with nothing
 * placed yet, which is shown the middle of the world - the same answer the
 * flat world gives.
 */
export function sphereCellKeyOf(
  lat: number,
  lon: number,
  size: number = SPHERE_CELL_SIZE,
  radius: number = MOON_SPHERE_RADIUS,
): string {
  const bands = bandCount(size, radius);
  const atLat = Number.isFinite(lat) ? Math.min(90, Math.max(-90, lat)) : 0;
  const band = Math.min(bands - 1, Math.max(0, Math.floor(((90 - atLat) * bands) / 180)));
  const columns = columnCount(band, size, radius);
  const column = Math.min(
    columns - 1,
    Math.max(0, Math.floor(((wrapLongitude(lon) + 180) * columns) / 360)),
  );

  return `${band}:${column}`;
}

export function sphereCellOf(
  key: string,
  size: number = SPHERE_CELL_SIZE,
  radius: number = MOON_SPHERE_RADIUS,
): SphereCell {
  const [band, column] = key.split(":").map(Number);
  const bands = bandCount(size, radius);

  if (!Number.isInteger(band) || !Number.isInteger(column)
    || band < 0 || band >= bands) {
    throw new Error(`Not a sphere cell key: ${key}`);
  }

  const columns = columnCount(band, size, radius);

  if (column < 0 || column >= columns) {
    throw new Error(`Not a sphere cell key: ${key}`);
  }

  const wide = 360 / columns;
  const tall = 180 / bands;

  return {
    key,
    band,
    column,
    maxLat: 90 - band * tall,
    minLat: 90 - (band + 1) * tall,
    minLon: -180 + column * wide,
    maxLon: -180 + (column + 1) * wide,
    centre: { lat: bandCentre(band, bands), lon: -180 + (column + 0.5) * wide },
  };
}

/** How many rooms the whole ball holds. */
export function sphereCellCount(
  size: number = SPHERE_CELL_SIZE,
  radius: number = MOON_SPHERE_RADIUS,
): number {
  let total = 0;

  for (let band = 0; band < bandCount(size, radius); band++) {
    total += columnCount(band, size, radius);
  }

  return total;
}

/** How far apart two places on the ball are, along the ground, in units. */
export function groundDistance(
  fromLat: number, fromLon: number,
  toLat: number, toLon: number,
  radius: number = MOON_SPHERE_RADIUS,
): number {
  const a = (fromLat * Math.PI) / 180;
  const b = (toLat * Math.PI) / 180;
  const apart = ((wrapLongitude(toLon - fromLon)) * Math.PI) / 180;
  // The haversine, which keeps its accuracy for the short distances a room is
  // measured in, where the plain cosine formula loses most of its digits.
  const halfLat = Math.sin((b - a) / 2);
  const halfLon = Math.sin(apart / 2);
  const chord = halfLat * halfLat + Math.cos(a) * Math.cos(b) * halfLon * halfLon;

  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(Math.max(0, chord))));
}

/** How many points each edge of a room is measured at. */
const EDGE_SAMPLES = 9;

/**
 * How far a place lies outside a room, along the ground. Zero while inside.
 *
 * Measured by walking the room's edges rather than by clamping the latitude
 * and longitude. On a ball the nearest point of a latitude-longitude
 * rectangle is not generally the clamped one, and a distance that came out
 * too large would drop a room out of someone's interest - which is a player
 * who cannot see the player beside them.
 */
export function distanceToSphereCell(
  cell: SphereCell,
  lat: number,
  lon: number,
  radius: number = MOON_SPHERE_RADIUS,
): number {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return Infinity;

  const inLat = lat >= cell.minLat && lat <= cell.maxLat;
  const turned = wrapLongitude(lon - cell.minLon);
  const inLon = cell.maxLon - cell.minLon >= 360
    || (turned >= 0 && turned <= cell.maxLon - cell.minLon);

  if (inLat && inLon) return 0;

  let nearest = Infinity;

  for (let step = 0; step < EDGE_SAMPLES; step++) {
    const along = step / (EDGE_SAMPLES - 1);
    const atLat = cell.minLat + (cell.maxLat - cell.minLat) * along;
    const atLon = cell.minLon + (cell.maxLon - cell.minLon) * along;

    nearest = Math.min(
      nearest,
      // The two edges that run east and west.
      groundDistance(lat, lon, cell.minLat, atLon, radius),
      groundDistance(lat, lon, cell.maxLat, atLon, radius),
      // And the two that run north and south.
      groundDistance(lat, lon, atLat, cell.minLon, radius),
      groundDistance(lat, lon, atLat, cell.maxLon, radius),
    );
  }

  return nearest;
}

/**
 * The rooms a place can see into: its own and everything within `reach`.
 *
 * Whole bands are walked rather than guessing which columns are adjacent,
 * because the number of columns changes from band to band: a room near a pole
 * has a different count of neighbours than one at the equator, and no fixed
 * nine of them.
 */
export function sphereCellsWithin(
  lat: number,
  lon: number,
  reach: number,
  size: number = SPHERE_CELL_SIZE,
  radius: number = MOON_SPHERE_RADIUS,
): string[] {
  const bands = bandCount(size, radius);
  const tall = (Math.PI * radius) / bands;
  const atLat = Number.isFinite(lat) ? Math.min(90, Math.max(-90, lat)) : 0;
  const here = Math.floor(((90 - atLat) * bands) / 180);
  // A band is `tall` units of ground high, so nothing further than this many
  // bands away can reach.
  const spread = Math.ceil(reach / tall) + 1;
  const found: string[] = [];

  for (let band = Math.max(0, here - spread);
    band <= Math.min(bands - 1, here + spread); band++) {
    const columns = columnCount(band, size, radius);

    for (let column = 0; column < columns; column++) {
      const key = `${band}:${column}`;

      if (distanceToSphereCell(sphereCellOf(key, size, radius), lat, lon, radius) <= reach) {
        found.push(key);
      }
    }
  }

  return found;
}
