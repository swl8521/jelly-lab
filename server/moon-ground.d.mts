/**
 * The ground of a round room, or null for a smooth ball.
 *
 * Three coordinates in, one out: how far the surface is from the middle of
 * the Moon along that direction. **Not** the flat floor's `(x, z) -> height`,
 * which is a different question with a different answer - and which this file
 * used to declare. That is not a small thing: `vite.config.ts` was handing
 * over the flat builder, every type checked, and the room floored itself near
 * the Moon's centre and swallowed the jellies. Declaring the real shape is
 * what makes the compiler catch it.
 */
export function readMoonGround(
  root: string,
  roundGroundFrom: (
    buffer: ArrayBuffer,
    byteOffset?: number,
    byteLength?: number,
  ) => ((x: number, y: number, z: number) => number) | null,
): Promise<((x: number, y: number, z: number) => number) | null>;
