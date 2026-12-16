import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { globeShell } from "../objects/MoonGlobe";
import { MOON_SPHERE_RADIUS, towards } from "../world/moon";
import { radiusAt, type Heights } from "../world/moonHeight";

/** How finely the map's ball is cut. */
const SEGMENTS = 192;
/** Where the camera sits, as a multiple of the Moon's radius. */
const BACK = 2.6;

/**
 * The Moon as a small ball you can turn.
 *
 * The same relief and the same shell the ground is drawn from, so the map is
 * the place rather than a picture of it. It wears the ground's own colours:
 * the brightness that used to say how much of a region had been mined went
 * with the mining (2026-12-15), and what the stones are doing will be drawn
 * here later (로드맵 A절 2-라).
 */
export class MoonMapScene {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 1, MOON_SPHERE_RADIUS * 12);
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private globe: THREE.Mesh;
  private marker: THREE.Mesh;
  /** A dot for each creature, and the one shape they all share. */
  private creatures = new THREE.Group();
  private dotShape = new THREE.SphereGeometry(MOON_SPHERE_RADIUS * 0.012, 10, 8);
  /** A smaller, paler dot for each stone the page knows of. */
  private stones = new THREE.Group();
  private stoneMesh: THREE.InstancedMesh | null = null;
  private stoneShape = new THREE.SphereGeometry(MOON_SPHERE_RADIUS * 0.007, 8, 6);
  private stonePaint = new THREE.MeshBasicMaterial({ color: 0xe8dfe6 });
  private observer: ResizeObserver;
  private frame = 0;
  private disposed = false;
  private relief: Heights | null;

  constructor(host: HTMLElement, relief: Heights | null, facing: THREE.Vector3) {
    this.relief = relief;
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
    geometry.setAttribute("color", new THREE.BufferAttribute(shell.colours, 3));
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
    this.scene.add(this.marker, this.creatures, this.stones);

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

  /**
   * Puts a dot where each creature is standing.
   *
   * Told once when the map opens, because the map is a still picture of a
   * moment: a creature covers a tenth of a unit a minute, which is a
   * thousandth of the globe drawn here.
   *
   * **Where** each one is, and nothing else: what they are and what they
   * have done is the ecosystem board's to say (2026-12-14 사용자 지시).
   */
  setCreatures(dots: readonly { at: { x: number; y: number; z: number }; colour: number }[]) {
    for (const old of this.creatures.children) ((old as THREE.Mesh).material as THREE.Material).dispose();
    this.creatures.clear();
    for (const dot of dots) {
      const mesh = new THREE.Mesh(this.dotShape, new THREE.MeshBasicMaterial({ color: dot.colour }));
      mesh.position.set(dot.at.x, dot.at.y, dot.at.z).multiplyScalar(MOON_SPHERE_RADIUS * 1.012);
      this.creatures.add(mesh);
    }
  }

  /**
   * Puts a pale dot at every uncollected stone on the whole Moon.
   * One instanced mesh keeps the draw calls independent of the stone count.
   */
  setStones(dots: readonly { lat: number; lon: number }[]) {
    this.stones.clear();
    this.stoneMesh?.dispose();
    this.stoneMesh = new THREE.InstancedMesh(this.stoneShape, this.stonePaint, dots.length);
    const matrix = new THREE.Matrix4();
    dots.forEach((dot, index) => {
      const spot = towards(dot.lat, dot.lon);
      const radius = (this.relief
        ? radiusAt(this.relief, spot.x, spot.y, spot.z)
        : MOON_SPHERE_RADIUS) + MOON_SPHERE_RADIUS * 0.008;
      matrix.makeTranslation(spot.x * radius, spot.y * radius, spot.z * radius);
      this.stoneMesh!.setMatrixAt(index, matrix);
    });
    this.stones.add(this.stoneMesh);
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
    this.controls.dispose();
    this.globe.geometry.dispose();
    (this.globe.material as THREE.Material).dispose();
    this.marker.geometry.dispose();
    (this.marker.material as THREE.Material).dispose();
    for (const dot of this.creatures.children) ((dot as THREE.Mesh).material as THREE.Material).dispose();
    this.creatures.clear();
    this.dotShape.dispose();
    this.stones.clear();
    this.stoneMesh?.dispose();
    this.stoneShape.dispose();
    this.stonePaint.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
