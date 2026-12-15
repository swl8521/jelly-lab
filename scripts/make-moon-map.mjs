/**
 * Rebuilds the map under the shared world's floor when the floor is the Moon:
 * `src/world/moonPlaces.ts`, `src/world/moonHeightGrid.ts` and
 * `public/maps/moon-height.bin`.
 *
 * Two sources, both public domain, both free of the obligations the Earth
 * map carries.
 *
 * **The USGS Gazetteer of Planetary Nomenclature** for what things are
 * called and how wide they are. It gives a centre and a diameter and no
 * outline, which turns out to be all a crater needs: a crater is a circle,
 * so the rim can be drawn from the two numbers. On Earth the line layer was
 * roads; here it is rims.
 *
 * **LOLA**, the laser altimeter on Lunar Reconnaissance Orbiter, through the
 * PDS archive, for the height of the ground. One 31.6 MB file, downloaded
 * once. This is the whole reason the Moon is cheaper than another country:
 * Earth's heights came a hundred points at a time from a service that
 * allows a thousand calls a day, which put Japan five days away and China
 * sixteen. There is no rate limit on a file.
 *
 * Usage: node scripts/make-moon-map.mjs [cache folder]
 */
import { writeFile, readFile, mkdir, mkdtemp } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** What the sources ask for. Nothing, legally; named because a map should say. */
const MAP_CREDIT = "달 지도 © USGS 행성 지명 · 고도 LOLA / NASA PDS";

const GAZETTEER = "https://planetarynames.wr.usgs.gov/SearchResults?Target=16_Moon";
const LOLA = "https://pds-geosciences.wustl.edu/lro/lro-l-lola-3-rdr-v1"
  + "/lrolol_1xxx/data/lola_gdr/cylindrical/img/ldem_16.img";
/** ldem_16: sixteen pixels to the degree, signed 16-bit, half a metre a step. */
const LOLA_WIDTH = 5760;
const LOLA_HEIGHT = 2880;
const LOLA_SCALE = 0.5;

/** The Moon's mean radius, in kilometres. */
const RADIUS = 1737.4;
/** Kilometres in a degree, the same in both directions on a sphere. */
const KM_PER_DEGREE = (Math.PI * RADIUS) / 180;

/**
 * Metres in one world unit: ten kilometres, where Earth's map used one.
 *
 * Measured, not chosen for roundness. At a kilometre to the unit the nine
 * rooms a player can see are 48 km across, and the Moon's named craters are
 * a hundred kilometres apart - the view would hold a quarter of one crater,
 * which is to say nothing at all. At ten kilometres those same nine rooms
 * are 480 km and hold about two dozen named craters and a piece of a mare,
 * Copernicus is ten jelly widths across, and the whole Moon comes to 546
 * units east and west - well inside what the coordinates allow, where
 * Earth's map needed the limit raised.
 */
const METRES_PER_UNIT = 10_000;

/**
 * The whole Moon, longitude -180 to 180 and latitude -90 to 90.
 *
 * It was the near side alone for a while, on the grounds that the far side
 * is a map of a place nobody has ever looked at and that the world would
 * have to grow to hold it. The second half of that was a unit mistake: the
 * whole Moon is 5,458 km of longitude each way, which at ten kilometres to
 * the unit is **546 units**, not 5,458 - well inside the 2,000 the
 * coordinates allow. It costs twice the grid and nothing else.
 *
 * East and west meet at 180 and the floor does not: the two edges of this
 * map are the same meridian drawn twice, and a player walking west off one
 * does not arrive at the other. Wrapping is a change to how the world is
 * cut into rooms, not to this file.
 */
