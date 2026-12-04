// 공유 방 바닥의 고도 격자를 읽어 물리에 넘긴다.
// 자산이 없으면 null을 돌려주고, 방은 평평한 바닥으로 돈다.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

/** Where the height grid lives, served and unserved. */
const PLACES = ["maps/moon-height.bin", "public/maps/moon-height.bin"];

/**
 * The ground as one function, or null.
 *
 * `groundFrom` comes from the world module the caller already loaded - the
 * dev server loads it through Vite, the built server from `dist-ssr` - so
 * there is only ever one copy of the height reading in a process.
 *
 * A missing or short file is not fatal. The floor goes flat, which is a
 * worse map and a working room; the alternative is a server that will not
 * start because a 2 MB asset was not copied.
 */
export async function readMoonGround(root, groundFrom) {
  for (const place of PLACES) {
    let bytes;
    try {
      bytes = await readFile(resolve(root, place));
    } catch {
      continue;
    }

    // A file read into a pooled buffer starts wherever it starts, which is
    // why the offset and the length are passed rather than the buffer alone.
    const ground = groundFrom(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (ground) return ground;

    console.warn(`jelly-lab: ${place}이 고도 격자와 크기가 달라 바닥을 평평하게 둡니다.`);
  }

  return null;
}
