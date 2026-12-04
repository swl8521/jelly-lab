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
 * **Only the near side.** The far side is a map of a place nobody has ever
 * looked at, and it is where the world would have had to grow: the whole
 * Moon spans 5,458 units of longitude and the coordinates stop at 2,000,
 * while the near side reaches 273 and fits with room to spare.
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

/** How far from the prime meridian the near side runs, in degrees. */
export const NEAR_SIDE_LONGITUDE = 90;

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

/** How far the near side reaches from the origin, in units. */
export const MOON_REACH = (NEAR_SIDE_LONGITUDE * KM_PER_DEGREE * 1000) / METRES_PER_UNIT;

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
