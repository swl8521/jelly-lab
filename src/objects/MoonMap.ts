import { type MapBox } from "../world/mapClip";
import { METRES_PER_UNIT, MOON_EAST, MOON_NORTH } from "../world/moon";
import {
  albedoAt, heightAt, HEIGHT_LIFT, type Heights, type HeightGrid,
} from "../world/moonHeight";
import { NAME_SIZE, nameWidth } from "./floorNames";
import type { MoonPlace } from "../world/moonPlaces";

/**
 * The Moon's ground, measured out in pieces.
 *
 * The floor these were written for is gone: the shared room used to be this
 * map unrolled flat, and it is a ball now (`src/engine/RoundGround.ts`,
 * [docs/SPHERE_MOON.md]). What is left here is what the ball still reads -
 * how a lattice of ground is built from the height grid, how bright a corner
 * of it is, and which names fit beside one another without overlapping.
 * `MoonGlobe` builds the round patch the same way.
 *
 * See `src/world/moon.ts` for where the world is and at what scale.
 *
 * **The ground is the shape of the ground.** It was one flat square with a
 * shaded picture of craters printed on it, and a picture is something a jelly
 * walks straight across. Now the square is a lattice lifted to the height of
 * the land under each corner, out of the same grid the physics floor reads,
 * so a crater a player can see is a crater they can roll into. See
 * `src/world/moonHeight.ts` for the grid and for why it is drawn three times
 * taller than life.
 *
 * **It lights itself.** The normals come from the triangles, so a crater
 * catches the lamp on one side and shades on the other and goes on doing it
 * when the lighting changes. The baked shade that used to do that work is
 * gone; it was also the thing that made the craters look like blocks, because
 * a five-kilometre texture cell came to twenty screen pixels.
 *
 * **What is left of the picture is albedo.** Dark maria against bright
 * highlands is the face everybody knows, and no altimeter measures it - but
 * the maria *are* the low ground, so it comes with the height anyway. It is
 * a brightness per corner rather than a texture.
 *
 * **There are no lines.** For a while every named crater had its rim drawn
 * as a circle, worked out from the gazetteer's centre and diameter. On
 * screen they did not read as craters: a thin black ring over shaded ground
 * reads as a mark *on* the Moon rather than a hollow *in* it, and the first
 * thing anybody asked was what the circles were. The ground's own shape does
 * that work now.
 */

/** Just off the floor, so the layers do not fight over which is on top. */
export const GROUND_HEIGHT = 0.01;
/**
 * How far apart the lattice's corners are, in world units.
 *
 * A quarter, where the height grid's own step is a half: the grid is read
 * between its samples, so a finer lattice is a smoother surface rather than
 * invented detail. It is what a crater rim needs to be a curve instead of a
 * staircase at the zoom a player looks from.
 *
 * It costs 193 by 193 corners over the nine rooms a player sees - about
 * 74,000 triangles, built once when they cross into a room and not touched
 * again while they stay in it.
 */
export const GROUND_STEP = 0.25;

/**
 * The grey of the ground.
 *
 * Not the grey it looks on screen. This floor gets about six tenths of white
 * light and only five tenths of the green - the pink rim light and the mauve
 * underside of the hemisphere light take the rest - so a neutral grey
 * written here arrives faintly magenta, and the green has to be written
 * higher than the other two to come back level.
 *
 * Chosen against the brightness of the ground rather than on its own,
 * because that brightness multiplies into it. Measured across its range,
 * this colour reaches the eye as a true neutral the whole way: `#858585` in the deepest
 * mare, `#b2b2b2` at the middle, `#c9c9c9` on the brightest highland. A
 * brighter grey gains a little at the top and loses the neutrality, because
 * the green channel runs into the ceiling first - painted fully white this
 * floor renders `#dad5da`, not white.
 *
 * `src/objects/colorPreview.ts` has `litPreview`, which is how this was
 * chosen rather than guessed at.
 */
export const GROUND_COLOUR = 0xe4f2e5;

/**
 * The square of ground to draw: the box, with nothing past the map.
 *
 * Null rather than an empty square where the two do not meet. Past the edge
 * of the map - past the seam at 180 degrees, or past a pole - there is no
 * ground, and a square of lunar grey over space
 * would be a claim about ground nobody has surveyed.
 */
export function groundQuad(
  box: MapBox,
  east: number = MOON_EAST,
  north: number = MOON_NORTH,
): MapBox | null {
  const minX = Math.max(box.minX, -east);
  const maxX = Math.min(box.maxX, east);
  const minZ = Math.max(box.minZ, -north);
  const maxZ = Math.min(box.maxZ, north);
  if (minX >= maxX || minZ >= maxZ) return null;

  return { minX, maxX, minZ, maxZ };
}

/**
 * sRGB to the linear light the renderer works in, for 256 steps of grey.
 *
 * A brightness per corner is a vertex colour, and three.js takes those as
 * linear already - written raw, the maria would come out far darker than the
 * picture they replace, which was a texture and so was decoded on the way
 * in. Quantised to 256 because that is all the old picture had, and a table
 * is cheaper than a pow for every one of 37,000 corners.
 */
