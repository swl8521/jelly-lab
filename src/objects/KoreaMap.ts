import * as THREE from "three";
import { boxAround, coastIn, landIn, placesIn, roadsIn, riversIn } from "../world/koreaClip";
import { loadKoreaRelief,reliefTexture,reliefUVs } from "../world/koreaRelief";
import { inverseToneMapped } from "./colorPreview";
import type { KoreaPlace } from "../world/koreaPlaces";

/**
 * The country, drawn on the floor of the shared world.
 *
 * See `src/world/korea.ts` for where the world is and at what scale, and
 * `src/world/koreaClip.ts` for how much of it is drawn. Only the room the
 * viewer is in and the eight around it: the whole country at once was a
 * drawing of floor that does not exist yet - the world is only as wide as
 * the rooms people have walked into - and of places a player cannot reach
 * without walking there anyway.
 *
 * Land where there is land, a line along the coast, the roads for cars, the
 * names of the places in those nine rooms, and nothing at all at sea, which
 * leaves the floor the room has always had.
 */

/** Just off the floor, so the two do not fight over which is on top. */
const LAND_HEIGHT = 0.01;
/** And the coast just above the land, for the same reason. */
const COAST_HEIGHT = 0.02;
/** And the roads above the coast, which they cross. */
const ROAD_HEIGHT = 0.03;
const RIVER_HEIGHT = 0.025;
/** And a name above all of them, printed on the floor like the rest. */
const NAME_HEIGHT = 0.04;

/**
 * The green of the land, and as green as this floor can be made.
 *
 * Not the colour it looks on screen: `0xb4f58c` reaches the eye as about
 * `#b2d18b`. The floor gets roughly six tenths of white light and only five
 * tenths of the green - the pink rim light and the mauve underside of the
 * hemisphere light take the rest - so a gentle pastel written here arrives
 * as grey, and the number has to be further over than the floor should look.
 *
 * There is a ceiling: painted fully white the floor renders `#dad5da`, so
 * the most green it can reflect is 213 of 255 and a *bright* pastel green is
 * not reachable by reflecting at all. It was reached for a while by having
 * the land emit the difference, the way the jellies carry their own colour,
 * and that was taken back out: what a surface emits no shadow can darken, so
 * the jellies' shadows on the floor went shallow, and a height shaded into
 * the floor would have been washed out by the same light.
 *
 * `src/objects/colorPreview.ts` has `litPreview`, which is how this was
 * chosen rather than guessed at, and `KoreaMap.test.ts` checks it still
 * matches the floor that was measured.
 */
export const LAND_COLOUR = 0xb4f58c;

/**
 * The coast and the roads, also as they should look on screen.
 *
 * Both are unlit lines, so only the tone mapping stands between the number
 * and the pixel, and `inverseToneMapped` - the jellies' own correction - is
 * the whole of what they need.
 *
 * Dark, now that the land is a pale green. They used to be a soft cream and
 * a soft green, which worked against the grey-green floor they were drawn
 * on. Against the pastel one they came out at a contrast of **1.06 to 1**
 * and **1.27 to 1**: the roads had not gone anywhere, they were the same
 * brightness as the field they were lying in. A line one pixel wide needs
 * more contrast than a block of colour does, not less.
 */
export const ROAD_ON_SCREEN = 0x9c552b;
export const COAST_ON_SCREEN = 0x3f6b55;
export const RIVER_ON_SCREEN = 0x347f9f;

const ROAD_COLOUR = inverseToneMapped(ROAD_ON_SCREEN);
const COAST_COLOUR = inverseToneMapped(COAST_ON_SCREEN);

/**
 * How much of each channel of white light the floor actually gets.
 *
 * Measured, not reasoned: a screenshot of the floor painted `0xd7ecc4` came
 * out at `#c9cdbd`, and these are the numbers that turn one into the other.
 * The pink rim light and the mauve underside of the hemisphere light are
 * what take the green. They are left alone - the jellies are lit by them too,
 * and a floor is not worth relighting the room for.
 *
 * Re-measure if the lighting changes: `litPreview` is the forward direction,
 * and `src/objects/KoreaMap.test.ts` checks it still reproduces that pixel.
 */
export const FLOOR_LIGHT = { r: 0.607, g: 0.532, b: 0.602 };

/** How tall the letters of a name are, in jelly widths. */
const NAME_SIZE = 2.4;

