import { AOI_CELL_SIZE, cellKeyOf, cellOf } from "../shared/aoi";
import { KOREA_COAST } from "./korea";
import { KOREA_PLACES, type KoreaPlace } from "./koreaPlaces";
import { KOREA_ROADS } from "./koreaRoads";
import { KOREA_RIVERS } from "./koreaRivers";

/**
 * As much of the country as a player can see from where they stand.
 *
 * The whole map drawn at once was two things nobody asked for: a country
 * hanging over floor that does not exist yet - the world is only as wide as
 * the rooms people have walked into - and a drawing of places the player
 * cannot get to without walking there anyway. A map is for where you are.
 *
 * So the floor shows the room you are in, and the eight around it, and the
 * drawing is rebuilt when you walk into another room. Everything here is
 * about cutting the country down to that square.
 */

export interface MapBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * The square of floor to draw: the room this point is in, and `spread`
 * rooms out from it in every direction. Zero is this room alone.
 */
export function boxAround(
  point: { x: number; z: number },
  spread: number = 1,
  cellSize: number = AOI_CELL_SIZE,
): MapBox {
  const room = cellOf(cellKeyOf(point.x, point.z, cellSize), cellSize);
  const out = spread * cellSize;

  return {
    minX: room.minX - out,
    maxX: room.maxX + out,
    minZ: room.minZ - out,
    maxZ: room.maxZ + out,
  };
}

/** Whether a box holds a point, edges counted as in. */
export function boxHolds(box: MapBox, x: number, z: number): boolean {
  return x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ;
}

type Side = "minX" | "maxX" | "minZ" | "maxZ";

function inside(box: MapBox, side: Side, x: number, z: number): boolean {
  if (side === "minX") return x >= box.minX;
  if (side === "maxX") return x <= box.maxX;
  if (side === "minZ") return z >= box.minZ;

  return z <= box.maxZ;
}

/** Where a line between two points meets one side of the box. */
function meeting(
  box: MapBox, side: Side,
  ax: number, az: number, bx: number, bz: number,
): [number, number] {
  if (side === "minX" || side === "maxX") {
    const at = side === "minX" ? box.minX : box.maxX;
    return [at, az + ((bz - az) * (at - ax)) / (bx - ax)];
  }

  const at = side === "minZ" ? box.minZ : box.maxZ;

  return [ax + ((bx - ax) * (at - az)) / (bz - az), at];
}

/**
 * A ring cut down to the box, as a closed ring of flat pairs.
 *
 * Sutherland and Hodgman's: cut against one side at a time, which works
 * because a box is convex. Empty when none of the ring is in the box.
 */
export function clipRing(ring: readonly number[], box: MapBox): number[] {
  let points = [...ring];
  // The ring repeats its first point at the end, which this does not want:
  // it closes the ring itself.
  if (points.length >= 4
    && points[0] === points[points.length - 2]
    && points[1] === points[points.length - 1]) points = points.slice(0, -2);

  for (const side of ["minX", "maxX", "minZ", "maxZ"] as const) {
    const kept: number[] = [];
    const count = points.length / 2;

    for (let i = 0; i < count; i++) {
      const j = (i + count - 1) % count;
      const [ax, az] = [points[j * 2], points[j * 2 + 1]];
      const [bx, bz] = [points[i * 2], points[i * 2 + 1]];
      const bIn = inside(box, side, bx, bz);
      const aIn = inside(box, side, ax, az);

      if (bIn !== aIn) kept.push(...meeting(box, side, ax, az, bx, bz));
      if (bIn) kept.push(bx, bz);
    }

    points = kept;
    if (points.length === 0) return [];
  }

  return points;
}

/**
 * The parts of a ring's coastline inside the box, as pairs of points to
 * draw lines between.
 *
 * Not the clipped ring: that ring is closed along the sides of the box, and
 * the sides of a box are not coast. This keeps only the real coast.
 */
export function clipCoast(ring: readonly number[], box: MapBox): number[] {
  const out: number[] = [];

  for (let i = 0; i < ring.length - 2; i += 2) {
    let [ax, az, bx, bz] = [ring[i], ring[i + 1], ring[i + 2], ring[i + 3]];
    let from = 0;
    let to = 1;
    const dx = bx - ax;
    const dz = bz - az;

    // Liang and Barsky's: how much of this step is inside each side.
    const edges: [number, number][] = [
      [-dx, ax - box.minX], [dx, box.maxX - ax],
      [-dz, az - box.minZ], [dz, box.maxZ - az],
    ];
    let drawn = true;

    for (const [towards, room] of edges) {
      if (towards === 0) {
        if (room < 0) { drawn = false; break; }
        continue;
      }

      const at = room / towards;
      if (towards < 0) from = Math.max(from, at);
      else to = Math.min(to, at);
    }

    if (!drawn || from > to) continue;

    [ax, az, bx, bz] = [ax + dx * from, az + dz * from, ax + dx * to, az + dz * to];
    // A step that only grazes a corner of the box clips to a single point,
    // and a line from a point to itself is not a line.
    if (ax === bx && az === bz) continue;

    out.push(ax, az, bx, bz);
  }

  return out;
}

