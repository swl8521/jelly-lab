import * as THREE from "three";

/** Drape a ring over the same radial height field used by the physical ground. */
export function terrainRing(
  direction: THREE.Vector3,
  radiusAt: (x: number, y: number, z: number) => number,
  segments: number,
  lift = 0.06,
): THREE.RingGeometry {
  const geometry = new THREE.RingGeometry(1.3, 1.5, segments, 1, Math.PI / 2, -Math.PI * 2);
  geometry.rotateX(-Math.PI / 2);
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
  const inverse = rotation.clone().invert();
  const origin = direction.clone().multiplyScalar(radiusAt(direction.x, direction.y, direction.z) + 0.12);
  const positions = geometry.getAttribute("position");
  const point = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i).applyQuaternion(rotation).add(origin).normalize();
    point.multiplyScalar(radiusAt(point.x, point.y, point.z) + lift);
    point.sub(origin).applyQuaternion(inverse);
    positions.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
