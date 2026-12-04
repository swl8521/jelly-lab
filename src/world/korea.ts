import { KOREA_COAST } from "./koreaCoast";

/**
 * Where the shared world is, on the real Earth.
 *
 * A room is a square of floor with nothing to say where it is. People walk
 * out of one room into another they have never seen, and every one of them
 * looks the same: the place names in the room codes are the only thing that
 * tells a player they have gone anywhere. A map under their feet makes the
 * world a place rather than a grid.
 *
 * One world unit is a kilometre, which is the scale the jellies set: a jelly
 * is a unit wide and stands in for a person, so a person is a kilometre and
 * the country is the size a country is at 1:1000. South Korea comes to about
 * 660 units across - some forty rooms - which is a world worth walking
 * through and still inside what the coordinates allow.
 *
 * The origin is Seoul Station, so the room everyone starts in is the middle
 * of Seoul.
 */

/**
 * Who the map belongs to, shown on screen wherever it is drawn.
 *
 * OpenStreetMap is ODbL, which asks for this; Natural Earth is public
 * domain and asks for nothing, and is named anyway because a map should say
 * where it came from. See `scripts/make-korea-map.mjs`.
 */
export const MAP_CREDIT = "지도 © OpenStreetMap 기여자, Natural Earth · 고도 SRTM / Open Topo Data";

/** Where nothing is: the origin of the world, in degrees. */
export const ORIGIN = { lat: 37.5547, lon: 126.9707 };

/** Metres in one world unit. */
export const METRES_PER_UNIT = 1000;

const DEGREE_NORTH = 110_574;
const DEGREE_EAST = 111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

/**
 * Where a place on Earth is on the floor.
 *
 * Flat, not a projection with a name: over a country six hundred kilometres
 * across, a degree of longitude taken at the origin's latitude is wrong by
 * about half a percent at the far end, which is three kilometres - three
 * jelly widths on a coastline simplified to five hundred metres. A proper
 * projection would be more arithmetic for less than the data's own error.
 */
export function placeOf(lat: number, lon: number): { x: number; z: number } {
  return {
    x: ((lon - ORIGIN.lon) * DEGREE_EAST) / METRES_PER_UNIT,
    // South is +z, as it is on a map held the usual way up.
    z: ((ORIGIN.lat - lat) * DEGREE_NORTH) / METRES_PER_UNIT,
  };
}

/** How far the country reaches from the origin, in units. */
export const KOREA_REACH = KOREA_COAST.reduce((reach, ring) => {
  let worst = reach;
  for (const value of ring) worst = Math.max(worst, Math.abs(value));

  return worst;
}, 0);

/**
 * Whether a point is on land.
 *
 * Counts how many times a ray east of the point crosses the coast: an odd
 * number means inside. Islands are separate rings rather than holes in the
 * mainland, so a point inside two rings at once does not happen and the
 * even-odd rule is safe here.
 */
export function isOnLand(x: number, z: number): boolean {
  let inside = false;

  for (const ring of KOREA_COAST) {
    const points = ring.length / 2;

    for (let i = 0, j = points - 1; i < points; j = i++) {
      const zi = ring[i * 2 + 1];
      const zj = ring[j * 2 + 1];
      if ((zi > z) === (zj > z)) continue;

      const xi = ring[i * 2];
      const xj = ring[j * 2];
      if (x < xi + ((z - zi) * (xj - xi)) / (zj - zi)) inside = !inside;
    }
  }

  return inside;
}

export { KOREA_COAST };
