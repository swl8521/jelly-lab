import { readFile } from "node:fs/promises";
import { createServer } from "vite";

/**
 * What the Moon's floor costs to build, and whether there is anything on it.
 *
 * Two questions, and the second is the one that decided the scale. A map is
 * worthless if the nine rooms a player can see are empty, and at a
 * kilometre to the unit - Earth's scale - they would have been: the Moon's
 * named craters are a hundred kilometres apart. This walks every room of the
 * near side and counts what each one holds.
 *
 * The first question is new. The floor used to be two triangles with a
 * picture on it and cost nothing to rebuild; now it is a lattice lifted to
 * the height of the land, built when a player crosses into a room. That
 * build is on the frame that crosses the boundary, so it is the one thing
 * here that a player can feel.
 *
 * It loads the real modules through vite, so it measures the code that ships.
 */
const server = await createServer({ server: { middlewareMode: true }, logLevel: "error" });
const { MOON_PLACES, MOON_REACH, namesIn, radiusOf } =
  await server.ssrLoadModule("/src/world/moon.ts");
const { boxAround } = await server.ssrLoadModule("/src/world/mapClip.ts");
const { AOI_CELL_SIZE } = await server.ssrLoadModule("/src/shared/aoi.ts");
const { groundGrid } = await server.ssrLoadModule("/src/objects/MoonMap.ts");
const { groundFrom, readHeights, MOON_HEIGHT_GRID } =
  await server.ssrLoadModule("/src/world/moonHeight.ts");

const asset = await readFile(new URL("../public/maps/moon-height.bin", import.meta.url));
const heights = readHeights(asset.buffer, asset.byteOffset, asset.byteLength);
const ground = groundFrom(asset.buffer, asset.byteOffset, asset.byteLength);
if (!heights || !ground) throw new Error("public/maps/moon-height.bin이 격자와 맞지 않습니다.");

let rooms = 0;
let bare = 0;
let names = 0;
let triangles = 0;
let slowest = 0;
let low = Infinity;
let high = -Infinity;

const at = performance.now();
for (let x = -MOON_REACH; x < MOON_REACH; x += AOI_CELL_SIZE) {
  for (let z = -MOON_REACH; z < MOON_REACH; z += AOI_CELL_SIZE) {
    const box = boxAround({ x, z });
    const started = performance.now();
    const lattice = groundGrid(box, heights);
    slowest = Math.max(slowest, performance.now() - started);
    rooms++;
    if (!lattice) bare++;
    else {
      triangles += lattice.indices.length / 3;
      for (let i = 1; i < lattice.positions.length; i += 3) {
        if (lattice.positions[i] < low) low = lattice.positions[i];
        if (lattice.positions[i] > high) high = lattice.positions[i];
      }
    }
    names += namesIn(box).length;
  }
}
const took = performance.now() - at;

console.log(`rooms: ${rooms} rebuilt in ${took.toFixed(0)} ms`
  + `, ${(took / rooms).toFixed(2)} ms each, ${slowest.toFixed(2)} ms at worst`);
console.log(`floor: ${(triangles / Math.max(1, rooms - bare)).toFixed(0)} triangles a room`
  + `, over a grid of ${MOON_HEIGHT_GRID.width} x ${MOON_HEIGHT_GRID.height}`);
console.log(`height: ${low.toFixed(2)} to ${high.toFixed(2)} units drawn`);
console.log(`bare: ${bare} rooms past the near side (${((bare / rooms) * 100).toFixed(1)}%)`);
console.log(`names: ${(names / rooms).toFixed(1)} a room on average`);
console.log("widest: " + [...MOON_PLACES].sort((a, b) => b.wide - a.wide).slice(0, 5)
  .map((one) => `${one.name} ${one.wide}km = ${(radiusOf(one) * 2).toFixed(0)} units`).join(", "));

await server.close();
