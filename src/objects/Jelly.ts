import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { ParticleLattice } from "../physics/ParticleLattice";
import type { Particle } from "../physics/Particle";
import { type JellyShape, shapedVertex } from "./jellyShape";
import { Vector3 } from "../physics/math/Vector3";
import {
  LatticeDeformer,
  type VertexBinding,
} from "../physics/deformation/LatticeDeformer";
import type { ParticleColorField, Rgb } from "./ParticleColorField";
import { inverseToneMapped, linearRgbToMaterial } from "./colorPreview";
import { albedoAt, HEIGHT_LIFT, loadHeights, radiusAt, type Heights } from "../world/moonHeight";
import { MOON_SPHERE_RADIUS } from "../world/moon";

/** Surface and inner-glow colors of one jelly. */
export interface JellyAppearance {
  label: string;
  color: number;
  attenuationColor: number;
}

/**
 * One entry per jelly, so several jellies on screen can be told apart.
 * Per-particle color mixing is a later step; this is the per-jelly tier.
 */
export const jellyAppearances: readonly JellyAppearance[] = [
  { label: "분홍", color: 0xea86ad, attenuationColor: 0xe86b9e },
  { label: "하늘", color: 0x7fc8d8, attenuationColor: 0x5aa9c4 },
  { label: "노랑", color: 0xf0d58c, attenuationColor: 0xe6c05f },
  { label: "연두", color: 0xa8d8a0, attenuationColor: 0x83c078 },
  { label: "보라", color: 0xb9a3df, attenuationColor: 0x9a7fcd },
];

