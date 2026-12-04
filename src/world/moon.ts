import { boxHolds, type MapBox } from "./mapClip";
import { MOON_PLACES, type MoonPlace } from "./moonPlaces";

/**
 * Where the shared world is, when the floor is the Moon.
 *
 * A room is a square of floor with nothing to say where it is. People walk
 * out of one into another they have never seen, and every one of them looks
 * the same: the code on the floor is the only thing telling a player they
 * have gone anywhere. A map under their feet makes the world a place rather
 * than a grid.
 *
 * Two layers: ground to stand on, with its height shaded into it, and the
 * names of what is on it. There were crater rims drawn as circles for a
 * while - the gazetteer gives a centre and a diameter, which is all a circle
 * is - and on screen a ring over shaded ground read as a mark on the Moon
 * rather than a hollow in it.
 *
 * This floor was South Korea at a kilometre to the unit, from OpenStreetMap
 * and Natural Earth, which is in `git log` if it is ever wanted back. What
 * it ran into was not the amount of data but the way of getting it: Earth's
 * heights came a hundred points at a time from a service allowing a
 * thousand calls a day, which put the next country five days out. The
 * Moon's are one file.
 *
 * Two things here are not what Earth's map does, and both were measured
 * rather than chosen.
 *
 * **The scale is ten kilometres to the unit, not one.** At Earth's scale the
 * nine rooms a player sees are 48 km across and the Moon's named craters are
 * a hundred kilometres apart, so the view would hold a quarter of one rim -
 * nothing. At ten kilometres those nine rooms are 480 km and hold about two
 * dozen named craters and a piece of a mare. Copernicus comes to ten jelly
 * widths, Mare Imbrium to seven rooms.
 *
 * **The whole sphere, unrolled.** It was the near side alone for a while,
 * and the reason given for stopping there was arithmetic that was wrong by
 * a factor of ten: the whole Moon is 5,458 *kilometres* of longitude either
 * way, which at ten kilometres to the unit is 546 units, not 5,458. The
 * coordinates stop at 2,000. It fits, and it costs twice the height grid
 * and nothing else.
 *
 * So the floor is 1,092 units across and 546 deep, and it is a rectangle
 * rather than a square because longitude runs twice as far as latitude.
 *
 * **The two edges are the same meridian.** East and west meet at 180
 * degrees, and this floor does not: a player walking west off one edge does
 * not come out at the other, they walk onto empty space and then into the
 * wall the world grows. Joining them is a change to how the world is cut
 * into rooms - every cell key, every interest test, every wall - not to the
 * map. The poles are edges for real: there is no further north.
 */

/**
 * Who the map belongs to, shown on screen wherever it is drawn.
 *
 * USGS and NASA ask for nothing: both sources are public domain. It is here
 * because a map should say where it came from. The map this replaced came
 * under ODbL, where the same line was a licence condition and taking it off
 * screen was a breach - worth remembering before anyone tidies it away.
 */
export const MAP_CREDIT = "달 지도 © USGS 행성 지명 · 고도 LOLA / NASA PDS";

/** The Moon's mean radius, in kilometres. */
export const RADIUS = 1737.4;

/** Metres in one world unit. Ten kilometres: see the note above. */
export const METRES_PER_UNIT = 10_000;

/** Kilometres in a degree, the same both ways round on a sphere. */
const KM_PER_DEGREE = (Math.PI * RADIUS) / 180;

/** How far from the prime meridian the map runs, in degrees. All the way. */
export const MAP_LONGITUDE = 180;
/** And how far from the equator: pole to pole. */
export const MAP_LATITUDE = 90;

/**
 * Where a place on the Moon is on the floor.
 *
 * The origin is latitude and longitude zero - the middle of the face that
 * looks at Earth, in Sinus Medii - so the room everyone starts in is the
 * middle of the side everybody has seen.
 */
export function placeOf(lat: number, lon: number): { x: number; z: number } {
  return {
    x: (lon * KM_PER_DEGREE * 1000) / METRES_PER_UNIT,
    // South is +z, as it is on a map held the usual way up.
    z: (-lat * KM_PER_DEGREE * 1000) / METRES_PER_UNIT,
  };
}

/**
 * Which latitude and longitude a point on the flat floor is, in degrees.
 *
 * The inverse of `placeOf`. The gazetteer is held as floor coordinates, so
 * this is how a place that was cut out of the flat map is put on the ball.
 */
export function degreesOf(x: number, z: number): { lat: number; lon: number } {
  const perDegree = (KM_PER_DEGREE * 1000) / METRES_PER_UNIT;

  return { lat: -z / perDegree, lon: x / perDegree };
}