const MAP_LONGITUDE = 180;
/** Pole to pole. The floor stops there; there is no further north. */
const MAP_LATITUDE = 90;
/** How wide a feature has to be to be drawn or named, in kilometres. */
const SMALLEST_FEATURE = 20;
/**
 * Half a unit - five kilometres - to a cell of the height map.
 *
 * The ground is a mesh raised off this, and the physics floor samples the
 * same numbers, so the question is how finely the floor has to vary under a
 * jelly rather than how sharp a picture looks. A jelly is one unit wide, so
 * this is two samples across it; the mesh is cut finer than the grid and
 * reads between the samples, which is smooth whatever the grid is.
 *
 * It was a shade texture before - one byte a cell, slope baked in - and at
 * five kilometres a cell came to twenty screen pixels at the zoom a player
 * looks from, which is what made the craters look like blocks. Geometry has
 * no such limit: it is as smooth as the screen.
 */
const RELIEF_STEP = 0.5;

const round = (value) => Math.round(value * 100) / 100;

/** The lowest and highest of a million numbers. Spreading them costs a stack. */
function spanOf(values) {
  let low = Infinity;
  let high = -Infinity;
  for (const value of values) {
    if (value < low) low = value;
    if (value > high) high = value;
  }

  return [low, high];
}

/** Where a place on the Moon is on the floor, in world units. */
function place(lat, lon) {
  return {
    x: (lon * KM_PER_DEGREE * 1000) / METRES_PER_UNIT,
    // South is +z, as it is on a map held the usual way up.
    z: (-lat * KM_PER_DEGREE * 1000) / METRES_PER_UNIT,
  };
}

const folder = process.argv[2] ?? await mkdtemp(join(tmpdir(), "moon-"));
await mkdir(folder, { recursive: true });

/** Reads a cached answer, or asks for it and caches it. */
async function cached(name, ask) {
  const file = join(folder, name);

  try {
    return await readFile(file);
  } catch {
    const body = await ask();
    await writeFile(file, body);

    return body;
  }
}

const fetched = (url) => async () => {
  console.log(`fetching ${url}`);
  const answer = await fetch(url, {
    // A plain client name. These archives ask who is calling, not who for.
    headers: { "user-agent": "jelly-lab-map-builder/1.0" },
  });
  if (!answer.ok) throw new Error(`${url} said ${answer.status}`);

  return Buffer.from(await answer.arrayBuffer());
};

// ---- what things are called, from the USGS gazetteer -----------------------

const page = (await cached("moon-gazetteer.html", fetched(GAZETTEER))).toString("utf8");

/**
 * A cell's text, as a person reads it.
 *
 * The gazetteer writes an apostrophe as `&#39;`, and sixty-two of the Moon's
 * names have one - `van&#39;t Hoff`, `d&#39;Alembert`. Left as it came, the
 * code was drawn on the ground letter by letter (2026-12-15 사용자 발견).
 */
function plain(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    // Last, or an `&amp;#39;` would be turned twice.
    .replace(/&amp;/g, "&");
}

/** The gazetteer answers in a web page; this is its table, one row a feature. */
function rowsOf(html) {
  return [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)]
    .map((row) => [...row[1].matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/gs)]
      .map((cell) => plain(cell[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()))
    .filter((cells) => cells.length >= 23 && /^\d+$/.test(cells[0]));
}

/** Which features are round enough to draw a rim from a diameter alone. */
export const ROUND = /^(Crater|Satellite Feature|Astronaut|Mare|Oceanus|Sinus|Lacus|Palus)/i;

/**
 * How much a feature wants to be named when there is not room for every name.
 *
 * A mare over a crater, and a wide crater over a narrow one: the names that
 * tell a player where they are come first.
 *
 * A satellite feature comes last whatever its size. It is a lettered crater
 * beside a named one - Copernicus A - and there are 1,094 of them on the
 * near side against 618 craters with names of their own. Ranked by width
 * they would crowd out the names a player steers by, and "Copernicus A"
 * tells you nothing that "Copernicus" has not already told you.
 */
function rankOf(kind, wide) {
  if (/^Satellite Feature/i.test(kind)) return 0;
  if (/^(Mare|Oceanus|Sinus|Lacus|Palus)/i.test(kind)) return 4;
  if (wide >= 100) return 3;
  if (wide >= 40) return 2;

  return 1;
}

const named = [];

