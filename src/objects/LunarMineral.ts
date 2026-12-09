import * as THREE from "three";
import type { LunarMineral } from "../shared/lunarMinerals";
export { LUNAR_MINERALS, mineralAt, type LunarMineral } from "../shared/lunarMinerals";

export function makeLunarMineral(mineral: LunarMineral): THREE.Group {
  const group = new THREE.Group();
  group.name = mineral.name;
  const geometry = new THREE.IcosahedronGeometry(0.42, 1);
  const positions = geometry.getAttribute("position");
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const wobble = 1 + Math.sin(x * 17 + y * 11 + z * 7) * 0.1;
    positions.setXYZ(i, x * wobble, y * wobble * 0.65, z * wobble * 0.85);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: mineral.color, roughness: mineral.roughness, metalness: mineral.metalness,
    emissive: mineral.accent, emissiveIntensity: 0.08, flatShading: true,
  }));
  mesh.position.y = -geometry.boundingBox!.min.y;
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  return group;
}
