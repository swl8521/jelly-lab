/**
 * Area of interest: which part of the world a client is sent.
 *
 * Without this the server sends the whole world to everyone, so one person's
 * traffic grows with the world's population. With it, traffic follows what is
 * near them instead.
 *
 * Interest is worked out per cell rather than per person, so everyone standing
 * in the same cell is sent the same bytes and the server encodes them once.
 * The cost of sharing is that a cell's payload is a superset of what any one
 * person in it strictly needs - the cell is one cell wide, so its edge reaches
 * a little further than the person at its middle.
 *
 * See docs/MULTIPLAYER_DESIGN.md, stages 2 and 3.
 */

/**
 * How coarsely a viewpoint is rounded before it is used. Bigger cells mean
 * fewer payloads to build and more bytes sent to each person; smaller cells
 * mean the opposite.
 */
export const AOI_CELL_SIZE = 8;

/** The square of world a viewpoint was rounded to. */
export interface AoiCell {
  readonly key: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export function cellKeyOf(x: number, z: number, size: number = AOI_CELL_SIZE): string {
  // A viewpoint that is not a number means a client with nothing placed yet,
  // which is shown the middle of the world.
  const column = Number.isFinite(x) ? Math.floor(x / size) : 0;
  const row = Number.isFinite(z) ? Math.floor(z / size) : 0;

  return `${column}:${row}`;
}

export function cellOf(key: string, size: number = AOI_CELL_SIZE): AoiCell {
  const [column, row] = key.split(":").map(Number);

  if (!Number.isInteger(column) || !Number.isInteger(row)) {
    throw new Error(`Not a cell key: ${key}`);
  }

  return {
    key,
    minX: column * size,
    maxX: (column + 1) * size,
    minZ: row * size,
    maxZ: (row + 1) * size,
  };
}

/** How far a point lies outside the cell. Zero while it is inside. */
export function distanceToCell(cell: AoiCell, x: number, z: number): number {
  const outX = Math.max(cell.minX - x, 0, x - cell.maxX);
  const outZ = Math.max(cell.minZ - z, 0, z - cell.maxZ);

  return Math.hypot(outX, outZ);
}

/**
 * Whether a point is close enough to a cell that everyone in the cell should
 * be told about it. Measured from the cell rather than from one person, so
 * the answer is the same for everyone sharing the payload.
 */
export function isWithinInterest(
  cell: AoiCell,
  x: number,
  z: number,
  radius: number,
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;

  return distanceToCell(cell, x, z) <= radius;
}