const LINEAR_GREY = Float32Array.from({ length: 256 }, (_, step) => {
  const channel = step / 255;

  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
});

/** The ground as a lattice of corners, each at the height of the land there. */
export interface GroundGrid {
  readonly positions: Float32Array;
  /** How light the ground is at each corner, in linear light. */
  readonly colours: Float32Array;
  readonly indices: Uint32Array;
  /** Corners along x and along z, for a test to check the spacing by. */
  readonly columns: number;
  readonly rows: number;
}

/**
 * The square of ground as a lattice, lifted to the height of the land.
 *
 * Null past the edge of the map, where there is no ground. Flat where the height
 * grid has not arrived: the room is playable before 2 MB has been fetched,
 * and the lattice is rebuilt once it has.
 *
 * The lattice is fitted to the square rather than laid on the height grid's
 * own lines. A square of ground is whatever the room boundaries make it, and
 * a lattice that only started on a grid line would leave a seam at the edge
 * of every room.
 */
export function groundGrid(
  box: MapBox,
  heights: Heights | null,
  step: number = GROUND_STEP,
  /** Which grid the heights are from. The Moon's own, outside a test. */
  grid?: HeightGrid,
): GroundGrid | null {
  const quad = groundQuad(box);
  if (!quad) return null;

  const columns = Math.max(2, Math.round((quad.maxX - quad.minX) / step) + 1);
  const rows = Math.max(2, Math.round((quad.maxZ - quad.minZ) / step) + 1);
  const alongX = (quad.maxX - quad.minX) / (columns - 1);
  const alongZ = (quad.maxZ - quad.minZ) / (rows - 1);

  const positions = new Float32Array(columns * rows * 3);
  const colours = new Float32Array(columns * rows * 3);

  for (let row = 0, at = 0; row < rows; row++) {
    const z = quad.minZ + row * alongZ;
    for (let column = 0; column < columns; column++, at += 3) {
      const x = quad.minX + column * alongX;
      const lifted = heights ? heightAt(heights, x, z, grid) : 0;
      // Back to metres of real ground for the brightness: the maria are dark
      // because of what they are made of, not because they were drawn three
      // times deeper than they are.
      const albedo = albedoAt((lifted * METRES_PER_UNIT) / HEIGHT_LIFT);
      const grey = LINEAR_GREY[Math.round(Math.min(1, Math.max(0, albedo)) * 255)];

      positions[at] = x;
      positions[at + 1] = lifted + GROUND_HEIGHT;
      positions[at + 2] = z;
      colours[at] = grey;
      colours[at + 1] = grey;
      colours[at + 2] = grey;
    }
  }

  const indices = new Uint32Array((columns - 1) * (rows - 1) * 6);
  for (let row = 0, at = 0; row < rows - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      const here = row * columns + column;
      const right = here + 1;
      const below = here + columns;
      // Wound so the front of each face is its upper side. The other way
      // round the whole Moon is lit from underneath.
      indices[at++] = here;
      indices[at++] = below;
      indices[at++] = right;
      indices[at++] = right;
      indices[at++] = below;
      indices[at++] = below + 1;
    }
  }

  return { positions, colours, indices, columns, rows };
}

/** Air between two names, in world units, so they are two names and not one. */
const NAME_GAP = 0.4;

/**
 * The names that fit without landing on one another.
 *
 * They are chosen by what they are - a mare before a crater, the near before
 * the far - and nothing in that choosing knows how long a word is. Oceanus
 * Procellarum is twenty units of text, so on the floor it ran straight
 * through its neighbours and both became unreadable.
 *
 * First come, first kept: the order they arrive in is the order of what
 * matters, so a crater loses to the sea it is in rather than the other way
 * round. A name dropped here is dropped only from this square - walk a room
 * over and the crowding is different.
 *
 * `squashEast` says, for a north-south coordinate, how much of a unit of
 * ground a unit of the map's east-west is there. On the flat map that is
 * one everywhere. On the ball it is the cosine of the latitude: the
 * meridians come together going north, so two names eleven units apart on
 * the map stand seven units apart on the ground at fifty degrees - and a
 * name measured flat was kept and then drawn across its neighbour. It is
 * asked about the point half way between the two names being compared,
 * which is where the gap between them actually lies. The names themselves
 * do not shrink with it: a name is drawn at a fixed size on the ground.
 */
export function namesThatFit(
  places: readonly MoonPlace[],
  widthOf: (name: string) => number = nameWidth,
  depth: number = NAME_SIZE,
  gap: number = NAME_GAP,
  squashEast: (z: number) => number = () => 1,
): MoonPlace[] {
  const kept: { place: MoonPlace; half: number }[] = [];

  for (const place of places) {
    const half = widthOf(place.name) / 2;
    const across = kept.some((other) => {
      const north = Math.abs(place.z - other.place.z);
      if (north >= depth + gap) return false;

      const east = Math.abs(place.x - other.place.x)
        * squashEast((place.z + other.place.z) / 2);

      return east < half + other.half + gap;
    });

    if (!across) kept.push({ place, half });
  }

  return kept.map((one) => one.place);
}