for (const cells of rowsOf(page)) {
  const [, name, , , diameter, lat, lon, , , , , , , , kind] = cells;
  const wide = Number(diameter);
  const atLat = Number(lat);
  const atLon = Number(lon);
  if (![wide, atLat, atLon].every(Number.isFinite)) continue;
  if (Math.abs(atLon) > MAP_LONGITUDE || Math.abs(atLat) > MAP_LATITUDE) continue;
  if (wide < SMALLEST_FEATURE) continue;

  const { x, z } = place(atLat, atLon);
  named.push({
    name, x: round(x), z: round(z), wide: round(wide), rank: rankOf(kind, wide),
    // Only the round things get a rim. A rille, a ridge or a scarp has a
    // diameter in the gazetteer too, and a circle drawn round one would be
    // a lie; it keeps its name and loses its outline.
    round: ROUND.test(kind),
  });
}

named.sort((a, b) => b.wide - a.wide || a.name.localeCompare(b.name));

const rounded = named.filter((one) => one.round).length;
const reach = Math.max(...named.flatMap((one) => [Math.abs(one.x), Math.abs(one.z)]));

await write("moonPlaces.ts", `/**
 * Named features of the Moon, to name the floor.
 *
 * Generated by \`node scripts/make-moon-map.mjs\` from the USGS Gazetteer of
 * Planetary Nomenclature, which is public domain. In world units, one unit
 * to ten kilometres, origin at latitude and longitude zero - the middle of
 * the side that faces Earth, in Sinus Medii - and south is +z. \`wide\` is
 * the diameter in kilometres, as the gazetteer gives it. \`rank\` is 4 for a
 * mare, 3 for a crater a hundred kilometres across or more, 2 for forty,
 * 1 for the rest, and 0 for a lettered satellite crater - there are more of
 * those than of every named crater put together, and they would crowd out
 * the names a player steers by.
 *
 * \`round\` marks what a rim can be drawn round from the diameter alone:
 * craters and maria. The rings are not in this file. A circle is two
 * numbers and a formula, and ${rounded} of them traced out came to half a
 * megabyte of points a browser can work out for itself - see
 * \`craterRingsIn\` in \`src/world/moon.ts\`.
 *
 * Nothing narrower than ${SMALLEST_FEATURE} km. The whole sphere, unrolled.
 * ${named.length} features, ${rounded} of them round, reaching ${round(reach)} units from the origin.
 * Do not edit by hand: run the script again.
 */

export interface MoonPlace {
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly wide: number;
  readonly rank: number;
  readonly round: boolean;
}

export const MOON_PLACES: readonly MoonPlace[] = [
${named.map((one) => `  { name: ${JSON.stringify(one.name)}, x: ${one.x}, z: ${one.z}, wide: ${one.wide}, rank: ${one.rank}, round: ${one.round} },`).join("\n")}
];
`);


// ---- how high the ground is, from LOLA ------------------------------------

const heights = await cached("ldem_16.img", fetched(LOLA));
if (heights.length !== LOLA_WIDTH * LOLA_HEIGHT * 2) {
  throw new Error(`LOLA file is ${heights.length} bytes, expected ${LOLA_WIDTH * LOLA_HEIGHT * 2}`);
}

// Twice as wide as it is tall, because the Moon is: longitude runs twice as
// far as latitude, and this floor is the sphere unrolled.
const east = Math.round((MAP_LONGITUDE * KM_PER_DEGREE * 1000) / METRES_PER_UNIT);
const north = Math.round((MAP_LATITUDE * KM_PER_DEGREE * 1000) / METRES_PER_UNIT);
const grid = {
  minX: -east, minZ: -north, step: RELIEF_STEP,
  width: Math.round((east * 2) / RELIEF_STEP),
  height: Math.round((north * 2) / RELIEF_STEP),
};

