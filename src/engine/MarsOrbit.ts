import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { type GlobeTerrain } from "../objects/MoonGlobe";
import { loadMarsTerrain, MARS_RADIUS } from "../world/marsHeight";
import { MarsSurface } from "./MarsSurface";
import { MoonSky, type SkyBody } from "./MoonSky";
import { SkyLabels } from "./SkyLabels";

export type MarsOrbitStatus = "loading" | "flight" | "ready" | "error" | "landing" | "terrain-error" | "surface";

const LANDING_DISTANCE = 1.18;
const APPROACH_DISTANCE = 180;
const START_DIRECTION = new THREE.Vector3(0.35, 0.22, 1).normalize();

export class MarsOrbit {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 240);
  private readonly controls: OrbitControls;
  private readonly sky = new MoonSky(true);
  private readonly skyLabels: SkyLabels;
  private readonly observer = new THREE.Vector3();
  private readonly viewport = new THREE.Vector2();
  private readonly orbitGlobe = {
    hitDistance: (ray: THREE.Raycaster) => ray.intersectObject(this.globe)[0]?.distance ?? Infinity,
  };
  private readonly texture: THREE.Texture;
  private readonly globe: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private status: MarsOrbitStatus = "loading";
  private disposed = false;
  private initialDistance = 0;
  private readonly canvas: HTMLCanvasElement;
  private readonly changed: (status: MarsOrbitStatus) => void;
  private pendingLanding: AbortController | null = null;
  private terrain: GlobeTerrain | null = null;
  private surface: MarsSurface | null = null;
  private skyNames: Readonly<Record<SkyBody, string>> | null = null;

  constructor(canvas: HTMLCanvasElement, changed: (status: MarsOrbitStatus) => void) {
    this.canvas = canvas;
    this.changed = changed;
    this.sky.scale.setScalar(1 / MARS_RADIUS);
    this.skyLabels = new SkyLabels(canvas.parentElement!, this.sky.labelTargets, undefined, 1, 1 / MARS_RADIUS);
    this.scene.background = new THREE.Color(0x080a10);
    const key = new THREE.DirectionalLight(0xffefe4, 2.4);
    key.position.set(-3, 4, 5);
    this.scene.add(key, new THREE.AmbientLight(0xffffff, 0.8));

    this.texture = new THREE.TextureLoader().load("/maps/mars-viking.webp", () => {
      if (this.disposed) return;
      this.globe.visible = true;
      this.setStatus("flight");
    }, undefined, () => {
      if (this.disposed) return;
      this.status = "error";
      changed(this.status);
    });
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.wrapS = THREE.RepeatWrapping;
    this.globe = new THREE.Mesh(
      new THREE.SphereGeometry(1, 96, 48),
      new THREE.MeshStandardMaterial({ map: this.texture, roughness: 1 }),
    );
    // Align the Viking map's east-positive longitude with surface coordinates.
    this.globe.rotation.y = -Math.PI / 2;
    this.globe.visible = false;
    this.scene.add(this.globe, this.sky);

    this.camera.position.copy(START_DIRECTION).multiplyScalar(4);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enabled = false;
    this.controls.enableDamping = !this.reducedMotion;
    this.controls.minDistance = 1.16;
    this.controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
  }

  get flightReady() { return this.status === "flight"; }
  get skipFlight() { return this.reducedMotion; }

  private resize(renderer: THREE.WebGLRenderer, aspect: number) {
    if (!this.initialDistance) this.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (aspect > 0 && (this.camera.aspect !== aspect || !this.initialDistance)) {
      const halfFrame = Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
        * Math.min(1, aspect) * 0.76);
      const distance = 1 / Math.sin(halfFrame);
      if (!this.initialDistance) this.camera.position.setLength(distance);
      this.initialDistance = distance;
      this.controls.maxDistance = Math.min(this.camera.far - 2, distance * 3);
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
  }

  drawApproach(renderer: THREE.WebGLRenderer, aspect: number, progress: number, overlay = false, now = Date.now()) {
    this.resize(renderer, aspect);
    const size = THREE.MathUtils.lerp(1 / APPROACH_DISTANCE, 1 / this.initialDistance,
      THREE.MathUtils.smoothstep(progress, 0, 1));
    this.camera.position.setLength(1 / size);
    this.camera.lookAt(this.controls.target);
    this.sky.visible = progress >= 0.7;
    if (this.sky.visible) this.updateSky(now, THREE.MathUtils.smoothstep(progress, 0.7, 1));
    const background = this.scene.background;
    if (overlay) this.scene.background = null;
    try {
      renderer.render(this.scene, this.camera);
    } finally {
      this.scene.background = background;
    }
  }

  completeArrival() {
    this.controls.enabled = true;
    this.setStatus("ready");
  }

  setSkyNames(names: Readonly<Record<SkyBody, string>>) {
    this.skyNames = names;
    this.skyLabels.setNames(names);
    this.surface?.setSkyNames(names);
  }

  draw(renderer: THREE.WebGLRenderer, aspect: number, now = Date.now()) {
    if (this.surface) {
      this.surface.draw(renderer, aspect, now);
      return;
    }
    this.resize(renderer, aspect);
    if (this.status !== "landing") this.controls.update();
    if (this.camera.position.length() <= LANDING_DISTANCE) void this.land();
    this.drawSky(renderer, now);
  }

  private updateSky(now: number, starOpacity: number) {
    this.sky.update(this.observer.copy(this.camera.position).multiplyScalar(MARS_RADIUS), now, 16);
    this.sky.setStarOpacity(starOpacity);
  }

  private drawSky(renderer: THREE.WebGLRenderer, now: number) {
    this.sky.visible = true;
    this.updateSky(now, 1);
    renderer.render(this.scene, this.camera);
    renderer.getSize(this.viewport);
    this.skyLabels.resize(this.viewport.x, this.viewport.y);
    this.skyLabels.draw(this.camera, this.orbitGlobe);
  }

  private async land() {
    if (this.status !== "ready" && this.status !== "terrain-error") return;
    const site = this.camera.position.clone().normalize();
    const request = new AbortController();
    this.pendingLanding = request;
    this.controls.enabled = false;
    this.setStatus("landing");
    let disconnected = false;
    try {
      this.terrain ??= await loadMarsTerrain(request.signal);
      if (request.signal.aborted) return;
      this.controls.disconnect();
      disconnected = true;
      const altitude = this.terrain.baseRadius * (this.camera.position.length() - 1);
      this.surface = new MarsSurface(this.canvas, this.terrain, this.texture, site, altitude, this.reducedMotion);
      this.skyLabels.setVisible(false);
      if (this.skyNames) this.surface.setSkyNames(this.skyNames);
      this.setStatus("surface");
    } catch {
      if (request.signal.aborted) return;
      if (disconnected) this.controls.connect(this.canvas);
      this.camera.position.setLength(LANDING_DISTANCE * 1.18);
      this.controls.enabled = true;
      this.setStatus("terrain-error");
    } finally {
      if (this.pendingLanding === request) this.pendingLanding = null;
    }
  }

  private setStatus(status: MarsOrbitStatus) {
    this.status = status;
    this.changed(status);
  }

  handleKey(event: KeyboardEvent) {
    if (this.surface) {
      this.surface.handleKey(event);
      return;
    }
    if ((this.status !== "ready" && this.status !== "terrain-error") ||
      event.altKey || event.ctrlKey || event.metaKey) return;
    const angle = Math.PI / 18;
    switch (event.key) {
      case "ArrowLeft": this.controls.rotateLeft(angle); break;
      case "ArrowRight": this.controls.rotateLeft(-angle); break;
      case "ArrowUp": this.controls.rotateUp(angle); break;
      case "ArrowDown": this.controls.rotateUp(-angle); break;
      case "+":
      case "=": this.controls.dollyIn(0.82); break;
      case "-": this.controls.dollyOut(0.82); break;
      default: return;
    }
    event.preventDefault();
  }

  dispose() {
    this.disposed = true;
    this.pendingLanding?.abort();
    this.surface?.dispose();
    this.skyLabels.dispose();
    this.sky.dispose();
    this.controls.dispose();
    this.globe.geometry.dispose();
    this.globe.material.dispose();
    this.texture.dispose();
  }
}
