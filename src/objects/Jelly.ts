import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { ParticleLattice } from "../physics/ParticleLattice";
import { Vector3 } from "../physics/math/Vector3";
import {
  LatticeDeformer,
  type VertexBinding,
} from "../physics/deformation/LatticeDeformer";

/** Surface and inner-glow colors of one jelly. */
export interface JellyAppearance {
  color: number;
  attenuationColor: number;
}

/**
 * One entry per jelly, so several jellies on screen can be told apart.
 * Per-particle color mixing is a later step; this is the per-jelly tier.
 */
export const jellyAppearances: readonly JellyAppearance[] = [
  { color: 0xea86ad, attenuationColor: 0xe86b9e },
  { color: 0x7fc8d8, attenuationColor: 0x5aa9c4 },
];

export function jellyAppearanceOf(index: number): JellyAppearance {
  return jellyAppearances[index % jellyAppearances.length];
}

export class Jelly {
  readonly mesh: THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshPhysicalMaterial
  >;

  private readonly deformer: LatticeDeformer;
  private readonly bindings: VertexBinding[] = [];
  private readonly targetPosition = new Vector3();
  private geometryInitialized = false;

  constructor(
    lattice: ParticleLattice,
    appearance: JellyAppearance = jellyAppearances[0],
  ) {
    const box = new THREE.BoxGeometry(1, 1, 1, 10, 10, 10);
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

    for (let i = 0; i < positions.count; i++) {
      const u = positions.getX(i) + 0.5;
      const v = positions.getY(i) + 0.5;
      const w = positions.getZ(i) + 0.5;

      this.bindings.push(
        this.deformer.createBinding(u, v, w),
      );
    }

    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    position.setUsage(THREE.DynamicDrawUsage);

    const material = new THREE.MeshPhysicalMaterial({
      color: appearance.color,
      roughness: 0.28,
      metalness: 0,
      clearcoat: 0.35,
      clearcoatRoughness: 0.24,
      transmission: 0.12,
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
    this.update();
  }

  dispose(): void {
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
