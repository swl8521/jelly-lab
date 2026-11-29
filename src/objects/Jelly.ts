import * as THREE from "three";

export class Jelly {
  readonly mesh: THREE.Mesh<
    THREE.BoxGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly originalPositions: Float32Array;

  constructor() {
    const geometry = new THREE.BoxGeometry(1, 1, 1, 10, 10, 10);

    const position = geometry.getAttribute("position") as THREE.BufferAttribute;

    this.originalPositions = new Float32Array(position.array);

    position.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);

      if (y > 0) {
        position.setY(i, y * 0.5);
      }
    }

    position.needsUpdate = true;

    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const material = new THREE.MeshStandardMaterial({
      color: 0xe86b9e,
      roughness: 0.3,
      metalness: 0,
      wireframe: false,
    });

    this.mesh = new THREE.Mesh(geometry, material);

    this.mesh.position.y = 0.5;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  update(elapsedTime: number): void {
    const geometry = this.mesh.geometry;
    const position = geometry.getAttribute("position");

    const compression = 1 - (Math.sin(elapsedTime * 3) + 1) * 0.25;

    for (let i = 0; i < position.count; i++) {
      const index = i * 3;

      const x = this.originalPositions[index];
      const y = this.originalPositions[index + 1];
      const z = this.originalPositions[index + 2];

      const newY = y > 0 ? y * compression : y;

      position.setXYZ(i, x, newY, z);
    }

    position.needsUpdate = true;

    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }
}