/** The country, cut down to the box: closed rings of flat pairs. */
export function landIn(
  box: MapBox,
  rings: readonly (readonly number[])[] = KOREA_COAST,
): number[][] {
  const out: number[][] = [];

  for (const ring of rings) {
    const kept = clipRing(ring, box);
    if (kept.length >= 6) out.push(kept);
  }

  return out;
}

/**
 * Every road step, filed under the rooms it passes through.
 *
 * The roads are twelve thousand points, and walking all of them to find the
 * few in one room cost four milliseconds of the frame a player crosses a
 * boundary on - a stutter at exactly the moment they are moving. Filing
 * them costs that once, at the first room drawn, and nothing after.
 *
 * A step is filed under every room its own box covers, not only the two its
 * ends are in: a simplified road step can be several kilometres long and a
 * room is sixteen, so a step can cross a whole room without either end
 * being in it. Built lazily: a lab that never opens the shared world never
 * pays for it.
 */
let roadsByRoom: Map<string, number[][]> | null = null;
const riversByRoom=new Map<number,Map<string,number[][]>>();

function fileRoads(roads: readonly (readonly number[])[], cellSize: number): Map<string, number[][]> {
  const filed = new Map<string, number[][]>();

  for (const road of roads) {
    for (let i = 0; i < road.length - 2; i += 2) {
      const step = [road[i], road[i + 1], road[i + 2], road[i + 3]];
      const from = cellOf(cellKeyOf(
        Math.min(step[0], step[2]), Math.min(step[1], step[3]), cellSize,
      ), cellSize);
      const to = cellOf(cellKeyOf(
        Math.max(step[0], step[2]), Math.max(step[1], step[3]), cellSize,
      ), cellSize);

      for (let x = from.minX; x <= to.minX; x += cellSize) {
        for (let z = from.minZ; z <= to.minZ; z += cellSize) {
          const room = cellKeyOf(x, z, cellSize);
          const already = filed.get(room);
          if (already) already.push(step);
          else filed.set(room, [step]);
        }
      }
    }
  }

  return filed;
}

/** Open river paths, indexed independently from the OSM road database. */
export function riversIn(box:MapBox,rivers:readonly (readonly number[])[]=KOREA_RIVERS,cellSize=AOI_CELL_SIZE):number[] {
  if(rivers!==KOREA_RIVERS) return rivers.flatMap(path=>clipCoast(path,box));
  let filed=riversByRoom.get(cellSize);
  if(!filed) {filed=fileRoads(rivers,cellSize);riversByRoom.set(cellSize,filed);}
  const out:number[]=[],seen=new Set<number[]>();
  for(let x=box.minX;x<box.maxX;x+=cellSize) for(let z=box.minZ;z<box.maxZ;z+=cellSize) {
    for(const step of filed.get(cellKeyOf(x,z,cellSize)) ?? []) {
      if(seen.has(step)) continue;
      seen.add(step);out.push(...clipCoast(step,box));
    }
  }
  return out;
}

/** The roads in the box, as pairs of points. */
export function roadsIn(
  box: MapBox,
  roads: readonly (readonly number[])[] = KOREA_ROADS,
  cellSize: number = AOI_CELL_SIZE,
): number[] {
  // Only the stock roads are worth filing; a caller with its own handful
  // is tested against them directly.
  if (roads !== KOREA_ROADS) {
    const out: number[] = [];
    for (const road of roads) out.push(...clipCoast(road, box));

    return out;
  }

  roadsByRoom ??= fileRoads(roads, cellSize);

  const out: number[] = [];
  const seen = new Set<number[]>();

  // The box's sides are room boundaries, so stopping short of the far one
  // visits each of its rooms exactly once.
  for (let x = box.minX; x < box.maxX; x += cellSize) {
    for (let z = box.minZ; z < box.maxZ; z += cellSize) {
      for (const step of roadsByRoom.get(cellKeyOf(x, z, cellSize)) ?? []) {
        // A step filed under two rooms, both of them in this box, is one
        // step and not two.
        if (seen.has(step)) continue;
        seen.add(step);
        out.push(...clipCoast(step, box));
      }
    }
  }

  return out;
}

/** The coastline in the box, as pairs of points. */
export function coastIn(
  box: MapBox,
  rings: readonly (readonly number[])[] = KOREA_COAST,
): number[] {
  const out: number[] = [];
  for (const ring of rings) out.push(...clipCoast(ring, box));

  return out;
}

/**
 * How many names to draw at once.
 *
 * OpenStreetMap has 1,550 named places in the country, which over nine
 * rooms comes to about thirty-five - a floor of overlapping labels and no
 * map underneath. A dozen is a map with names on it. Cities first, then the
 * ones nearest the middle of what you are looking at, which is where you
 * are standing.
 */
export const MOST_NAMES = 12;

/** The places named in the box: the largest, then the nearest, first. */
export function placesIn(
  box: MapBox,
  places: readonly KoreaPlace[] = KOREA_PLACES,
  most: number = MOST_NAMES,
): KoreaPlace[] {
  const middle = { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2 };
  const away = (one: KoreaPlace) => Math.hypot(one.x - middle.x, one.z - middle.z);

  return places
    .filter((one) => boxHolds(box, one.x, one.z))
    .sort((a, b) => b.rank - a.rank || away(a) - away(b))
    .slice(0, most);
}