/**
 * The colour of a place's name. Nearly black: the floor under it is a pale
 * green, and a name is for reading rather than for blending in.
 */
const NAME_COLOUR = "#1e2a22";

/** The triangles of the land, as a flat run of world coordinates. */
export function landTriangles(rings: readonly (readonly number[])[]): Float32Array {
  const out: number[] = [];

  for (const ring of rings) {
    const contour: THREE.Vector2[] = [];
    // A closed ring repeats its first point, which a triangulator counts twice.
    const last = ring.length >= 4
      && ring[0] === ring[ring.length - 2]
      && ring[1] === ring[ring.length - 1] ? ring.length - 2 : ring.length;
    for (let i = 0; i < last; i += 2) contour.push(new THREE.Vector2(ring[i], ring[i + 1]));
    if (contour.length < 3) continue;

    for (const face of THREE.ShapeUtils.triangulateShape(contour, [])) {
      for (const corner of face) {
        const point = contour[corner];
        out.push(point.x, LAND_HEIGHT, point.y);
      }
    }
  }

  return new Float32Array(out);
}

/** Pairs of points on the floor, lifted to the height they are drawn at. */
export function flatLines(pairs: readonly number[], height: number): Float32Array {
  const out = new Float32Array((pairs.length / 2) * 3);

  for (let i = 0, at = 0; i < pairs.length; i += 2) {
    out[at++] = pairs[i];
    out[at++] = height;
    out[at++] = pairs[i + 1];
  }

  return out;
}

/** Coast lines, as the pairs of points to draw between. */
export const coastLines = (pairs: readonly number[]): Float32Array =>
  flatLines(pairs, COAST_HEIGHT);

/** Road lines, as the pairs of points to draw between. */
export const roadLines = (pairs: readonly number[]): Float32Array =>
  flatLines(pairs, ROAD_HEIGHT);

/**
 * A place's name, drawn once and kept: the names do not change.
 *
 * Null where there is nothing to write on. A map with no names is still a
 * map, and a browser that cannot give out a drawing surface should lose the
 * labels rather than the floor.
 */
function nameTexture(name: string, sharpness: number): THREE.CanvasTexture | null {
  const scale = 64;
  if (typeof document === "undefined") return null;

  const canvas = document.createElement("canvas");
  const measuring = canvas.getContext("2d");
  if (!measuring) return null;

  measuring.font = `600 ${scale}px sans-serif`;
  canvas.width = Math.ceil(measuring.measureText(name).width) + scale;
  canvas.height = scale * 2;

  const paper = canvas.getContext("2d");
  if (!paper) return null;

  paper.font = `600 ${scale}px sans-serif`;
  paper.textAlign = "center";
  paper.textBaseline = "middle";
  // No outline. It was there to keep a name readable on a floor of any
  // colour, but the floor is a pastel green it already stands out against,
  // and at this size the outline read as a smudge around every word.
  paper.fillStyle = NAME_COLOUR;
  paper.fillText(name, canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);

  // Three things, and all three of them were showing up at the edges of the
  // letters as a dashed outline in the wrong colour.
  //
  // A canvas texture arrives with no colour space of its own, so the sRGB
  // values written on it were being read as if they were already linear:
  // every colour came out wrong, the near-transparent edge pixels most of
  // all.
  texture.colorSpace = THREE.SRGBColorSpace;
  // The background of the canvas is transparent *black*. Shrinking the
  // texture for a mipmap averages the letter's soft edge against it, and
  // without premultiplied alpha that average is part black - a dark fringe
  // tracing every letter.
  texture.premultiplyAlpha = true;
  // A name lies flat on the floor and the camera looks across it, which is
  // the one case mipmaps are worst at: the level changes from one step of
  // the surface to the next, and the fringe came and went along the letter
  // in dashes. As many samples as this machine will give.
  texture.anisotropy = sharpness;

  return texture;
}

export class KoreaMap {
  readonly group = new THREE.Group();

  private readonly land: THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
  private readonly coast: THREE.LineSegments;
  private readonly roads: THREE.LineSegments;
  private readonly rivers: THREE.LineSegments;
  private disposed=false;
  private readonly names = new THREE.Group();
  /** Names outlive the room they were made for: a neighbour keeps its own. */
  private readonly drawnNames = new Map<string, THREE.Mesh<
    THREE.PlaneGeometry, THREE.MeshBasicMaterial
  >>();
  private readonly spread: number;
  /** How many texture samples this machine will give a name lying flat. */
  private readonly sharpness: number;
  private shown = "";

