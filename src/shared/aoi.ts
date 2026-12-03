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
 * How wide one room is.
 *
 * A room is the arena people already know, near enough: the floor they have
 * been standing on all along, with the world's first jellies all in it rather
 * than split across four rooms. Bigger rooms mean fewer payloads to build and
 * more bytes in each; smaller ones mean the opposite.
 */
export const AOI_CELL_SIZE = 16;

/** The square of world a viewpoint was rounded to. */
export interface AoiCell {
  readonly key: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Cells are laid out around the middle of the world, not from its corner.
 *
 * Cell `0:0` is the square the origin sits in the middle of, so the world's
 * first room is centred on the place its first jellies stand. With the grid
 * starting at the origin instead, that place would be the corner where four
 * rooms meet and the jellies a room begins with would be split between them.
 */
export function cellKeyOf(x: number, z: number, size: number = AOI_CELL_SIZE): string {
  // A viewpoint that is not a number means a client with nothing placed yet,
  // which is shown the middle of the world.
  const column = Number.isFinite(x) ? Math.floor(x / size + 0.5) : 0;
  const row = Number.isFinite(z) ? Math.floor(z / size + 0.5) : 0;

  return `${column}:${row}`;
}

export function cellOf(key: string, size: number = AOI_CELL_SIZE): AoiCell {
  const [column, row] = key.split(":").map(Number);

  if (!Number.isInteger(column) || !Number.isInteger(row)) {
    throw new Error(`Not a cell key: ${key}`);
  }

  return {
    key,
    minX: (column - 0.5) * size,
    maxX: (column + 0.5) * size,
    minZ: (row - 0.5) * size,
    maxZ: (row + 0.5) * size,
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

/**
 * Every cell a watcher in this one can see, itself included.
 *
 * Interest reaches past the cell somebody is standing in, so the ground they
 * can see is several cells of it. Anything scattered on that ground - food,
 * and whatever else is put out per region later - has to be put out for all
 * of them, or the parts nobody is standing in look swept clean.
 */
export function cellsWithinInterest(
  key: string,
  radius: number,
  size: number = AOI_CELL_SIZE,
): string[] {
  const here = cellOf(key, size);
  if (!Number.isFinite(radius) || radius < 0) return [here.key];

  const reach = Math.ceil(radius / size);
  const middleX = (here.minX + here.maxX) / 2;
  const middleZ = (here.minZ + here.maxZ) / 2;
  const seen: string[] = [];

  for (let x = -reach; x <= reach; x++) {
    for (let z = -reach; z <= reach; z++) {
      const neighbour = cellKeyOf(middleX + x * size, middleZ + z * size, size);
      if (isWithinInterest(here, ...middleOfKey(neighbour, size), radius)) seen.push(neighbour);
    }
  }

  return seen;
}

/** The middle of a cell, as the pair `isWithinInterest` takes. */
function middleOfKey(key: string, size: number): [number, number] {
  const cell = cellOf(key, size);
  return [(cell.minX + cell.maxX) / 2, (cell.minZ + cell.maxZ) / 2];
}

/**
 * Whether a viewer that has moved here is worth telling the room about.
 *
 * The room only uses a view to pick a region, so a camera drifting inside
 * one region is nothing it needs to hear: this reports a crossing into
 * another cell, and nothing else. Sending every small pan would be a message
 * every frame to say nothing has changed.
 */
export function hasLeftCell(
  reported: { x: number; z: number } | null,
  now: { x: number; z: number },
  size: number = AOI_CELL_SIZE,
): boolean {
  if (!Number.isFinite(now.x) || !Number.isFinite(now.z)) return false;
  if (!reported) return true;

  return cellKeyOf(reported.x, reported.z, size) !== cellKeyOf(now.x, now.z, size);
}
