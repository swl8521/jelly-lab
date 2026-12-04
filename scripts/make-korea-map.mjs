/**
 * Rebuilds the map under the shared world's floor:
 * `src/world/koreaCoast.ts`, `src/world/koreaPlaces.ts`, `src/world/koreaRoads.ts`.
 *
 * Two sources, because they are good at different things.
 *
 * **OpenStreetMap**, through the Overpass API, for roads and place names.
 * It has 1,550 named places in South Korea and a road network; Natural
 * Earth has 38 places and, for Korea, no roads at all. OSM is ODbL, which
 * asks for a credit wherever the map is shown - see `MAP_CREDIT` below, and
 * the credit the viewer puts on screen.
 *
 * **Natural Earth 1:10m**, public domain, for the coastline. OSM's coast is
 * thousands of separate ways that have to be chained into rings before
 * anything can be filled with them, and at half a kilometre - finer than a
 * jelly is wide here - the two are the same drawing. Kept as its own file,
 * so the two databases stay side by side rather than mixed into one.
 *
 * Usage: node scripts/make-korea-map.mjs [cache folder]
 *
 * With a folder it reads whatever is already downloaded there and saves
 * what it fetches, which is the polite way to run it twice: Overpass is a
 * volunteer-run service and the road query alone is 90 MB.
 */
import { writeFile, readFile, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** What the licence asks for. `src/world/korea.ts` shows it on screen. */
const MAP_CREDIT = "© OpenStreetMap contributors, Natural Earth";

const NATURAL_EARTH = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector"
  + "/master/geojson/";
const OVERPASS = "https://overpass-api.de/api/interpreter";

/** Where nothing is: the origin of the world. */
const ORIGIN = { lat: 37.5547, lon: 126.9707 };
/** Metres in one world unit, so a jelly a unit wide is a kilometre wide. */
const METRES_PER_UNIT = 1000;
/** How far apart two points have to be to be worth keeping, in units. */
const TOLERANCE = 0.5;
/** How wide a ring has to be to be worth drawing, in units. */
const SMALLEST_ISLAND = 2;
/** How long a road has to be to be worth drawing, in units. */
const SHORTEST_ROAD = 1;

/**
 * Which roads to draw.
 *
 * Motorways and trunk roads: roads for cars, which is all that was asked
 * for, and the lines that say which way the country runs. Nothing a person
 * walks or cycles on is in the query at all. Adding the primary roads
 * underneath costs another 130KB and draws a mesh rather than a map.
 */
const ROAD_KINDS = ["motorway", "trunk"];

const DEGREE_NORTH = 110_574;
const DEGREE_EAST = 111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const round = (value) => Math.round(value * 100) / 100;

/** Where a place on the globe is on the floor, in world units. */
function place(lon, lat) {
  return [
    ((lon - ORIGIN.lon) * DEGREE_EAST) / METRES_PER_UNIT,
    // South is +z, as it is on a map held the usual way up.
    ((ORIGIN.lat - lat) * DEGREE_NORTH) / METRES_PER_UNIT,
  ];
}

/** Douglas-Peucker: the points a line cannot do without. */
function simplify(points, tolerance) {
  if (points.length < 3) return points;

  const [first] = points;
  const last = points[points.length - 1];
  let worst = 0;
  let at = 0;

  for (let i = 1; i < points.length - 1; i++) {
    const away = awayFromLine(points[i], first, last);
    if (away > worst) {
      worst = away;
      at = i;
    }
  }

  if (worst <= tolerance) return [first, last];

  return [
    ...simplify(points.slice(0, at + 1), tolerance).slice(0, -1),
    ...simplify(points.slice(at), tolerance),
  ];
}

function awayFromLine([x, z], [ax, az], [bx, bz]) {
  const dx = bx - ax;
  const dz = bz - az;
  const length = Math.hypot(dx, dz);
  if (length < 1e-9) return Math.hypot(x - ax, z - az);

  return Math.abs((x - ax) * dz - (z - az) * dx) / length;
}

/** How long a run of points is, end to end along itself. */
function lengthOf(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }

  return total;
}

