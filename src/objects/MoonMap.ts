import * as THREE from "three";
import { boxAround, type MapBox } from "../world/mapClip";
import { METRES_PER_UNIT, MOON_EAST, MOON_NORTH, namesIn } from "../world/moon";
import {
  albedoAt, heightAt, HEIGHT_LIFT, type Heights, loadHeights, type HeightGrid,
} from "../world/moonHeight";
import { disposeLabel, floorLabel, type FloorLabel, NAME_SIZE, nameWidth } from "./floorNames";
import type { MoonPlace } from "../world/moonPlaces";

/**
 * The Moon, unrolled onto the floor of the shared world.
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
 * And a name above it, draped over the ground it names.
 *
 * A hundredth was enough when the floor was a plane and the only thing to
 * clear was the floor. It is not enough over ground: the name is cut into
 * quarter-unit pieces and the ground between two of its corners can bow up
 * by more than that on a crater rim, which showed as letters half sunk into
 * the hillside. An eighth of a unit is still nothing to look at - a jelly is
 * eight times taller - and clears the steepest ground on the Moon.
 */
const NAME_HEIGHT = 0.125;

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

/** Nearly black, to be read on a grey floor rather than to blend into it. */
const NAME_COLOUR = "#1a1d22";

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
 */
export function namesThatFit(
  places: readonly MoonPlace[],
  widthOf: (name: string) => number = nameWidth,
  depth: number = NAME_SIZE,
  gap: number = NAME_GAP,
): MoonPlace[] {
  const kept: MoonPlace[] = [];
  const taken: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];

  for (const place of places) {
    const half = widthOf(place.name) / 2 + gap / 2;
    const deep = depth / 2 + gap / 2;
    const box = {
      minX: place.x - half, maxX: place.x + half,
      minZ: place.z - deep, maxZ: place.z + deep,
    };
    if (taken.some((other) => box.minX < other.maxX && box.maxX > other.minX
      && box.minZ < other.maxZ && box.maxZ > other.minZ)) continue;

    taken.push(box);
    kept.push(place);
  }

  return kept;
}

export class MoonMap {
  readonly group = new THREE.Group();

  private readonly ground: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly names = new THREE.Group();
  /** Names outlive the room they were made for: a neighbour keeps its own. */
  private readonly drawnNames = new Map<string, FloorLabel>();
  private readonly spread: number;
  /** How many texture samples this machine will give a name lying flat. */
  private readonly sharpness: number;
  /** The height grid, once it has arrived. Flat until then. */
  private heights: Heights | null = null;
  private disposed = false;
  private shown = "";
  /** The square last drawn, to be drawn again when the heights arrive. */
  private box: MapBox | null = null;

  constructor(spread: number = 1, sharpness: number = 4) {
    this.spread = spread;
    this.sharpness = sharpness;

    this.ground = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
      color: GROUND_COLOUR,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.15,
      // How light the ground is, per corner: see `groundGrid`.
      vertexColors: true,
    }));
    this.ground.receiveShadow = true;
    // It does not cast. A crater wall throwing its own shadow across the
    // floor would be the right picture, but the floor is 68,000 triangles
    // with slopes to 46 degrees and a shadow map texel is about the size of
    // one of them: a surface that shadows itself at that ratio speckles.
    // The shape already lights itself through its normals, which is most of
    // what the shadow would have said.
    this.ground.castShadow = false;
    if (typeof window !== "undefined") {
      void loadHeights().then((heights) => {
        if (this.disposed || !heights) return;
        this.heights = heights;
        // The names were printed at the height of a flat floor, so they go
        // and come back on the ground they belong to.
        this.showNames([]);
        // The room was drawn flat while this was on its way, so the square
        // the player is standing in is built again now there is ground.
        this.rebuild();
      });
    }

    this.group.add(this.ground, this.names);
  }

  /**
   * Draws the Moon around this point.
   *
   * Nothing is rebuilt while the viewer stays in one room: crossing into
   * another is the only thing that moves the map.
   */
  draw(point: { x: number; z: number }): void {
    const box = boxAround(point, this.spread);
    const key = `${box.minX},${box.minZ}`;
    if (key === this.shown) return;
    this.shown = key;
    this.box = box;

    this.rebuild();
  }

  /** Builds the square that is showing, at whatever heights are to hand. */
  private rebuild(): void {
    if (!this.box) return;

    const lattice = groundGrid(this.box, this.heights);
    const geometry = this.ground.geometry;
    geometry.deleteAttribute("normal");
    geometry.setIndex(lattice ? new THREE.BufferAttribute(lattice.indices, 1) : null);
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(lattice?.positions ?? new Float32Array(0), 3),
    );
    geometry.setAttribute(
      "color",
      new THREE.BufferAttribute(lattice?.colours ?? new Float32Array(0), 3),
    );
    geometry.setDrawRange(0, lattice ? lattice.indices.length : 0);
    // The light on the ground comes from the shape of the ground. Worked out
    // here once, rather than written into the asset, because the asset is
    // heights and the exaggeration can be turned without rebuilding it.
    if (lattice) geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

    this.showNames(namesThatFit(namesIn(this.box)));
  }

  private showNames(places: readonly MoonPlace[]): void {
    const wanted = new Set(places.map((one) => one.name));

    for (const [name, label] of this.drawnNames) {
      if (wanted.has(name)) continue;
      this.names.remove(label);
      disposeLabel(label);
      this.drawnNames.delete(name);
    }

    for (const place of places) {
      if (this.drawnNames.has(place.name)) continue;

      // Draped over the ground it names rather than laid on it at one
      // height. A name is up to twenty units long and the ground under it is
      // a hillside: at a single height the letters are buried in the high
      // side and hang over the low one.
      const heights = this.heights;
      const label = floorLabel(
        place.name, place, NAME_HEIGHT, this.sharpness, NAME_COLOUR,
        heights ? (x, z) => heightAt(heights, x, z) : undefined,
      );
      if (!label) continue;

      this.names.add(label);
      this.drawnNames.set(place.name, label);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    this.showNames([]);

    this.ground.geometry.dispose();
    this.ground.material.dispose();
  }
}