  constructor(spread: number = 1, sharpness: number = 4) {
    this.spread = spread;
    this.sharpness = sharpness;

    this.land = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
      color: LAND_COLOUR,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.15,
      // A triangulator is free to wind a face either way, and half a country
      // lit from underneath is worse than paying for both sides.
      side: THREE.DoubleSide,
    }));
    this.land.receiveShadow = true;
    if(typeof window!=="undefined") void loadKoreaRelief().then(pixels=>{
      if(this.disposed || !pixels) return;
      this.land.material.map=reliefTexture(pixels);
      this.land.material.needsUpdate=true;
    });

    this.coast = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: COAST_COLOUR, transparent: true, opacity: 0.9 }),
    );

    this.roads = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      // Lighter than the coast: roads are what is on the land, not where it
      // ends. Lighter, not pale - see `ROAD_COLOUR`.
      new THREE.LineBasicMaterial({ color: ROAD_COLOUR, transparent: true, opacity: 0.95 }),
    );

    this.rivers=new THREE.LineSegments(new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({color:inverseToneMapped(RIVER_ON_SCREEN),transparent:true,opacity:.95}));
    this.group.add(this.land, this.coast, this.roads, this.names,this.rivers);
  }

  /**
   * Draws the country around this point.
   *
   * Nothing is rebuilt while the viewer stays in one room, as with the
   * walls: crossing into another is the only thing that moves the map.
   */
  draw(point: { x: number; z: number }): void {
    const box = boxAround(point, this.spread);
    const key = `${box.minX},${box.minZ}`;
    if (key === this.shown) return;
    this.shown = key;

    const rings = landIn(box);
    this.set(this.land.geometry, landTriangles(rings), true);
    this.set(this.coast.geometry, coastLines(coastIn(box)), false);
    this.set(this.roads.geometry, roadLines(roadsIn(box)), false);
    this.set(this.rivers.geometry,flatLines(riversIn(box),RIVER_HEIGHT),false);
    this.showNames(placesIn(box));
  }

  private set(geometry: THREE.BufferGeometry, points: Float32Array, lit: boolean): void {
    geometry.setAttribute("position", new THREE.BufferAttribute(points, 3));

    if (lit) {
      // Every face lies flat and faces up, so there is nothing to work out.
      const up = new Float32Array(points.length);
      for (let i = 1; i < up.length; i += 3) up[i] = 1;
      geometry.setAttribute("normal", new THREE.BufferAttribute(up, 3));
      geometry.setAttribute("uv",new THREE.BufferAttribute(reliefUVs(points),2));
    }

    geometry.setDrawRange(0, points.length / 3);
    geometry.computeBoundingSphere();
  }

  private showNames(places: readonly KoreaPlace[]): void {
    const wanted = new Set(places.map((one) => one.name));

    for (const [name, label] of this.drawnNames) {
      if (wanted.has(name)) continue;
      this.names.remove(label);
      label.geometry.dispose();
      label.material.map?.dispose();
      label.material.dispose();
      this.drawnNames.delete(name);
    }

    for (const place of places) {
      if (this.drawnNames.has(place.name)) continue;

      const texture = nameTexture(place.name, this.sharpness);
      if (!texture) continue;

      const shape = texture.image as { width: number; height: number };
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry((NAME_SIZE * shape.width) / shape.height, NAME_SIZE),
        new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          // To match the texture above: tell the blend the colours have
          // already been multiplied by their alpha, or the fringe comes back.
          premultipliedAlpha: true,
        }),
      );

      // Lying on the floor, printed like the roads and the coast, rather
      // than standing up facing the camera. A plane's own up becomes north
      // once it is laid down, so the name reads the way the map does.
      label.rotation.x = -Math.PI / 2;
      label.position.set(place.x, NAME_HEIGHT, place.z);
      // Drawn after the floor it sits on, so the two do not fight over a
      // hundredth of a unit.
      label.renderOrder = 2;

      this.names.add(label);
      this.drawnNames.set(place.name, label);
    }
  }

  dispose(): void {
    this.disposed=true;
    this.group.removeFromParent();
    this.showNames([]);

    this.land.material.map?.dispose();
    for (const drawn of [this.land, this.coast, this.roads,this.rivers]) {
      drawn.geometry.dispose();
      (drawn.material as THREE.Material).dispose();
    }
  }
}