const folder = process.argv[2] ?? await mkdtemp(join(tmpdir(), "korea-"));
await mkdir(folder, { recursive: true });

/** Reads a cached answer, or asks for it and caches it. */
async function cached(name, ask) {
  const file = join(folder, name);

  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    const body = await ask();
    await writeFile(file, body);

    return JSON.parse(body);
  }
}

const naturalEarth = (layer) => cached(`${layer}.geojson`, async () => {
  const answer = await fetch(`${NATURAL_EARTH}${layer}.geojson`);
  if (!answer.ok) throw new Error(`Natural Earth said ${answer.status} for ${layer}`);

  return Buffer.from(await answer.arrayBuffer());
});

const overpass = (name, query) => cached(`osm-${name}.json`, async () => {
  console.log(`asking Overpass for ${name} (this takes a minute)`);
  const answer = await fetch(OVERPASS, {
    method: "POST",
    // A plain client name. Overpass asks who is calling, not who for.
    headers: { "user-agent": "jelly-lab-map-builder/1.0" },
    body: new URLSearchParams({ data: query }),
  });
  if (!answer.ok) throw new Error(`Overpass said ${answer.status} for ${name}`);

  return Buffer.from(await answer.arrayBuffer());
});

// ---- the coast, from Natural Earth ----------------------------------------

const world = await naturalEarth("ne_10m_admin_0_countries");
const korea = world.features.find((one) => one.properties.ADM0_A3 === "KOR");
if (!korea) throw new Error("No South Korea in this file");

const parts = korea.geometry.type === "Polygon"
  ? [korea.geometry.coordinates]
  : korea.geometry.coordinates;

const rings = [];
for (const part of parts) {
  // The first ring of a part is its outside; holes are lakes, and a lake
  // drawn as a coastline is a coastline.
  const points = part[0].map(([lon, lat]) => place(lon, lat));
  const xs = points.map(([x]) => x);
  const zs = points.map(([, z]) => z);
  const across = Math.max(
    Math.max(...xs) - Math.min(...xs),
    Math.max(...zs) - Math.min(...zs),
  );
  if (across < SMALLEST_ISLAND) continue;

  rings.push(simplify(points, TOLERANCE).map(([x, z]) => [round(x), round(z)]));
}

rings.sort((a, b) => b.length - a.length);

const coastPoints = rings.reduce((all, ring) => all + ring.length, 0);
const reach = Math.max(...rings.flat().flat().map(Math.abs));

await write("koreaCoast.ts", `/**
 * The coast of South Korea, as the floor of the shared world.
 *
 * Generated by \`node scripts/make-korea-map.mjs\` from Natural Earth 1:10m
 * admin-0 countries, which is public domain. Rings are closed, in world
 * units, with the origin at Seoul Station and south as +z. Points are
 * simplified to ${TOLERANCE} units and islands under ${SMALLEST_ISLAND} units across are left out -
 * at this scale they are smaller than the jellies standing on them.
 *
 * ${rings.length} rings, ${coastPoints} points, reaching ${round(reach)} units from the origin.
 * Do not edit by hand: run the script again.
 */

/** Rings as flat pairs: x, z, x, z. The mainland is first. */
export const KOREA_COAST: readonly (readonly number[])[] = [
${rings.map((ring) => `  [${ring.flat().join(", ")}],`).join("\n")}
];
`);

// ---- places and roads, from OpenStreetMap ---------------------------------

const places = await overpass("places", `[out:json][timeout:300];
area["ISO3166-1"="KR"][admin_level=2]->.kr;
node["place"~"^(city|town|suburb)$"](area.kr);
out body;`);

/** How much a place wants to be drawn when there is not room for every name. */
const RANKS = { city: 3, town: 2, suburb: 1 };

