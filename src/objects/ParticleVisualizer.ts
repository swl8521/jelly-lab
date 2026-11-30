import * as THREE from "three";
import { Particle } from "../physics/Particle";

export class ParticleVisualizer {
  public readonly mesh: THREE.InstancedMesh<
    THREE.SphereGeometry,
    THREE.MeshStandardMaterial
  >;

  private readonly particles: readonly Particle[];
  private readonly matrix = new THREE.Matrix4();

  constructor(particles: readonly Particle[]) {
    this.particles = particles;

    const geometry = new THREE.SphereGeometry(
      0.04,
      12,
      12,
    );

    const material = new THREE.MeshStandardMaterial({
      color: 0x3498db,
      roughness: 0.4,
    });

    this.mesh = new THREE.InstancedMesh(
      geometry,
      material,
      particles.length,
    );

    this.mesh.instanceMatrix.setUsage(
      THREE.DynamicDrawUsage,
    );

    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;

    this.mesh.frustumCulled = false;

    this.update();
  }

  update(): void {
    for (let i = 0; i < this.particles.length; i++) {
      const particle = this.particles[i];

      this.matrix.makeTranslation(
        particle.position.x,
        particle.position.y,
        particle.position.z,
      );

      this.mesh.setMatrixAt(i, this.matrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}