export function jellyAppearanceOf(index: number): JellyAppearance {
  return jellyAppearances[index % jellyAppearances.length];
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export class Jelly {
  /** How glassy a jelly is when the scene can afford it. */
  private static readonly TRANSMISSION = 0.12;

  readonly mesh: THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshPhysicalMaterial
  >;

  private readonly deformer: LatticeDeformer;
  private readonly bindings: VertexBinding[] = [];
  /**
   * The surface at rest, as a box, whatever shape is being drawn.
   *
   * Every other shape is made from this one, so switching back and forth
   * is exact rather than a rounding of a rounding.
   */
  private readonly restBox: Float32Array;
  private shape: JellyShape;
  private readonly targetPosition = new Vector3();
  private geometryInitialized = false;

  private readonly baseColor: THREE.Color;
  private readonly pigmentColor: THREE.Color;
  private readonly attenuationBase: THREE.Color;
  private readonly targetColor: Rgb = { r: 0, g: 0, b: 0 };
  private readonly meanColor: Rgb = { r: 0, g: 0, b: 0 };
  private lastColorVersion = -1;
  private moonHeights: Heights | null = null;
  private moonLoading = false;
  private disposed = false;

  constructor(
    lattice: ParticleLattice,
    appearance: JellyAppearance = jellyAppearances[0],
    shape: JellyShape = "box",
  ) {
    const box = new THREE.BoxGeometry(1, 1, 1, 20, 20, 20);
    const boxPositions = box.attributes.position;
    const point = new THREE.Vector3();
    const core = new THREE.Vector3();
    for (let i = 0; i < boxPositions.count; i++) {
      point.fromBufferAttribute(boxPositions, i);
      core.copy(point).clampScalar(-0.4, 0.4);
      point.sub(core).normalize().multiplyScalar(0.1).add(core);
      boxPositions.setXYZ(i, point.x, point.y, point.z);
    }
    // Share rounded-edge vertices so deformation normals remain continuous.
    box.deleteAttribute("normal");
    box.deleteAttribute("uv");
    const geometry = mergeVertices(box, 1e-5);
    box.dispose();
    geometry.computeVertexNormals();
    this.deformer = new LatticeDeformer(lattice);
    const positions = geometry.attributes.position;
    this.restBox = Float32Array.from(positions.array as ArrayLike<number>);
    this.shape = shape;
    this.bindTo(geometry, shape);

    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    position.setUsage(THREE.DynamicDrawUsage);

    // The jelly's colour lives in the vertices, so mixing can show a gradient
    // across a merged seam. A white base leaves the vertex colour as it is.
    //
    // The material is given a deeper colour than the one that was chosen: the
    // renderer lightens and desaturates, so compensating here is what makes
    // the drawn jelly match the swatch.
    this.baseColor = new THREE.Color(inverseToneMapped(appearance.color));
    this.pigmentColor = new THREE.Color(appearance.color);
    this.attenuationBase = new THREE.Color(inverseToneMapped(appearance.attenuationColor));

    const colors = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      colors[i * 3] = this.baseColor.r;
      colors[i * 3 + 1] = this.baseColor.g;
      colors[i * 3 + 2] = this.baseColor.b;
    }
    const colorAttribute = new THREE.BufferAttribute(colors, 3);
    colorAttribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("color", colorAttribute);

    const material = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.28,
      metalness: 0,
      clearcoat: 0.35,
      clearcoatRoughness: 0.24,
      transmission: Jelly.TRANSMISSION,
      thickness: 0.6,
      ior: 1.35,
      attenuationColor: new THREE.Color(appearance.attenuationColor),
      attenuationDistance: 1.5,
      wireframe: false,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.position.set(0, 0, 0);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.applyShapeMaterial();
    this.update();
  }

  /** The colour of this jelly's own particles, before any mixing. */
  get appearanceColor(): Rgb {
    return { r: this.pigmentColor.r, g: this.pigmentColor.g, b: this.pigmentColor.b };
  }

  /** What this jelly is drawn as. */
  get drawnAs(): JellyShape {
    return this.shape;
  }

  /**
   * Draws it as a box or as a ball, keeping everything else as it is.
   *
   * The mesh is not rebuilt: the same vertices are moved to where that
   * shape puts them and bound to the lattice again. So the colours on the
   * surface, the material, and anything holding on to this jelly survive
   * the change - and the body itself never hears about it.
   */
  setShape(shape: JellyShape): boolean {
    if (shape === this.shape) return false;

    this.shape = shape;
    this.bindTo(this.mesh.geometry, shape);
    this.applyShapeMaterial();
    this.geometryInitialized = false;
    this.update();

    return true;
  }

  /** Puts the rest surface where this shape wants it, and binds it there. */
  private bindTo(geometry: THREE.BufferGeometry, shape: JellyShape): void {
    const positions = geometry.getAttribute("position") as THREE.BufferAttribute;

    this.bindings.length = 0;

    for (let i = 0; i < positions.count; i++) {
      const at = shapedVertex(
        shape, this.restBox[i * 3], this.restBox[i * 3 + 1], this.restBox[i * 3 + 2],
      );
      if (shape === "moon" && this.moonHeights) {
        const radius = radiusAt(this.moonHeights, at.x, at.y, at.z);
        const relief = radius / MOON_SPHERE_RADIUS;
        at.x *= relief;
        at.y *= relief;
        at.z *= relief;
      }

      positions.setXYZ(i, at.x, at.y, at.z);
      // The lattice is the unit box about the middle, so the surface's own
      // coordinates are the binding's once they are moved into [0, 1].
      this.bindings.push(this.deformer.createBinding(at.x + 0.5, at.y + 0.5, at.z + 0.5));
    }

    positions.needsUpdate = true;
  }

  private applyShapeMaterial(): void {
    const moon = this.shape === "moon";
    const material = this.mesh.material;
    material.roughness = moon ? 0.95 : 0.28;
    material.clearcoat = moon ? 0 : 0.35;
    material.transmission = moon ? 0 : Jelly.TRANSMISSION;
    material.needsUpdate = true;
    this.lastColorVersion = -1;
    if (!moon) return;
    this.paintMoon();
    if (this.moonLoading) return;
    this.moonLoading = true;
    void loadHeights().then((heights) => {
      if (this.disposed) return;
      this.moonHeights = heights;
      if (this.shape !== "moon") return;
      this.bindTo(this.mesh.geometry, "moon");
      this.paintMoon();
      this.geometryInitialized = false;
      this.update();
    });
  }

  private paintMoon(): void {
    const colours = this.mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
    for (let i = 0; i < colours.count; i++) {
      const at = shapedVertex("ball", this.restBox[i * 3], this.restBox[i * 3 + 1], this.restBox[i * 3 + 2]);
      const radius = this.moonHeights ? radiusAt(this.moonHeights, at.x, at.y, at.z) : MOON_SPHERE_RADIUS;
      const metres = (radius - MOON_SPHERE_RADIUS) * 10000 / HEIGHT_LIFT;
      const grey = new THREE.Color().setRGB(albedoAt(metres), albedoAt(metres), albedoAt(metres), THREE.SRGBColorSpace);
      colours.setXYZ(i, grey.r, grey.g, grey.b);
    }
    colours.needsUpdate = true;
  }

  /**
   * Repaints the surface from the particle colours. Returns false when nothing
   * had moved since the last call.
   *
   * The inner glow (`attenuationColor`) is a material-wide value, so it cannot
   * show a gradient. It follows the jelly's mean colour instead, which keeps
   * the glow from contradicting a mixed surface.
   */
  updateColors(field: ParticleColorField, particles: readonly Particle[]): boolean {
    if (this.shape === "moon") return false;
    if (field.version === this.lastColorVersion) return false;
    this.lastColorVersion = field.version;

    const attribute = this.mesh.geometry.getAttribute("color") as THREE.BufferAttribute;

    for (let i = 0; i < this.bindings.length; i++) {
      field.evaluateSurface(this.bindings[i], this.targetColor);
      attribute.setXYZ(i, this.targetColor.r, this.targetColor.g, this.targetColor.b);
    }

    attribute.needsUpdate = true;

    // Shift the glow by however far the surface drifted, rather than deriving
    // it from the mean. With no mixing the drift is zero and the hand-picked
    // attenuation colour is kept exactly.
    field.mean(particles, this.meanColor);
    linearRgbToMaterial(this.meanColor, this.meanColor);
    this.mesh.material.attenuationColor.setRGB(
      clamp01(this.attenuationBase.r + this.meanColor.r - this.baseColor.r),
      clamp01(this.attenuationBase.g + this.meanColor.g - this.baseColor.g),
      clamp01(this.attenuationBase.b + this.meanColor.b - this.baseColor.b),
    );

    return true;
  }

  /**
   * Turns the glassy inside off.
   *
   * A transmissive material makes the renderer draw the whole scene again for
   * that object, so the cost grows with the number of jellies rather than
   * with their size. Past a couple of them it is the most expensive thing on
   * screen, and the look is worth less than the frame rate.
   */
  setTransmissionEnabled(enabled: boolean): void {
    const material = this.mesh.material;
    const wanted = enabled && this.shape !== "moon" ? Jelly.TRANSMISSION : 0;

    if (material.transmission === wanted) return;

    material.transmission = wanted;
    material.needsUpdate = true;
  }

  /** Repaints the jelly in another colour, discarding whatever it had mixed. */
  setAppearance(appearance: JellyAppearance): void {
    this.pigmentColor.set(appearance.color);
    this.baseColor.set(inverseToneMapped(appearance.color));
    this.attenuationBase.set(inverseToneMapped(appearance.attenuationColor));
    this.mesh.material.attenuationColor.copy(this.attenuationBase);
    // Force the next repaint: the field's version has not changed by itself.
    this.lastColorVersion = -1;
  }

  dispose(): void {
    this.disposed = true;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  createSurfaceBinding(intersection: THREE.Intersection): VertexBinding | null {
    const face = intersection.face;
    if (!face || intersection.object !== this.mesh) return null;
    const positions = this.mesh.geometry.attributes.position;
    const localPoint = this.mesh.worldToLocal(intersection.point.clone());
    const barycentric = THREE.Triangle.getBarycoord(
      localPoint,
      new THREE.Vector3().fromBufferAttribute(positions, face.a),
      new THREE.Vector3().fromBufferAttribute(positions, face.b),
      new THREE.Vector3().fromBufferAttribute(positions, face.c),
      new THREE.Vector3(),
    );
    if (!barycentric) return null;
    const weights = [barycentric.x, barycentric.y, barycentric.z];
    const combined = new Map<VertexBinding["particles"][number], number>();
    [face.a, face.b, face.c].forEach((vertex, i) => {
      const binding = this.bindings[vertex];
      binding.particles.forEach((particle, j) => {
        const weight = Math.max(0, weights[i]) * binding.weights[j];
        if (weight > 0) combined.set(particle, (combined.get(particle) ?? 0) + weight);
      });
    });
    const sum = [...combined.values()].reduce((total, weight) => total + weight, 0);
    if (sum <= 0) return null;
    return { particles: [...combined.keys()], weights: [...combined.values()].map((weight) => weight / sum) };
  }

  update(): boolean {
    const geometry = this.mesh.geometry;
    const positions = geometry.attributes.position;
    let changed = !this.geometryInitialized;

    for (let i = 0; i < this.bindings.length; i++) {
      this.deformer.evaluateBinding(
        this.bindings[i],
        this.targetPosition,
      );

      // Match the Float32 attribute precision so a settled shape stays clean.
      const x = Math.fround(this.targetPosition.x);
      const y = Math.fround(this.targetPosition.y);
      const z = Math.fround(this.targetPosition.z);
      if (positions.getX(i) !== x || positions.getY(i) !== y || positions.getZ(i) !== z) {
        positions.setXYZ(i, x, y, z);
        changed = true;
      }
    }

    if (!changed) return false;

    positions.needsUpdate = true;

    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    this.geometryInitialized = true;
    return true;
  }
}
