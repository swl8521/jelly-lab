import * as THREE from "three";
import { basisAt, globeLabel, globeShell, groundPatch, type GlobeTerrain } from "../objects/MoonGlobe";
import { namesThatFit } from "../objects/MoonMap";
import { type FloorLabel, disposeLabel } from "../objects/floorNames";
import { boxAround } from "../world/mapClip";
import {
  MOON_SPHERE_RADIUS, degreesOf, latLonOf, namesIn, placeOf, towards,
} from "../world/moon";
import { type Heights, loadHeights, radiusAt } from "../world/moonHeight";
import { MOON_PLACES, type MoonPlace } from "../world/moonPlaces";

/**
 * The Moon a shared room is standing on, drawn.
 *
 * This is what `?globe=1` proved out, moved into the scene the shared room
 * actually runs: a fine patch of ground under the player, a coarse shell for
 * the rest of the ball, and the place names lying flat on it. The room's
 * floor is not a plane any more, so a plane is not what is drawn.
 *
 * It holds the height grid as well, because everything here reads the same
 * ground: the patch, the shell and the height a name floats over. The server
 * keeps its own copy and the two never speak - this one is only ever looked
 * at.
 */

/**
 * How far the ground patch reaches, in units.
 *
 * Past the horizon, which from a camera three units up on a ball of 173.74
 * is 32 units away. The outer quarter blends into the shell's triangles;
 * the nearby ground keeps the height grid's unmodified heights.
 *
 * Fifty-six rather than thirty-two because the camera stands some way behind
 * the jelly and the patch is only rebuilt once the player is `PATCH_SLACK`
 * from where it was centred.
 */
const PATCH_HALF = 56;
const SHELL_CUT_HALF = PATCH_HALF - 0.15;
/** How many samples across. See `PATCH_NEARNESS`: they bunch in the middle. */
const PATCH_ACROSS = 151;
/** How far the player may walk before the patch is rebuilt around them. */
const PATCH_SLACK = 6;
/**
 * How many steps of longitude the coarse ball is drawn with.
 *
 * 192 was a backdrop's number, from when the shell was never looked at: at
 * 1.875° a sample is 5.7 units - 57 km - and the ground past the patch was a
 * blur (2026-12-15 사용자 지적). Now that the camera climbs until the whole
 * ball is on the screen, the shell **is** the picture, so it is cut four
 * times finer: 0.469°, 1.4 units, 14 km. 296,000 corners, built once as the
 * heights land and never again - the patch is what is rebuilt while somebody
 * is walking, and it is untouched.
 *
 * The ceiling is the asset, which is sampled every 0.5 units: matching it
 * would take 2,184 columns and 2.4 million corners. The fine patch is what
 * carries detail underfoot - it samples at a quarter of a unit, finer than
 * the grid it reads.
 */
const SHELL_SEGMENTS = 768;
/** How far over the ground a name floats, in units. */
const NAME_CLEARANCE = 0.125;
const NAME_COLOUR = "#1a1d22";
/** How many texture samples a name lying flat is given. */
const NAME_SHARPNESS = 4;

interface TexturedGround {
  terrain: GlobeTerrain;
  texture: THREE.Texture;
  start: { x: number; y: number; z: number };
}

