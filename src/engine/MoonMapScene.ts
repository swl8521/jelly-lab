import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { globeShell } from "../objects/MoonGlobe";
import { paintProgress } from "../shared/moonProgress";
import { spherePartition } from "../shared/partition";
import { MOON_SPHERE_RADIUS } from "../world/moon";
import type { Heights } from "../world/moonHeight";

/** How finely the map's ball is cut. The Moon holds 1,478 regions to show. */
const SEGMENTS = 192;
/** Where the camera sits, as a multiple of the Moon's radius. */
const BACK = 2.6;

/**
 * The Moon as a small ball you can turn, coloured by how much of it you have
 * worked. The same relief and the same shell the ground is drawn from, so the
 * map is the place rather than a picture of it.
 */
export class MoonMapScene {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 1, MOON_SPHERE_RADIUS * 12);
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private globe: THREE.Mesh;
  private marker: THREE.Mesh;
  private flags: THREE.InstancedMesh | null = null;
  private flagKeys: string[] = [];
  private pick = new THREE.Raycaster();
  private tap: ((event: PointerEvent) => void) | null = null;
  private observer: ResizeObserver;
  private frame = 0;
  private disposed = false;

  constructor(
    host: HTMLElement, relief: Heights | null, regions: Record<string, number>,
    facing: THREE.Vector3, flags: string[] = [], onFlag?: (key: string) => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.append(this.renderer.domElement);
    this.scene.add(new THREE.AmbientLight(0xffffff, 2.1));
    const sun = new THREE.DirectionalLight(0xfff6e8, 2.2);
    sun.position.set(1, 1, 2).multiplyScalar(MOON_SPHERE_RADIUS * 4);
    this.scene.add(sun);

    const shell = globeShell(SEGMENTS, relief);
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(new THREE.BufferAttribute(shell.indices, 1));
    geometry.setAttribute("position", new THREE.BufferAttribute(shell.positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(paintProgress(shell, regions), 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    this.globe = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    this.scene.add(this.globe);

    // Where the player is standing, so the map can be read against the view.
    this.marker = new THREE.Mesh(
      new THREE.SphereGeometry(MOON_SPHERE_RADIUS * 0.018, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xff6f91 }),
    );
    this.marker.position.copy(facing).multiplyScalar(MOON_SPHERE_RADIUS * 1.01);
    this.scene.add(this.marker);

    // The regions the player has staked, so a flag can be found again.
    //
    // A flag is usually planted where the player stands, and that is where
    // the marker above sits: a short spike would be swallowed by it. So the
    // spike stands on the ground and reaches well clear of the marker, and
    // it is drawn after the ball rather than inside it.
    if (flags.length) {
      const partition = spherePartition();
      const tall = MOON_SPHERE_RADIUS * 0.12;
      const mesh = new THREE.InstancedMesh(
        new THREE.ConeGeometry(MOON_SPHERE_RADIUS * 0.016, tall, 10),
        new THREE.MeshBasicMaterial({ color: 0x55c8ff }),
        flags.length,
      );
      mesh.renderOrder = 2;
      const spot = new THREE.Object3D();
      const up = new THREE.Vector3(0, 1, 0);
      flags.forEach((key, index) => {
        const centre = partition.centreOf(key);
        const out = new THREE.Vector3(centre.x, centre.y, centre.z).normalize();
        // Base on the ground, point outwards: the cone is measured from its middle.
        spot.position.copy(out).multiplyScalar(MOON_SPHERE_RADIUS * 1.02 + tall / 2);
        spot.quaternion.setFromUnitVectors(up, out);
        spot.updateMatrix();
        mesh.setMatrixAt(index, spot.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.flags = mesh;
      this.flagKeys = [...flags];
      this.scene.add(mesh);
      // A flag is a place to stand again, so it answers to a click.
      if (onFlag) {
        this.tap = event => {
          const box = this.renderer.domElement.getBoundingClientRect();
          this.pick.setFromCamera(new THREE.Vector2(
            ((event.clientX - box.left) / box.width) * 2 - 1,
            -((event.clientY - box.top) / box.height) * 2 + 1,
          ), this.camera);
          const hit = this.pick.intersectObject(mesh, false)[0];
          const key = hit?.instanceId === undefined ? undefined : this.flagKeys[hit.instanceId];
          if (key) onFlag(key);
        };
        this.renderer.domElement.addEventListener("pointerup", this.tap);
      }
    }

    this.camera.position.copy(facing).multiplyScalar(MOON_SPHERE_RADIUS * BACK);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.45;
    this.controls.minDistance = MOON_SPHERE_RADIUS * 1.25;
    this.controls.maxDistance = MOON_SPHERE_RADIUS * 5;
    this.controls.update();

    this.observer = new ResizeObserver(() => {
      const { width, height } = host.getBoundingClientRect();
      if (!width || !height) return;
      this.renderer.setSize(width, height);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    });
    this.observer.observe(host);
    this.animate();
  }

  private animate = () => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    if (this.tap) this.renderer.domElement.removeEventListener("pointerup", this.tap);
    this.controls.dispose();
    this.globe.geometry.dispose();
    (this.globe.material as THREE.Material).dispose();
    this.marker.geometry.dispose();
    (this.marker.material as THREE.Material).dispose();
    if (this.flags) {
      this.flags.geometry.dispose();
      (this.flags.material as THREE.Material).dispose();
      this.flags.dispose();
    }
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
