/** How high the ground is at a point, in world units, or null for a flat floor. */
export function readMoonGround(
  root: string,
  groundFrom: (
    buffer: ArrayBuffer,
    byteOffset?: number,
    byteLength?: number,
  ) => ((x: number, z: number) => number) | null,
): Promise<((x: number, z: number) => number) | null>;