function meshOf(lattice: ReturnType<typeof globeShell>): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(lattice.indices, 1));
  geometry.setAttribute("position", new THREE.BufferAttribute(lattice.positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(lattice.colours, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export class RoundGround {
  readonly group = new THREE.Group();

  private readonly ground: THREE.Mesh;
  private readonly shell: THREE.Mesh;
  private readonly names = new THREE.Group();
  private readonly patchUp = { value: new THREE.Vector3() };
  private readonly patchEast = { value: new THREE.Vector3() };
  private readonly patchNorth = { value: new THREE.Vector3() };
  private readonly patchVisible = { value: 1 };
  private readonly sunDirection = { value: new THREE.Vector3(0, 0, 1) };
  private readonly drawn = new Map<string, FloorLabel>();

  private heights: Heights | null = null;
  /** Which way the patch is centred, as a unit direction, or null before one. */
  private drawnAt: THREE.Vector3 | null = null;
  /** Whether the fine patch and the names are being drawn at all. */
  private detailed = true;
  private thrownAway = false;

  private nameFilter: (place: MoonPlace) => boolean = () => true;
  private priorityName: string | null = null;
  private extraNames: readonly MoonPlace[];
  private readonly textured: TexturedGround | undefined;
  private readonly baseRadius: number;

  /**
   * Draws the fine patch and the names, or puts them away.
   *
   * Off from high up, where the patch's extra detail is below a pixel
   * and rebuilding it for every drag across the ball is work for nothing
   * (2026-12-15 사용자 요청). Switching it back on redraws the patch wherever
   * the view has got to, because what it last held is somewhere else now.
   */
  setDetail(on: boolean): void {
    if (on === this.detailed) return;
    this.detailed = on;
    this.ground.visible = on;
    this.patchVisible.value = Number(on);
    this.names.visible = on;
    if (on) this.drawnAt = null;
  }

  setNameFilter(filter: (place: MoonPlace) => boolean, priority: string | null = null): void {
    this.nameFilter = filter;
    this.priorityName = priority;
    this.clearNames();
    if (this.drawnAt) this.rebuildNames(this.drawnAt);
  }

  /** Distance to the first rendered terrain triangle along the pointer ray. */
  hitDistance(ray: THREE.Raycaster): number {
    const patch = this.ground.visible ? ray.intersectObject(this.ground, false)[0] : undefined;
    const shell = ray.intersectObject(this.shell, false).find(hit => {
      if (!this.patchVisible.value) return true;
      // The shader cuts these triangles out wherever the fine patch takes over.
      const point = this.shell.worldToLocal(hit.point.clone());
      const forward = point.dot(this.patchUp.value);
      const across = Math.max(Math.abs(point.dot(this.patchEast.value)), Math.abs(point.dot(this.patchNorth.value)));
      return forward <= 0 || across * this.baseRadius / Math.max(forward, 0.00001) >= SHELL_CUT_HALF;
    });
    return Math.min(patch?.distance ?? Infinity, shell?.distance ?? Infinity);
  }

  constructor(extraNames: readonly MoonPlace[] = [], textured?: TexturedGround) {
    this.extraNames = extraNames;
    this.textured = textured;
    this.baseRadius = textured?.terrain.baseRadius ?? MOON_SPHERE_RADIUS;
    const patchMaterial = this.terrainMaterial();
    const shellMaterial = this.terrainMaterial();
    this.ground = new THREE.Mesh(new THREE.BufferGeometry(), patchMaterial);
    this.shell = new THREE.Mesh(new THREE.BufferGeometry(), shellMaterial);
    // Cut out the shell under the patch instead of sinking the entire Moon.
    // Keep a narrow overlap at the rim to cover float32/rasterization rounding.
    const lightTerrain = shellMaterial.onBeforeCompile;
    shellMaterial.onBeforeCompile = (shader, renderer) => {
      lightTerrain(shader, renderer);
      shader.uniforms.patchUp = this.patchUp;
      shader.uniforms.patchEast = this.patchEast;
      shader.uniforms.patchNorth = this.patchNorth;
      shader.uniforms.patchVisible = this.patchVisible;
      shader.vertexShader = `varying vec3 patchPosition;\n${shader.vertexShader}`.replace(
        "#include <begin_vertex>", "#include <begin_vertex>\npatchPosition = position;",
      );
      shader.fragmentShader = `varying vec3 patchPosition;
uniform vec3 patchUp;
uniform vec3 patchEast;
uniform vec3 patchNorth;
uniform float patchVisible;
${shader.fragmentShader}`.replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
float patchForward = dot(patchPosition, patchUp);
vec2 patchPlane = vec2(dot(patchPosition, patchEast), dot(patchPosition, patchNorth)) * ${this.baseRadius.toFixed(8)} / max(patchForward, 0.00001);
if (patchVisible > 0.5 && patchForward > 0.0 && max(abs(patchPlane.x), abs(patchPlane.y)) < ${SHELL_CUT_HALF.toFixed(2)}) discard;`);
    };
    // The ground takes shadows but does not cast them: one of its triangles
    // is about a texel of the shadow map, so its own shadow comes out
    // speckled. The flat floor made the same choice.
    this.ground.receiveShadow = true;

    this.group.add(this.ground, this.shell, this.names);

    this.rebuildShell();
    this.draw(textured?.start ?? towards(0, 0));
  }

  setSunDirection(direction: THREE.Vector3): void {
    this.sunDirection.value.copy(direction);
  }

  private terrainMaterial(): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true });
    const texture = this.textured?.texture;
    if (texture) {
      material.customProgramCacheKey = () => `textured:${material.onBeforeCompile.toString()}`;
    }
    material.onBeforeCompile = shader => {
      shader.uniforms.sunDirection = this.sunDirection;
      shader.vertexShader = `varying vec3 terrainPosition;\n${shader.vertexShader}`.replace(
        "#include <begin_vertex>", "#include <begin_vertex>\nterrainPosition = position;",
      );
      shader.fragmentShader = `varying vec3 terrainPosition;
uniform vec3 sunDirection;
${shader.fragmentShader}`.replace("#include <lights_fragment_end>", `
#include <lights_fragment_end>
// Use the same geometric horizon on both terrain meshes. The local normal
// still shades slopes, but cannot light terrain on the night side.
float sinSolarElevation = dot(normalize(terrainPosition), sunDirection);
float sunlight = smoothstep(-0.00465, 0.00465, sinSolarElevation);
reflectedLight.directDiffuse *= sunlight;
reflectedLight.directSpecular *= sunlight;`);
      if (texture) {
        shader.uniforms.terrainMap = { value: texture };
        shader.fragmentShader = `uniform sampler2D terrainMap;\n${shader.fragmentShader}`.replace(
          "#include <map_fragment>", `
#include <map_fragment>
vec3 planetDirection = normalize(terrainPosition);
vec2 terrainUv = vec2(
  atan(planetDirection.x, planetDirection.z) * 0.1591549431 + 0.5,
  asin(clamp(planetDirection.y, -1.0, 1.0)) * 0.3183098862 + 0.5
);
vec2 terrainDx = dFdx(terrainUv);
vec2 terrainDy = dFdy(terrainUv);
terrainDx.x -= floor(terrainDx.x + 0.5);
terrainDy.x -= floor(terrainDy.x + 0.5);
diffuseColor *= textureGrad(terrainMap, terrainUv, terrainDx, terrainDy);`);
      }
    };
    return material;
  }

  /**
   * How high the ground is in this direction, as the drawing reads it.
   *
   * The nominal radius until the height grid has loaded, which is the same
   * answer the server gives before its own copy is read.
   */
  radiusAt(x: number, y: number, z: number): number {
    if (this.textured) return this.textured.terrain.sampleRadius(x, y, z);
    if (!this.heights) return MOON_SPHERE_RADIUS;
    return radiusAt(this.heights, x, y, z);
  }

  /** Whether the real heights are in rather than a smooth ball. */
  get loaded(): boolean { return this.heights !== null; }

  /** The relief itself, for a second view of the same Moon (the map). */
  get relief(): Heights | null { return this.heights; }

  /**
   * Centres the ground on this place, if the player has walked far enough.
   *
   * Called every frame, so the test comes first: rebuilding the patch is
   * twenty-three thousand corners and a megabyte of attributes, which is not
   * a thing to do sixty times a second.
   */
  draw(at: { x: number; y: number; z: number }): void {
    if (this.thrownAway || !this.detailed) return;
    if (!Number.isFinite(at.x) || !Number.isFinite(at.y) || !Number.isFinite(at.z)) return;

    const to = new THREE.Vector3(at.x, at.y, at.z);
    if (to.lengthSq() === 0) return;
    to.normalize();

    if (this.drawnAt) {
      const apart = Math.acos(Math.min(1, Math.max(-1, this.drawnAt.dot(to))))
        * this.baseRadius;
      if (apart <= PATCH_SLACK) return;
    }

    this.rebuildGround(to);
    if (!this.textured) this.rebuildNames(to);
  }

  /**
   * Reads the real heights, then draws them.
   *
   * Everything already drawn is thrown away and done again: the patch, the
   * shell and the names were all printed on a smooth ball, and a name left
   * at the smooth radius ends up underground in a highland.
   */
  async load(): Promise<void> {
    const loaded = await loadHeights();
    if (!loaded || this.thrownAway) return;

    this.heights = loaded;
    this.rebuildShell();

    const at = this.drawnAt;
    if (!at) return;

    this.drawnAt = null;
    this.clearNames();
    this.rebuildGround(at);
    this.rebuildNames(at);
  }

  dispose(): void {
    this.thrownAway = true;
    this.clearNames();
    this.group.remove(this.ground, this.shell, this.names);
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    this.shell.geometry.dispose();
    (this.shell.material as THREE.Material).dispose();
  }

  private rebuildGround(to: THREE.Vector3): void {
    const basis = basisAt(to.x, to.y, to.z);
    this.patchUp.value.copy(basis.up);
    this.patchEast.value.copy(basis.east);
    this.patchNorth.value.copy(basis.north);
    this.ground.geometry.dispose();
    this.ground.geometry = meshOf(
      groundPatch(to, PATCH_HALF, PATCH_ACROSS, this.heights, undefined, SHELL_SEGMENTS, this.textured?.terrain),
    );
    this.drawnAt = to.clone();
  }

  private rebuildShell(): void {
    this.shell.geometry.dispose();
    this.shell.geometry = meshOf(globeShell(SHELL_SEGMENTS, this.heights, undefined, 0, this.textured?.terrain));
  }

  private rebuildNames(to: THREE.Vector3): void {
    const place = latLonOf(to.x, to.y, to.z);
    const extras = this.extraNames.filter(one => {
      const where = degreesOf(one.x, one.z);
      const direction = towards(where.lat, where.lon);
      return to.distanceTo(new THREE.Vector3(direction.x, direction.y, direction.z)) * MOON_SPHERE_RADIUS < 45;
    });
    const wanted = [...namesForView(place.lat, place.lon, this.nameFilter, this.priorityName), ...extras.filter(this.nameFilter)];
    const keep = new Set(wanted.map((one) => one.name));

    for (const [name, label] of this.drawn) {
      if (keep.has(name)) continue;
      this.names.remove(label);
      disposeLabel(label);
      this.drawn.delete(name);
    }

    for (const one of wanted) {
      if (this.drawn.has(one.name)) continue;

      const degrees = degreesOf(one.x, one.z);
      const label = globeLabel(
        one.name, towards(degrees.lat, degrees.lon),
        NAME_CLEARANCE, NAME_SHARPNESS, NAME_COLOUR,
        this.heights ? (x, y, z) => this.radiusAt(x, y, z) : undefined,
      );
      if (!label) continue;

      this.names.add(label);
      this.drawn.set(one.name, label);
    }
  }

  private clearNames(): void {
    for (const [, label] of this.drawn) {
      this.names.remove(label);
      disposeLabel(label);
    }
    this.drawn.clear();
  }
}

/**
 * The names to draw on the ball around a point, and where each one goes.
 *
 * The gazetteer is held as flat floor coordinates, so the names near a point
 * are found on the flat map and then put back on the ball. North-south
 * survives that move unchanged, but east-west does not: the meridians come
 * together going north, so a unit of map east is only `cos(latitude)` of a
 * unit of ground. The fit has to be measured in ground, because the letters
 * are drawn at a fixed size on the ground, and the squeeze is taken at the
 * latitude of the pair being compared, not of the viewer. Measured flat,
 * Longomontanus and
 * Longomontanus Z were eleven units apart and both kept - and then drawn
 * one across the other, seven units apart, at fifty degrees south.
 */
export function namesForView(lat: number, lon: number, visible: (place: MoonPlace) => boolean = () => true,
  priority: string | null = null): MoonPlace[] {
  // Hidden names must not consume the display budget or crowd out an unlocked name.
  const candidates = namesIn(boxAround(placeOf(lat, lon)), MOON_PLACES.filter(visible), priority ? Infinity : 12);
  if (priority) candidates.sort((a, b) => Number(b.name === priority) - Number(a.name === priority));
  return namesThatFit(
    candidates,
    undefined, undefined, undefined,
    (z) => Math.cos((degreesOf(0, z).lat * Math.PI) / 180),
  ).slice(0, 12);
}

export { basisAt, PATCH_SLACK };
