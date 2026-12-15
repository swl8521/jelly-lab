import { spherePartition } from "./partition";
import { REGION_NAME_COST } from "./miningPlaces";

/**
 * The Moon coloured by how much of it has been worked.
 *
 * The map is the same ball the player stands on, so it is drawn from the same
 * height grid and the same shell mesh; what the map adds is the warmth of a
 * region that has given rocks. A region that has given enough to earn its name
 * is fully lit, and one that has never been touched is the grey of the relief.
 */
export interface ShellVertices {
  readonly positions: Float32Array;
  readonly colours: Float32Array;
}

/** How far along a region is, from nothing to its name earned. */
export function regionProgress(count: number | undefined, cost = REGION_NAME_COST): number {
  if (!count || count <= 0) return 0;
  return Math.min(1, count / cost);
}

/**
 * Relief grey warmed by progress, one colour per vertex.
 *
 * Multiplied into the grey rather than laid over it, so the craters still read
 * through the colour: worked ground glows, it does not become a flat patch.
 */
export function paintProgress(
  shell: ShellVertices,
  regions: Record<string, number>,
  cost = REGION_NAME_COST,
): Float32Array {
  const partition = spherePartition();
  const painted = new Float32Array(shell.colours.length);
  const counts = new Map(Object.entries(regions));
  for (let at = 0; at < painted.length; at += 3) {
    const x = shell.positions[at], y = shell.positions[at + 1], z = shell.positions[at + 2];
    const length = Math.hypot(x, y, z) || 1;
    const grey = shell.colours[at];
    const done = regionProgress(counts.get(partition.keyOf({ x: x / length, y: y / length, z: z / length })), cost);
    painted[at] = grey * (1 + 1.1 * done);
    painted[at + 1] = grey * (1 + 0.5 * done);
    painted[at + 2] = grey * (1 - 0.25 * done);
  }
  return painted;
}

/**
 * The regions whose names are open, most worked first.
 *
 * Opening a name is standing there now (`REGION_NAME_MS`), so the list is
 * the save's own; the count beside each is still what that ground has given,
 * which is why a region can be open with nothing mined in it.
 */
export function earnedRegions(named: readonly string[], regions: Record<string, number>): [string, number][] {
  return named.map((key): [string, number] => [key, regions[key] ?? 0]).sort((a, b) => b[1] - a[1]);
}