/**
 * How far the floor reaches from the origin, in units.
 *
 * Two numbers, not one: east and west go twice as far as north and south,
 * because 180 degrees of longitude is twice 90 of latitude. Code that
 * clipped to a single reach was clipping the map to a square and losing the
 * poles - or, read the other way, claiming ground past the seam.
 */
/**
 * The Moon as a ball, in units: 1737.4 km at ten kilometres to the unit.
 *
 * No new measurement - the same `RADIUS` the flat map is cut from. Note that
 * `MOON_EAST` is exactly pi times this, because half way round the equator is
 * what the flat map's eastern edge was: the two are the same Moon at the same
 * scale, laid out differently.
 */
export const MOON_SPHERE_RADIUS = (RADIUS * 1000) / METRES_PER_UNIT;

/**
 * Where a direction out from the Moon's centre points, in degrees.
 *
 * The inverse of `towards`. Latitude and longitude zero is +z, so it faces
 * the same way the flat map's origin did, and north is +y, so the poles are
 * on the axis the camera already calls up.
 */
export function latLonOf(x: number, y: number, z: number): { lat: number; lon: number } {
  const length = Math.hypot(x, y, z);

  if (length === 0) return { lat: 0, lon: 0 };

  return {
    lat: (Math.asin(y / length) * 180) / Math.PI,
    lon: (Math.atan2(x, z) * 180) / Math.PI,
  };
}

/** A unit direction out from the centre, at a latitude and longitude. */
export function towards(lat: number, lon: number): { x: number; y: number; z: number } {
  const phi = (lat * Math.PI) / 180;
  const theta = (lon * Math.PI) / 180;
  const ring = Math.cos(phi);

  return {
    x: ring * Math.sin(theta),
    y: Math.sin(phi),
    z: ring * Math.cos(theta),
  };
}

export const MOON_EAST = (MAP_LONGITUDE * KM_PER_DEGREE * 1000) / METRES_PER_UNIT;
export const MOON_NORTH = (MAP_LATITUDE * KM_PER_DEGREE * 1000) / METRES_PER_UNIT;

/**
 * A latitude written the way a map writes it: 12.34 degrees north.
 *
 * The equator is neither north nor south, and a pole is north or south of
 * nothing, so both are written without a letter. Rounding is done before the
 * letter is chosen, so a latitude that rounds to zero does not come out as
 * "0.00 degrees south".
 */
export function northSouth(lat: number, digits = 2): string {
  if (!Number.isFinite(lat)) return "-";

  const rounded = Number(lat.toFixed(digits));
  const size = Math.abs(rounded).toFixed(digits);

  if (rounded === 0) return `${size}°`;

  return `${size}°${rounded > 0 ? "N" : "S"}`;
}

/**
 * A longitude written the way a map writes it: 45.67 degrees east.
 *
 * East is positive, as the gazetteer has it. The prime meridian and the
 * antimeridian are the two places that are neither east nor west - 180 east
 * and 180 west are the same line - so they get no letter.
 *
 * This is why walking east past the antimeridian used to read as a jump from
 * 180 to -180: the number has to break somewhere, even though the ground does
 * not. Written this way it reads as east turning into west, which is what is
 * happening.
 */
export function eastWest(lon: number, digits = 2): string {
  if (!Number.isFinite(lon)) return "-";

  const rounded = Number(lon.toFixed(digits));
  const size = Math.abs(rounded).toFixed(digits);

  if (rounded === 0 || Math.abs(rounded) === MAP_LONGITUDE) return `${size}°`;

  return `${size}°${rounded > 0 ? "E" : "W"}`;
}

/** A feature's radius on the floor, from the diameter the gazetteer gives in km. */
export const radiusOf = (place: MoonPlace): number =>
  (place.wide * 1000) / METRES_PER_UNIT / 2;

/**
 * The names to write in this box.
 *
 * Earth's `placesIn` wants a place to be inside the box, which is right for
 * a town. A mare is wider than the box, and the name of the sea you are
 * standing in belongs on the floor even when its middle is a room away, so
 * a feature counts as here if its rim reaches the box - and is written at
 * its centre pulled back inside, rather than off at the edge of the screen.
 */
export function namesIn(
  box: MapBox,
  places: readonly MoonPlace[] = MOON_PLACES,
  most: number = 12,
): MoonPlace[] {
  const middle = { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2 };
  const away = (one: MoonPlace) => Math.hypot(one.x - middle.x, one.z - middle.z);

  const here = places.filter((one) => {
    if (boxHolds(box, one.x, one.z)) return true;

    const radius = radiusOf(one);

    return one.round
      && one.x + radius >= box.minX && one.x - radius <= box.maxX
      && one.z + radius >= box.minZ && one.z - radius <= box.maxZ;
  });

  return here.sort((a, b) => b.rank - a.rank || away(a) - away(b)).slice(0, most);
}

export { MOON_PLACES };
export type { MoonPlace };
