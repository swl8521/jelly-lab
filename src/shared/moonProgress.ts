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

/** The regions that have earned their name, most worked first. */
export function earnedRegions(regions: Record<string, number>, cost = REGION_NAME_COST): [string, number][] {
  return Object.entries(regions).filter(([, count]) => count >= cost).sort((a, b) => b[1] - a[1]);
}
