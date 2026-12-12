/**
 * Which region a rock came from.
 *
 * Only ordinary rocks belong to one: an event pile stands wherever the room
 * dropped it and earns no region its name. Kept apart from `miningPlaces` so
 * that the save can count regions without pulling in three-dimensional maths.
 */
export function regionOf(id: string): string | null {
  const match = /^(\d+:\d+)\/\d+$/.exec(id);
  return match ? match[1] : null;
}