const sampled = new Float32Array(grid.width * grid.height);
for (let z = 0; z < grid.height; z++) {
  for (let x = 0; x < grid.width; x++) {
    const atX = grid.minX + x * grid.step;
    const atZ = grid.minZ + z * grid.step;
    const lon = (atX * METRES_PER_UNIT) / 1000 / KM_PER_DEGREE;
    const lat = -(atZ * METRES_PER_UNIT) / 1000 / KM_PER_DEGREE;
    const column = Math.min(LOLA_WIDTH - 1, Math.max(0,
      Math.round(((lon + 180) / 360) * LOLA_WIDTH)));
    const row = Math.min(LOLA_HEIGHT - 1, Math.max(0,
      Math.round(((90 - lat) / 180) * LOLA_HEIGHT)));
    sampled[z * grid.width + x] = heights.readInt16LE((row * LOLA_WIDTH + column) * 2) * LOLA_SCALE;
  }
}

/**
 * The height of the ground, in metres, as the floor and the physics both read it.
 *
 * Raw metres rather than anything prepared. The vertical exaggeration lives
 * in `src/world/moonHeight.ts` and is one constant that can be turned
 * without regenerating two megabytes; the floor the jellies stand on and the
 * mesh they see are the same numbers through the same function, which is
 * what makes a crater something a jelly can roll into rather than a picture
 * of one.
 *
 * `int16` holds it with room to spare: the Moon runs from about -9,100 m
 * to +10,800 m.
 */
const metres = new Int16Array(sampled.length);
for (let i = 0; i < sampled.length; i++) metres[i] = Math.round(sampled[i]);

const bytes = Buffer.from(metres.buffer, metres.byteOffset, metres.byteLength);
const revision = createHash("sha256").update(bytes).digest("hex").slice(0, 12);

/**
 * The band of height the ground's own colour is spread across.
 *
 * Dark maria against bright highlands is the face everybody knows, and it is
 * albedo, which no altimeter measures - but it comes with the height almost
 * for free, because the maria *are* the low ground: basalt that flooded the
 * basins, two to four kilometres below the highlands around them, and
 * nowhere else on the near side is both that low and that flat.
 *
 * Percentiles, not the lowest and highest point. Those two are a crater
 * floor and a mountain top 19 km apart, and dividing by that pushed the
 * ordinary ground into a fifth of the range: the maria came out barely
 * darker than the highlands, which is the one thing this is for.
 */
const band = { low: percentile(sampled, 0.02), high: percentile(sampled, 0.98) };

/** The value a fraction of the way up a million numbers, sorted. */
function percentile(values, at) {
  const sorted = Float32Array.from(values).sort();

  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * at))];
}

await mkdir(new URL("../public/maps/", import.meta.url), { recursive: true });
await writeFile(new URL("../public/maps/moon-height.bin", import.meta.url), bytes);

await write("moonHeightGrid.ts", `/**
 * Generated by \`node scripts/make-moon-map.mjs\` from LOLA ldem_16 (sixteen
 * pixels to the degree) through the NASA PDS archive, which is public
 * domain. Sampled at ${RELIEF_STEP} units - ${(RELIEF_STEP * METRES_PER_UNIT) / 1000} km - over the whole Moon.
 *
 * The asset is signed 16-bit height in metres, little endian, row by row
 * from the north: ${grid.width} x ${grid.height} = ${bytes.length} bytes. \`band\` is the
 * 2nd and 98th percentile of it, which is what the ground's own colour is
 * spread across - see \`moonShade\` notes in the script.
 */
export const MOON_HEIGHT_GRID = ${JSON.stringify(grid)} as const;
export const MOON_HEIGHT_BAND = ${JSON.stringify({
  low: Math.round(band.low), high: Math.round(band.high),
})} as const;
export const MOON_HEIGHT_URL = "/maps/moon-height.bin?v=${revision}";
`);

async function write(name, body) {
  await writeFile(new URL(`../src/world/${name}`, import.meta.url), body);
}

console.log(`credit: ${MAP_CREDIT}`);
console.log(`places: ${named.length}, reaching ${round(reach)} units`);
console.log(`round: ${rounded}`);
console.log(`height: ${grid.width} x ${grid.height} = ${(bytes.length / 1048576).toFixed(2)} MB`
  + `, ${spanOf(sampled).map(Math.round).join(" to ")} m`
  + `, colour band ${Math.round(band.low)} to ${Math.round(band.high)} m`);
