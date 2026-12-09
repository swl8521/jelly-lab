import * as THREE from "three";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";

import type { LunarMineral } from "../shared/lunarMinerals";
export { LUNAR_MINERALS, mineralAt, type LunarMineral } from "../shared/lunarMinerals";

/** A broken, slanted prism rather than the pointed quartz shape. */
function shard(width: number, height: number, depth: number): THREE.BufferGeometry {
  return new ConvexGeometry([
    new THREE.Vector3(-width * 0.5, 0, -depth * 0.5),
    new THREE.Vector3(width * 0.5, 0.02, -depth * 0.4),
    new THREE.Vector3(width * 0.45, 0, depth * 0.5),
    new THREE.Vector3(-width * 0.4, 0.03, depth * 0.45),
    new THREE.Vector3(-width * 0.3, height * 0.9, -depth * 0.35),
    new THREE.Vector3(width * 0.4, height * 0.8, -depth * 0.4),
    new THREE.Vector3(width * 0.3, height, depth * 0.3),
    new THREE.Vector3(-width * 0.45, height * 0.95, depth * 0.35),
  ]);
}

export function makeLunarMineral(mineral: LunarMineral): THREE.Group {
  const group = new THREE.Group();
  group.name = mineral.name;
  const add = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, tint = 1) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      color: new THREE.Color(mineral.color).multiplyScalar(tint),
      roughness: mineral.roughness, metalness: mineral.metalness,
      emissive: mineral.accent, emissiveIntensity: 0.08, flatShading: true,
    }));
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  switch (mineral.id) {
    case "plagioclase":
      add(shard(0.24, 0.65, 0.15), -0.1, 0, 0).rotation.z = 0.24;
      add(shard(0.2, 0.48, 0.14), 0.16, 0, 0.04, 0.88).rotation.z = -0.32;
      add(shard(0.23, 0.3, 0.18), -0.1, 0, 0.17, 1.05).rotation.x = 0.4;
      break;
    case "pyroxene":
      add(shard(0.3, 0.55, 0.28), -0.08, 0, 0).rotation.y = 0.35;
      add(shard(0.25, 0.38, 0.23), 0.18, 0, 0.12, 1.2).rotation.z = -0.45;
      add(shard(0.18, 0.29, 0.2), -0.2, 0, 0.15, 0.8).rotation.x = 0.3;
      break;
    case "olivine":
      for (let i = 0; i < 7; i++) {
        const angle = i * Math.PI * 2 / 6;
        const middle = i === 6;
        const grain = add(new THREE.IcosahedronGeometry(middle ? 0.24 : 0.17),
          middle ? 0 : Math.cos(angle) * 0.24, middle ? 0.24 : 0.12,
          middle ? 0 : Math.sin(angle) * 0.24, 0.8 + (i % 3) * 0.15);
        grain.scale.set(0.9, middle ? 1.25 : 0.85, 0.85);
        grain.rotation.set(i * 0.4, i * 0.7, i * 0.2);
      }
      break;
    case "ilmenite":
      for (let i = 0; i < 4; i++) {
        const plate = add(new THREE.CylinderGeometry(0.28 - i * 0.025, 0.3 - i * 0.025, 0.08, 6),
          (i % 2) * 0.08, 0.07 + i * 0.1, (i % 2) * -0.04, 0.85 + i * 0.08);
        plate.rotation.set(0.12 + i * 0.16, i * 0.6, -0.14);
      }
      break;
  }
  // Rest on the floor even when tilted shards or plates extend below their origin.
  group.updateMatrixWorld(true);
  const bottom = new THREE.Box3().setFromObject(group).min.y;
  for (const child of group.children) child.position.y -= bottom;
  return group;
}
