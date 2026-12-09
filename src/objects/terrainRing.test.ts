import { expect, it } from "vitest";
import * as THREE from "three";
import { terrainRing } from "./terrainRing";

it("follows uneven spherical terrain at the poles and equator with a small clearance", () => {
  const radiusAt = (x: number, y: number, z: number) => {
    const d = new THREE.Vector3(x, y, z).normalize();
    return 174 + Math.sin(d.x * 40) * 0.7 + Math.cos(d.z * 35) * 0.5;
  };
  for (const direction of [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 2, 3).normalize()]) {
    const geometry = terrainRing(direction, radiusAt, 128);
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    const origin = direction.clone().multiplyScalar(radiusAt(direction.x, direction.y, direction.z) + 0.12);
    const positions = geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i++) {
      const point = new THREE.Vector3().fromBufferAttribute(positions, i).applyQuaternion(rotation).add(origin);
      expect(point.length() - radiusAt(point.x, point.y, point.z)).toBeCloseTo(0.06, 5);
    }
    expect(geometry.index!.count).toBe(128 * 6);
    geometry.dispose();
  }
});