const named = [];
const seen = new Set();

for (const one of places.elements) {
  const name = one.tags["name:ko"] ?? one.tags.name;
  if (!name) continue;
  if (!Number.isFinite(one.lat) || !Number.isFinite(one.lon)) continue;

  const [x, z] = place(one.lon, one.lat);
  // Two places of the same name in different counties are two places, and
  // dropping one of them loses a real name off the map. Only the same name
  // in the same spot is a duplicate.
  const where = `${name}@${Math.round(x)},${Math.round(z)}`;
  if (seen.has(where)) continue;
  seen.add(where);

  named.push({ name, x: round(x), z: round(z), rank: RANKS[one.tags.place] ?? 1 });
}

named.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));

await write("koreaPlaces.ts", `/**
 * Places in South Korea, to name the floor of the shared world.
 *
 * Generated by \`node scripts/make-korea-map.mjs\` from OpenStreetMap, which
 * is ODbL: wherever this is drawn, "${MAP_CREDIT}"
 * has to be shown with it. In world units, origin at Seoul Station, south is
 * +z. \`rank\` is 3 for a city, 2 for a town, 1 for a suburb, so a drawer
 * with no room for every name can take the larger places.
 *
 * ${named.length} places. Do not edit by hand: run the script again.
 */

export interface KoreaPlace {
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly rank: number;
}

export const KOREA_PLACES: readonly KoreaPlace[] = [
${named.map((one) => `  { name: ${JSON.stringify(one.name)}, x: ${one.x}, z: ${one.z}, rank: ${one.rank} },`).join("\n")}
];
`);

const roads = await overpass("roads", `[out:json][timeout:600];
area["ISO3166-1"="KR"][admin_level=2]->.kr;
way["highway"~"^(${ROAD_KINDS.join("|")})$"](area.kr);
out geom;`);

const drawn = [];
for (const one of roads.elements) {
  // Checked here and not only in the query: a cached answer was asked for
  // by some earlier run, and may hold roads this one does not want.
  if (!ROAD_KINDS.includes(one.tags?.highway)) continue;

  const points = (one.geometry ?? []).map((at) => place(at.lon, at.lat));
  if (points.length < 2) continue;
  // A road shorter than a kilometre is a slip road or a roundabout, and at
  // this scale it is a smudge.
  if (lengthOf(points) < SHORTEST_ROAD) continue;

  drawn.push(simplify(points, TOLERANCE).map(([x, z]) => [round(x), round(z)]));
}

drawn.sort((a, b) => lengthOf(b) - lengthOf(a));
const roadPoints = drawn.reduce((all, road) => all + road.length, 0);

await write("koreaRoads.ts", `/**
 * The main roads of South Korea, drawn on the floor of the shared world.
 *
 * Generated by \`node scripts/make-korea-map.mjs\` from OpenStreetMap, which
 * is ODbL: wherever this is drawn, "${MAP_CREDIT}"
 * has to be shown with it. In world units, origin at Seoul Station, south is
 * +z.
 *
 * ${ROAD_KINDS.join(" and ")} roads only, simplified to ${TOLERANCE} units, with anything
 * under ${SHORTEST_ROAD} unit long left out: a slip road at this scale is a smudge.
 *
 * ${drawn.length} roads, ${roadPoints} points. Do not edit by hand: run the script again.
 */

/** Roads as flat pairs: x, z, x, z. The longest is first. */
export const KOREA_ROADS: readonly (readonly number[])[] = [
${drawn.map((road) => `  [${road.flat().join(", ")}],`).join("\n")}
];
`);

async function write(name, body) {
  await writeFile(new URL(`../src/world/${name}`, import.meta.url), body);
}

console.log(`coast: ${rings.length} rings, ${coastPoints} points, reach ${round(reach)} units`);
console.log(`places: ${named.length}`);
console.log(`roads: ${drawn.length}, ${roadPoints} points`);
