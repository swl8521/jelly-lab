import { AOI_CELL_SIZE, cellKeyOf, cellOf } from "../shared/aoi";

/**
 * As much of the map as a player can see from where they stand.
 *
 * The whole map drawn at once was two things nobody asked for: ground
 * hanging over floor that does not exist yet - the world is only as wide as
 * the rooms people have walked into - and a drawing of places the player
 * cannot get to without walking there anyway. A map is for where you are.
 *
 * So the floor shows the room you are in, and the eight around it, and the
 * drawing is rebuilt when you walk into another room. Everything here is
 * about cutting the map down to that square.
 *
 * This was bigger. It held a country: rings to triangulate, a coastline to
 * trace, and twelve thousand points of road filed room by room so that
 * crossing a boundary did not cost four milliseconds of the frame a player
 * was moving on. The Moon needs none of it - its ground is one square and
 * its lines are circles worked out where they are drawn - so what is left
 * is the box and one piece of arithmetic. `git log` has the rest.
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

/**
 * The parts of a path inside the box, as pairs of points to draw between.
 *
 * Liang and Barsky's: for each step, how much of it is inside each side.
 * Open, not closed - a path cut at the side of the box stops there rather
 * than running along the side, because the side of a box is not a crater
 * rim and drawing it as one would ring every room in a square.
 */
export function clipCoast(path: readonly number[], box: MapBox): number[] {
  const out: number[] = [];

  for (let i = 0; i < path.length - 2; i += 2) {
    let [ax, az, bx, bz] = [path[i], path[i + 1], path[i + 2], path[i + 3]];
    let from = 0;
    let to = 1;
    const dx = bx - ax;
    const dz = bz - az;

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
