// 공유 방 바닥의 고도 격자를 읽어 물리에 넘긴다.
// 자산이 없으면 null을 돌려주고, 방은 평평한 바닥으로 돈다.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

/** Where the height grid lives, served and unserved. */
const PLACES = ["maps/moon-height.bin", "public/maps/moon-height.bin"];

/**
 * The ground as one function, or null.
 *
 * `roundGroundFrom` comes from the world module the caller already loaded -
 * the dev server loads it through Vite, the built server from `dist-ssr` -
 * so there is only ever one copy of the height reading in a process. It
 * answers how far the surface is from the middle of the Moon along a
 * direction, which is what a round room's floor is.
 *
 * A missing or short file is not fatal. The floor goes to a smooth ball,
 * which is a worse map and a working room; the alternative is a server that
 * will not start because a 2 MB asset was not copied.
 */
export async function readMoonGround(root, roundGroundFrom) {
  for (const place of PLACES) {
    let bytes;
    try {
      bytes = await readFile(resolve(root, place));
    } catch {
      continue;
    }

    // A file read into a pooled buffer starts wherever it starts, which is
    // why the offset and the length are passed rather than the buffer alone.
    const ground = roundGroundFrom(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (ground) return ground;

    console.warn(`jelly-lab: ${place}이 고도 격자와 크기가 달라 바닥을 매끈한 공으로 둡니다.`);
  }

  return null;
}
